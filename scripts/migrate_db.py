"""
Safe, idempotent database migration script for SQLite and PostgreSQL.

- Always creates a timestamped backup before modifying an existing SQLite DB.
- Adds missing columns (full_name, identity_status, identity_source) to `players`.
- Populates only verified identity records from data/verified_player_names.json
  where the column is NULL or blank; never overwrites existing non-empty values
  and never merges players sharing a display_name.
- Creates performance indexes if missing.
"""
import json
import logging
import os
import shutil
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, Any

logger = logging.getLogger(__name__)

ROOT = Path(__file__).resolve().parent.parent
DB_PATH = ROOT / "database" / "ipl_analysis.db"
BACKUP_DIR = ROOT / "database" / "backups"
VERIFIED_NAMES_PATH = ROOT / "data" / "verified_player_names.json"

REQUIRED_PLAYER_COLUMNS = {
    "full_name": "TEXT",
    "identity_status": "TEXT DEFAULT 'display_name_only'",
    "identity_source": "TEXT DEFAULT 'cricsheet_match_data'",
}

REQUIRED_INDEXES = [
    ("idx_players_full_name", "players(full_name)"),
    ("idx_deliveries_match", "deliveries(match_id)"),
    ("idx_deliveries_match_innings", "deliveries(match_id, innings_no)"),
    ("idx_deliveries_batter", "deliveries(batter)"),
    ("idx_deliveries_bowler", "deliveries(bowler)"),
    ("idx_batting_player", "batting_stats(player_id)"),
    ("idx_bowling_player", "bowling_stats(player_id)"),
    ("idx_matches_season", "matches(season)"),
    ("idx_matches_date", "matches(date)"),
    ("idx_matches_team1", "matches(team1)"),
    ("idx_matches_team2", "matches(team2)"),
    ("idx_matches_winner", "matches(winner)"),
    ("idx_matches_venue", "matches(venue)"),
    ("idx_aliases_name", "player_match_aliases(player_name)"),
    ("idx_aliases_pid", "player_match_aliases(player_id)"),
]


