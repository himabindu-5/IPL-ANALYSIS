import csv
import json
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data" / "cleaned"
DB_PATH = ROOT / "database" / "ipl_analysis.db"
VERIFIED_NAMES_PATH = ROOT / "data" / "verified_player_names.json"


def clean(val):
    if val is None:
        return None
    val = str(val).strip()
    return val if val != "" else None


def as_int(val):
    v = clean(val)
    if v is None:
        return None
    try:
        return int(float(v))
    except ValueError:
        return None


def as_float(val):
    v = clean(val)
    if v is None:
        return None
    try:
        return float(v)
    except ValueError:
        return None


def load_verified_names():
    if not VERIFIED_NAMES_PATH.exists():
        return {}
    with open(VERIFIED_NAMES_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


def build_sqlite(force: bool = False):
    """
    Build database/ipl_analysis.db from data/cleaned/*.csv.

    Safety rule: never destroy an existing populated database unless force=True.
    When an existing DB is present and force=False, apply additive migrations instead.
    """
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    if DB_PATH.exists() and not force:
        conn = sqlite3.connect(DB_PATH)
        try:
            cur = conn.cursor()
            cur.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='players'")
            if cur.fetchone():
                cur.execute("SELECT COUNT(*) FROM players")
                if cur.fetchone()[0] > 0:
                    conn.close()
                    from scripts.migrate_db import migrate_sqlite
                    print("Existing populated SQLite database detected; running safe additive migration.")
                    migrate_sqlite(DB_PATH, create_backup=True)
                    return
        finally:
            try:
                conn.close()
            except Exception:
                pass

    print("Building local SQLite database from cleaned CSV files...")
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()

    cursor.executescript("""
        DROP TABLE IF EXISTS player_match_aliases;
        DROP TABLE IF EXISTS batting_stats;
        DROP TABLE IF EXISTS bowling_stats;
        DROP TABLE IF EXISTS deliveries;
        DROP TABLE IF EXISTS matches;
        DROP TABLE IF EXISTS team_season_stats;
        DROP TABLE IF EXISTS players;

        CREATE TABLE players (
            player_id TEXT PRIMARY KEY,
            display_name TEXT NOT NULL,
            full_name TEXT,
            identity_status TEXT DEFAULT 'display_name_only',
            identity_source TEXT DEFAULT 'cricsheet_match_data',
            alias_count INTEGER,
            matches_seen INTEGER,
            registry_names TEXT
        );

        CREATE TABLE player_match_aliases (
            match_id TEXT NOT NULL,
            player_name TEXT NOT NULL,
            player_id TEXT NOT NULL,
            PRIMARY KEY (match_id, player_name, player_id),
            FOREIGN KEY (player_id) REFERENCES players(player_id)
        );

        CREATE TABLE matches (
            match_id TEXT PRIMARY KEY,
            date TEXT,
            season TEXT,
            team1 TEXT,
            team2 TEXT,
            venue TEXT,
            city TEXT,
            toss_winner TEXT,
            toss_decision TEXT,
            winner TEXT,
            result TEXT,
            result_margin REAL,
            method TEXT,
            player_of_match TEXT
        );

        CREATE TABLE deliveries (
            match_id TEXT NOT NULL,
            innings_no INTEGER NOT NULL,
            batting_team TEXT,
            over_number INTEGER,
            delivery_position INTEGER,
            batter TEXT,
            bowler TEXT,
            non_striker TEXT,
            batter_runs INTEGER,
            extra_runs INTEGER,
            total_runs INTEGER,
            extras_json TEXT,
            wickets_json TEXT
        );

        CREATE TABLE batting_stats (
            player_id TEXT NOT NULL,
            display_name TEXT,
            season TEXT NOT NULL,
            matches INTEGER,
            innings INTEGER,
            runs INTEGER,
            balls_faced INTEGER,
            fours INTEGER,
            sixes INTEGER,
            dismissals INTEGER,
            not_outs INTEGER,
            fifties INTEGER,
            hundreds INTEGER,
            batting_average REAL,
            strike_rate REAL,
            PRIMARY KEY (player_id, season),
            FOREIGN KEY (player_id) REFERENCES players(player_id)
        );

        CREATE TABLE bowling_stats (
            player_id TEXT NOT NULL,
            display_name TEXT,
            season TEXT NOT NULL,
            matches INTEGER,
            innings INTEGER,
            legal_balls INTEGER,
            overs REAL,
            runs_conceded INTEGER,
            wickets INTEGER,
            economy REAL,
            bowling_average REAL,
            bowling_strike_rate REAL,
            PRIMARY KEY (player_id, season),
            FOREIGN KEY (player_id) REFERENCES players(player_id)
        );

        CREATE TABLE team_season_stats (
            season TEXT NOT NULL,
            team TEXT NOT NULL,
            matches INTEGER,
            wins INTEGER,
            losses INTEGER,
            no_result_or_tie INTEGER,
            runs_for INTEGER,
            runs_against INTEGER,
            PRIMARY KEY (season, team)
        );
    """)

    def read_csv(filename):
        with open(DATA_DIR / filename, "r", encoding="utf-8-sig") as f:
            return list(csv.DictReader(f))

    verified_names = load_verified_names()

    # 1. players (with verified full_name and identity status/source)
    players_raw = read_csv("player_master.csv")
    player_rows = []
    for r in players_raw:
        pid = clean(r["player_id"])
        dname = clean(r["display_name"])
        meta = verified_names.get(pid, {})
        fname = clean(meta.get("full_name"))
        if fname and fname != dname:
            status = meta.get("identity_status", "verified_full_name")
            source = meta.get("identity_source", "wikidata_cricsheet_register")
        else:
            status = "display_name_only"
            source = "cricsheet_match_data"
        player_rows.append((
            pid,
            dname,
            fname,
            status,
            source,
            as_int(r["alias_count"]),
            as_int(r["matches_seen"]),
            clean(r["registry_names"]),
        ))

    cursor.executemany(
        "INSERT INTO players VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        player_rows,
    )

    # 2. matches
    matches_raw = read_csv("matches_clean.csv")
    cursor.executemany(
        "INSERT INTO matches VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [
            (
                clean(r["match_id"]), clean(r["date"]), clean(r["season"]), clean(r["team1"]), clean(r["team2"]),
                clean(r["venue"]), clean(r["city"]), clean(r["toss_winner"]), clean(r["toss_decision"]),
                clean(r["winner"]), clean(r["result_type"]), as_float(r["result_runs"]) or as_float(r["result_wickets"]),
                clean(r["result_method"]), clean(r["player_of_match"]),
            )
            for r in matches_raw
        ],
    )

    # 3. player_match_aliases
    aliases_raw = read_csv("player_match_aliases.csv")
    cursor.executemany(
        "INSERT INTO player_match_aliases VALUES (?, ?, ?)",
        [
            (clean(r["match_id"]), clean(r["player_name"]), clean(r["player_id"]))
            for r in aliases_raw
        ],
    )

    # 4. deliveries
    deliveries_raw = read_csv("deliveries_clean.csv")
    cursor.executemany(
        "INSERT INTO deliveries VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [
            (
                clean(r["match_id"]), as_int(r["innings_no"]), clean(r["batting_team"]), as_int(r["over_number"]),
                as_int(r["delivery_position"]), clean(r["batter"]), clean(r["bowler"]), clean(r["non_striker"]),
                as_int(r["batter_runs"]), as_int(r["extra_runs"]), as_int(r["total_runs"]),
                clean(r["extras_json"]), clean(r["wickets_json"]),
            )
            for r in deliveries_raw
        ],
    )

    # 5. batting_stats
    batting_raw = read_csv("batting_stats.csv")
    cursor.executemany(
        "INSERT INTO batting_stats VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [
            (
                clean(r["player_id"]), clean(r["display_name"]), clean(r["season"]), as_int(r["matches"]),
                as_int(r["innings"]), as_int(r["runs"]), as_int(r["balls_faced"]), as_int(r["fours"]),
                as_int(r["sixes"]), as_int(r["dismissals"]), as_int(r["not_outs"]), as_int(r["fifties"]),
                as_int(r["hundreds"]), as_float(r["batting_average"]), as_float(r["strike_rate"]),
            )
            for r in batting_raw
        ],
    )

    # 6. bowling_stats (overs column already uses cricket notation X.Y)
    bowling_raw = read_csv("bowling_stats.csv")
    cursor.executemany(
        "INSERT INTO bowling_stats VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [
            (
                clean(r["player_id"]), clean(r["display_name"]), clean(r["season"]), as_int(r["matches"]),
                as_int(r["innings"]), as_int(r["legal_balls"]), as_float(r["overs"]), as_int(r["runs_conceded"]),
                as_int(r["wickets"]), as_float(r["economy"]), as_float(r["bowling_average"]), as_float(r["bowling_strike_rate"]),
            )
            for r in bowling_raw
        ],
    )

    # 7. team_season_stats
    teams_raw = read_csv("team_season_stats.csv")
    cursor.executemany(
        "INSERT INTO team_season_stats VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [
            (
                clean(r["season"]), clean(r["team"]), as_int(r["matches"]), as_int(r["wins"]),
                as_int(r["losses"]), as_int(r["no_result_or_tie"]), as_int(r["runs_for"]), as_int(r["runs_against"]),
            )
            for r in teams_raw
        ],
    )

    cursor.executescript("""
        CREATE INDEX IF NOT EXISTS idx_players_full_name ON players(full_name);
        CREATE INDEX IF NOT EXISTS idx_deliveries_match ON deliveries(match_id);
        CREATE INDEX IF NOT EXISTS idx_deliveries_match_innings ON deliveries(match_id, innings_no);
        CREATE INDEX IF NOT EXISTS idx_deliveries_batter ON deliveries(batter);
        CREATE INDEX IF NOT EXISTS idx_deliveries_bowler ON deliveries(bowler);
        CREATE INDEX IF NOT EXISTS idx_batting_player ON batting_stats(player_id);
        CREATE INDEX IF NOT EXISTS idx_bowling_player ON bowling_stats(player_id);
        CREATE INDEX IF NOT EXISTS idx_matches_season ON matches(season);
        CREATE INDEX IF NOT EXISTS idx_matches_date ON matches(date);
        CREATE INDEX IF NOT EXISTS idx_matches_team1 ON matches(team1);
        CREATE INDEX IF NOT EXISTS idx_matches_team2 ON matches(team2);
        CREATE INDEX IF NOT EXISTS idx_matches_winner ON matches(winner);
        CREATE INDEX IF NOT EXISTS idx_matches_venue ON matches(venue);
        CREATE INDEX IF NOT EXISTS idx_aliases_name ON player_match_aliases(player_name);
        CREATE INDEX IF NOT EXISTS idx_aliases_pid ON player_match_aliases(player_id);
    """)

    conn.commit()
    print("\nVerified SQLite Row Counts:")
    for t in ["players", "player_match_aliases", "matches", "deliveries", "batting_stats", "bowling_stats", "team_season_stats"]:
        cursor.execute(f"SELECT COUNT(*) FROM {t}")
        print(f"  {t}: {cursor.fetchone()[0]:,}")

    conn.close()
    print("\nSQLite database successfully built at database/ipl_analysis.db")


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description="Build or safely migrate the IPL SQLite database.")
    parser.add_argument("--force", action="store_true", help="Rebuild database from cleaned CSV files (backs up first if desired).")
    args = parser.parse_args()
    build_sqlite(force=args.force)
