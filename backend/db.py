import logging
import os
import sqlite3
from pathlib import Path
from typing import Any, Dict, List

import pg8000.dbapi
from dotenv import load_dotenv

load_dotenv()

logger = logging.getLogger(__name__)

ROOT = Path(__file__).resolve().parent.parent
DB_PATH = ROOT / "database" / "ipl_analysis.db"

REQUIRED_TABLES = [
    "players",
    "player_match_aliases",
    "matches",
    "deliveries",
    "batting_stats",
    "bowling_stats",
    "team_season_stats",
]

REQUIRED_PLAYER_COLS = [
    "player_id",
    "display_name",
    "full_name",
    "identity_status",
    "identity_source",
    "alias_count",
    "matches_seen",
    "registry_names",
]

# Errors that indicate an actual connectivity failure rather than a SQL/schema error.
_PG_CONNECTIVITY_EXC_NAMES = {"InterfaceError", "OperationalError"}


def _is_connectivity_error(exc: Exception) -> bool:
    if isinstance(exc, (ConnectionError, TimeoutError, OSError)):
        return True
    if type(exc).__name__ in _PG_CONNECTIVITY_EXC_NAMES:
        return True
    msg = str(exc).lower()
    connectivity_tokens = (
        "connection refused",
        "could not connect",
        "network is unreachable",
        "timed out",
        "connection reset",
        "broken pipe",
        "name or service not known",
        "nodename nor servname",
        "getaddrinfo failed",
    )
    return any(tok in msg for tok in connectivity_tokens)


class DatabaseManager:
    def __init__(self):
        self.mode = "unknown"
        self.public_status = "Initializing database layer."
        self._init_connection()

    def _connect_pg(self):
        pg_pass = os.getenv("PGPASSWORD")
        if not pg_pass:
            raise ConnectionError("PostgreSQL credentials not configured.")
        return pg8000.dbapi.connect(
            host=os.getenv("PGHOST", "127.0.0.1"),
            port=int(os.getenv("PGPORT", "5432")),
            user=os.getenv("PGUSER", "postgres"),
            password=pg_pass,
            database=os.getenv("PGDATABASE", "ipl_analysis"),
            timeout=5,
        )

    def _ensure_sqlite_ready(self):
        DB_PATH.parent.mkdir(parents=True, exist_ok=True)
        if not DB_PATH.exists():
            logger.info("Local SQLite DB missing at %s; building from cleaned CSVs.", DB_PATH)
            from scripts.build_sqlite_db import build_sqlite
            build_sqlite(force=True)
        else:
            # Safe additive check: add full_name / identity_status / identity_source if missing.
            conn = sqlite3.connect(str(DB_PATH))
            try:
                cur = conn.cursor()
                cur.execute("PRAGMA table_info(players)")
                cols = {r[1] for r in cur.fetchall()}
                if not {"full_name", "identity_status", "identity_source"}.issubset(cols):
                    conn.close()
                    from scripts.migrate_db import migrate_sqlite
                    res = migrate_sqlite(DB_PATH, create_backup=True)
                    logger.info("Auto-migrated SQLite schema: %s", res)
            finally:
                try:
                    conn.close()
                except Exception:
                    pass

    def _init_connection(self):
        pg_pass = os.getenv("PGPASSWORD")
        if pg_pass:
            try:
                conn = self._connect_pg()
                try:
                    cursor = conn.cursor()
                    cursor.execute("SELECT 1")
                    cursor.fetchone()
                    cursor.execute(
                        "SELECT COUNT(*) FROM information_schema.tables WHERE table_name = 'players'"
                    )
                    row = cursor.fetchone()
                    has_tables = bool(row and row[0] > 0)
                    cursor.close()
                finally:
                    conn.close()

                if has_tables:
                    self.mode = "postgresql"
                    self.public_status = "Connected to primary PostgreSQL database."
                    logger.info("Connected to PostgreSQL primary database.")
                    return
                logger.warning("PostgreSQL connected but tables are not initialized; falling back to SQLite.")
            except Exception as e:
                if _is_connectivity_error(e):
                    logger.warning("PostgreSQL unreachable (%s); falling back to local SQLite database.", e)
                else:
                    logger.error("PostgreSQL initialization error (non-connectivity): %s", e)
                    self.mode = "error"
                    self.public_status = "Primary database configuration error."
                    return
        else:
            logger.info("PGPASSWORD not configured; using local SQLite database.")

        try:
            self._ensure_sqlite_ready()
            if DB_PATH.exists():
                self.mode = "sqlite"
                self.public_status = "Using verified local SQLite database."
            else:
                self.mode = "error"
                self.public_status = "Database file unavailable."
        except Exception as e:
            logger.exception("Failed to initialize SQLite database: %s", e)
            self.mode = "error"
            self.public_status = "Database initialization failed."

    def get_connection(self):
        if self.mode == "postgresql":
            try:
                return self._connect_pg(), "postgresql"
            except Exception as e:
                if _is_connectivity_error(e):
                    logger.warning("PostgreSQL connection lost (%s); switching to SQLite fallback.", e)
                    self.mode = "sqlite"
                    self.public_status = "Using verified local SQLite database (PostgreSQL unreachable)."
                else:
                    logger.error("PostgreSQL error (not falling back): %s", e)
                    raise

        self._ensure_sqlite_ready()
        conn = sqlite3.connect(str(DB_PATH), timeout=15)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA cache_size = -64000")
        conn.execute("PRAGMA temp_store = MEMORY")
        conn.execute("PRAGMA foreign_keys = ON")
        return conn, "sqlite"