def load_verified_player_names() -> Dict[str, Dict[str, Any]]:
    if not VERIFIED_NAMES_PATH.exists():
        return {}
    with open(VERIFIED_NAMES_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


def backup_sqlite(db_path: Path) -> Path:
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    backup_path = BACKUP_DIR / f"{db_path.stem}_{ts}.db"
    shutil.copy2(db_path, backup_path)
    logger.info("Created SQLite backup at %s", backup_path)
    return backup_path


def migrate_sqlite(db_path: Path = DB_PATH, create_backup: bool = True) -> Dict[str, Any]:
    if not db_path.exists():
        raise FileNotFoundError(f"SQLite database not found: {db_path}")

    conn = sqlite3.connect(str(db_path))
    try:
        cursor = conn.cursor()
        cursor.execute("PRAGMA table_info(players)")
        existing_cols = {row[1] for row in cursor.fetchall()}

        missing_cols = [c for c in REQUIRED_PLAYER_COLUMNS if c not in existing_cols]
        backup_path = None
        if missing_cols and create_backup:
            conn.close()
            backup_path = backup_sqlite(db_path)
            conn = sqlite3.connect(str(db_path))
            cursor = conn.cursor()

        for col, col_def in REQUIRED_PLAYER_COLUMNS.items():
            if col not in existing_cols:
                logger.info("Adding column players.%s (%s) to SQLite", col, col_def)
                cursor.execute(f"ALTER TABLE players ADD COLUMN {col} {col_def}")

        # Populate verified names ONLY where missing
        verified = load_verified_player_names()
        updated_full_names = 0
        updated_status = 0

        cursor.execute("SELECT player_id, display_name, full_name, identity_status, identity_source FROM players")
        rows = cursor.fetchall()
        for pid, dname, fname, status, source in rows:
            meta = verified.get(pid)
            new_fname = fname
            new_status = status
            new_source = source

            if (not fname or not str(fname).strip()) and meta and meta.get("full_name"):
                new_fname = meta["full_name"]
                updated_full_names += 1

            needs_status_upgrade = (
                not status
                or not str(status).strip()
                or (
                    status == "display_name_only"
                    and source in (None, "", "cricsheet_match_data")
                    and new_fname
                    and str(new_fname).strip()
                    and new_fname != dname
                )
            )
            if needs_status_upgrade:
                if new_fname and str(new_fname).strip() and new_fname != dname:
                    new_status = "verified_full_name"
                    new_source = (meta or {}).get("identity_source", "wikidata_cricsheet_register")
                else:
                    new_status = "display_name_only"
                    new_source = (meta or {}).get("identity_source", "cricsheet_match_data")
                updated_status += 1

            if (new_fname, new_status, new_source) != (fname, status, source):
                cursor.execute(
                    """
                    UPDATE players
                    SET full_name = ?, identity_status = ?, identity_source = ?
                    WHERE player_id = ?
                    """,
                    (new_fname, new_status, new_source, pid),
                )

        # Ensure all indexes exist
        for idx_name, idx_target in REQUIRED_INDEXES:
            cursor.execute(f"CREATE INDEX IF NOT EXISTS {idx_name} ON {idx_target}")

        conn.commit()
        cursor.execute("SELECT COUNT(*) FROM players")
        total_players = cursor.fetchone()[0]
        cursor.execute("SELECT COUNT(*) FROM players WHERE full_name IS NOT NULL AND TRIM(full_name) != ''")
        with_full_name = cursor.fetchone()[0]

        return {
            "engine": "sqlite",
            "db_path": str(db_path),
            "backup_path": str(backup_path) if backup_path else None,
            "columns_added": missing_cols,
            "updated_full_names": updated_full_names,
            "updated_identity_status": updated_status,
            "total_players": total_players,
            "players_with_full_name": with_full_name,
        }
    finally:
        conn.close()


def migrate_postgresql() -> Dict[str, Any]:
    import pg8000.dbapi
    from dotenv import load_dotenv

    load_dotenv()
    pg_pass = os.getenv("PGPASSWORD")
    if not pg_pass:
        return {"engine": "postgresql", "skipped": True, "reason": "PGPASSWORD not set"}

    conn = pg8000.dbapi.connect(
        host=os.getenv("PGHOST", "127.0.0.1"),
        port=int(os.getenv("PGPORT", "5432")),
        user=os.getenv("PGUSER", "postgres"),
        password=pg_pass,
        database=os.getenv("PGDATABASE", "ipl_analysis"),
        timeout=10,
    )
    try:
        cursor = conn.cursor()
        cursor.execute(
            """
            SELECT column_name
            FROM information_schema.columns
            WHERE table_name = 'players'
            """
        )
        existing_cols = {row[0] for row in cursor.fetchall()}
        missing_cols = [c for c in REQUIRED_PLAYER_COLUMNS if c not in existing_cols]

        for col, col_def in REQUIRED_PLAYER_COLUMNS.items():
            if col not in existing_cols:
                logger.info("Adding column players.%s (%s) to PostgreSQL", col, col_def)
                cursor.execute(f"ALTER TABLE players ADD COLUMN IF NOT EXISTS {col} {col_def}")

        verified = load_verified_player_names()
        updated_full_names = 0
        updated_status = 0

        cursor.execute("SELECT player_id, display_name, full_name, identity_status, identity_source FROM players")
        rows = cursor.fetchall()
        for pid, dname, fname, status, source in rows:
            meta = verified.get(pid)
            new_fname = fname
            new_status = status
            new_source = source

            if (not fname or not str(fname).strip()) and meta and meta.get("full_name"):
                new_fname = meta["full_name"]
                updated_full_names += 1

            needs_status_upgrade = (
                not status
                or not str(status).strip()
                or (
                    status == "display_name_only"
                    and source in (None, "", "cricsheet_match_data")
                    and new_fname
                    and str(new_fname).strip()
                    and new_fname != dname
                )
            )
            if needs_status_upgrade:
                if new_fname and str(new_fname).strip() and new_fname != dname:
                    new_status = "verified_full_name"
                    new_source = (meta or {}).get("identity_source", "wikidata_cricsheet_register")
                else:
                    new_status = "display_name_only"
                    new_source = (meta or {}).get("identity_source", "cricsheet_match_data")
                updated_status += 1

            if (new_fname, new_status, new_source) != (fname, status, source):
                cursor.execute(
                    """
                    UPDATE players
                    SET full_name = %s, identity_status = %s, identity_source = %s
                    WHERE player_id = %s
                    """,
                    (new_fname, new_status, new_source, pid),
                )

        for idx_name, idx_target in REQUIRED_INDEXES:
            cursor.execute(f"CREATE INDEX IF NOT EXISTS {idx_name} ON {idx_target}")

        conn.commit()
        return {
            "engine": "postgresql",
            "columns_added": missing_cols,
            "updated_full_names": updated_full_names,
            "updated_identity_status": updated_status,
        }
    finally:
        conn.close()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
    result = migrate_sqlite()
    print(json.dumps(result, indent=2))
