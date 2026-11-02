import json
import sqlite3
from pathlib import Path

# Load 809 player full names
names_file = Path("scratch/all_809_player_full_names.json")
if not names_file.exists():
    raise FileNotFoundError("Full names JSON not found")

with open(names_file, "r", encoding="utf-8") as f:
    full_names_map = json.load(f)

db_paths = [
    Path("database/ipl_analysis.db"),
    Path("functions/database/ipl_analysis.db")
]

for db_path in db_paths:
    if not db_path.exists():
        print(f"Skipping {db_path} (does not exist)")
        continue

    print(f"\nProcessing {db_path}...")
    conn = sqlite3.connect(str(db_path))
    cursor = conn.cursor()

    # Check if full_name column exists
    cursor.execute("PRAGMA table_info(players)")
    cols = [c[1] for c in cursor.fetchall()]
    if "full_name" not in cols:
        print("Adding column 'full_name' to table 'players'...")
        cursor.execute("ALTER TABLE players ADD COLUMN full_name TEXT")

    # Update full_name for each player
    update_data = [(fname, pid) for pid, fname in full_names_map.items()]
    cursor.executemany("UPDATE players SET full_name = ? WHERE player_id = ?", update_data)
    conn.commit()

    # Create index on full_name
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_players_full_name ON players(full_name)")
    conn.commit()

    # Verify
    cursor.execute("SELECT COUNT(*) FROM players WHERE full_name IS NOT NULL AND full_name != ''")
    updated_count = cursor.fetchone()[0]
    cursor.execute("SELECT COUNT(*) FROM players")
    total_count = cursor.fetchone()[0]
    print(f"Updated {updated_count} / {total_count} players with full names in {db_path}.")

    cursor.execute("SELECT player_id, display_name, full_name FROM players WHERE display_name IN ('V Kohli', 'JJ Bumrah', 'RG Sharma', 'MS Dhoni')")
    for r in cursor.fetchall():
        print(f"  {r[1]} -> {r[2]}")

    conn.close()

print("\nDatabase update completed successfully!")