db_manager = DatabaseManager()


def execute_query(query: str, params: tuple = (), fetchall: bool = True):
    conn, mode = db_manager.get_connection()
    try:
        cursor = conn.cursor()
        exec_query = query.replace("%s", "?") if mode == "sqlite" else query.replace("?", "%s")
        cursor.execute(exec_query, params)
        if fetchall:
            rows = cursor.fetchall()
            if mode == "sqlite":
                return [dict(row) for row in rows]
            col_names = [desc[0] for desc in cursor.description]
            return [dict(zip(col_names, row)) for row in rows]
        else:
            row = cursor.fetchone()
            if row is None:
                return None
            if mode == "sqlite":
                return dict(row)
            col_names = [desc[0] for desc in cursor.description]
            return dict(zip(col_names, row))
    except Exception as e:
        # Only fall back on real connectivity failures — never mask SQL or schema errors!
        if mode == "postgresql" and _is_connectivity_error(e):
            logger.warning("PostgreSQL query failed due to connectivity (%s); retrying on SQLite.", e)
            db_manager.mode = "sqlite"
            db_manager.public_status = "Using verified local SQLite database (PostgreSQL unreachable)."
            try:
                conn.close()
            except Exception:
                pass
            conn, mode = db_manager.get_connection()
            cursor = conn.cursor()
            cursor.execute(query.replace("%s", "?"), params)
            if fetchall:
                return [dict(row) for row in cursor.fetchall()]
            row = cursor.fetchone()
            return dict(row) if row else None
        logger.error("Database query error (%s): %s", mode, e)
        raise
    finally:
        try:
            conn.close()
        except Exception:
            pass


def validate_schema() -> Dict[str, Any]:
    """Verify all required tables and player identity columns exist."""
    conn, mode = db_manager.get_connection()
    try:
        cur = conn.cursor()
        if mode == "sqlite":
            cur.execute("SELECT name FROM sqlite_master WHERE type='table'")
            tables = {r[0] for r in cur.fetchall()}
            cur.execute("PRAGMA table_info(players)")
            player_cols = {r[1] for r in cur.fetchall()}
        else:
            cur.execute("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'")
            tables = {r[0] for r in cur.fetchall()}
            cur.execute("SELECT column_name FROM information_schema.columns WHERE table_name = 'players'")
            player_cols = {r[0] for r in cur.fetchall()}

        missing_tables: List[str] = [t for t in REQUIRED_TABLES if t not in tables]
        missing_player_cols: List[str] = [c for c in REQUIRED_PLAYER_COLS if c not in player_cols]
        return {
            "mode": mode,
            "valid": not missing_tables and not missing_player_cols,
            "missing_tables": missing_tables,
            "missing_player_columns": missing_player_cols,
        }
    finally:
        conn.close()
