import csv
import logging
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from backend.auction import (
    MAX_OVERSEAS_SQUAD,
    MAX_SQUAD_SIZE,
    compute_player_empirical_forte,
    evaluate_custom_auction_bid,
    get_franchise_auction_profile,
    list_all_franchises,
    simulate_franchise_trade,
)
from backend.cricket_stats import (
    batting_average,
    batting_strike_rate,
    bowling_average,
    bowling_economy,
    bowling_strike_rate,
    classify_match_result,
    count_bowler_wickets,
    count_fall_of_wickets,
    format_dismissal,
    format_overs,
    is_ball_faced,
    is_batter_dismissed,
    is_legal_delivery,
    is_super_over,
    normalize_venue,
    overs_as_float,
    parse_extras,
    parse_wickets,
    raw_venues_for_canonical,
    runs_conceded_by_bowler,
)
from backend.db import db_manager, execute_query, validate_schema

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger(__name__)

app = FastAPI(
    title="IPL Analytics & Auction War Room API",
    description="Empirically verified IPL historical analytics (2008–2026) and Auction Intelligence API.",
    version="2.0.0",
)

# Restrict CORS origins cleanly (never combine wildcard '*' with allow_credentials=True)
_DEFAULT_ORIGINS = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:8000",
    "http://127.0.0.1:8000",
    "https://ipl-analytics-webapp-2026.web.app",
    "https://ipl-analytics-webapp-2026.firebaseapp.com",
]
_env_origins = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "").split(",") if o.strip()]
ALLOWED_ORIGINS = _env_origins if _env_origins else _DEFAULT_ORIGINS

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Accept", "bypass-tunnel-reminder"],
)


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled error on %s %s: %s", request.method, request.url.path, exc)
    return JSONResponse(
        status_code=500,
        content={"detail": "An internal server error occurred. Please try again later."},
    )


ROOT = Path(__file__).resolve().parent.parent

COMMON_FIRST_NAME_MAP = {
    "virat": "%Kohli%",
    "rohit": "%RG Sharma%",
    "hardik": "%Pandya%",
    "jasprit": "%Bumrah%",
    "bumrah": "%Bumrah%",
    "sachin": "%Tendulkar%",
    "suresh": "%Raina%",
    "gautam": "%Gambhir%",
    "virender": "%Sehwag%",
    "yuvraj": "%Yuvraj%",
    "ravindra": "%Jadeja%",
    "shikhar": "%Dhawan%",
    "ashish": "%Nehra%",
    "zaheer": "%Z Khan%",
    "sourav": "%Ganguly%",
    "rahul": "%Rahul%",
    "anil": "%Kumble%",
    "harbhajan": "%Harbhajan%",
    "rishabh": "%Pant%",
    "pant": "%RR Pant%",
    "shreyas": "%SS Iyer%",
    "sanju": "%Samson%",
    "suryakumar": "%SA Yadav%",
    "sky": "%SA Yadav%",
    "dhoni": "%MS Dhoni%",
    "ms dhoni": "%MS Dhoni%",
    "kl": "%KL Rahul%",
    "kl rahul": "%KL Rahul%",
    "faf": "%du Plessis%",
    "glenn": "%Maxwell%",
    "maxwell": "%GJ Maxwell%",
    "andre": "%Russell%",
    "russell": "%AD Russell%",
    "sunil": "%Narine%",
    "narine": "%SP Narine%",
    "rashid": "%Rashid Khan%",
    "pat": "%Cummins%",
    "cummins": "%PJ Cummins%",
    "starc": "%MA Starc%",
    "travis": "%Head%",
    "head": "%TM Head%",
    "klaasen": "%H Klaasen%",
    "chahal": "%YS Chahal%",
    "kuldeep": "%Kuldeep Yadav%",
    "arshdeep": "%Arshdeep Singh%",
    "gill": "%Gill%",
    "shubman": "%Gill%",
    "ruturaj": "%Gaikwad%",
    "rinku": "%RK Singh%",
    "siraj": "%Siraj%",
    "shami": "%Mohammed Shami%",
    "boult": "%TA Boult%",
    "pollard": "%KA Pollard%",
    "bravo": "%DJ Bravo%",
    "malinga": "%SL Malinga%",
    "warner": "%DA Warner%",
    "buttler": "%JC Buttler%",
    "gayle": "%CH Gayle%",
    "abd": "%AB de Villiers%",
}

KNOWN_RAW_ONLY_PLAYER_IDS = {
    "b4296080",
    "6ab96cc2",
    "0edcb652",
    "f1809c03",
    "ff154ecd",
    "5708d0b6",
    "5b627626",
}


def _like_op() -> str:
    return "ILIKE" if db_manager.mode == "postgresql" else "LIKE"


def build_player_search_clauses(search: str, col_prefix: str = "p."):
    """Generate parameterized SQL WHERE fragment for smart player search including aliases."""
    s_clean = search.strip()
    words = s_clean.split()
    op = _like_op()
    clauses = []
    params = []

    clauses.append(
        f"({col_prefix}display_name {op} %s OR COALESCE({col_prefix}full_name, '') {op} %s "
        f"OR {col_prefix}player_id {op} %s OR COALESCE({col_prefix}registry_names, '') {op} %s "
        f"OR {col_prefix}player_id IN (SELECT player_id FROM player_match_aliases WHERE player_name {op} %s))"
    )
    pat = f"%{s_clean}%"
    params.extend([pat, pat, pat, pat, pat])

    low = s_clean.lower()
    if low in COMMON_FIRST_NAME_MAP:
        mp = COMMON_FIRST_NAME_MAP[low]
        clauses.append(f"({col_prefix}display_name {op} %s OR COALESCE({col_prefix}full_name, '') {op} %s)")
        params.extend([mp, mp])

    if len(words) >= 2:
        initial = words[0][0]
        last_word = words[-1]
        pattern = f"{initial}%{last_word}%"
        clauses.append(f"({col_prefix}display_name {op} %s OR COALESCE({col_prefix}full_name, '') {op} %s)")
        params.extend([pattern, pattern])
        clauses.append(f"({col_prefix}display_name {op} %s OR COALESCE({col_prefix}full_name, '') {op} %s)")
        params.extend([f"%{last_word}%", f"%{last_word}%"])

    return " (" + " OR ".join(clauses) + ") ", params


def sanitize_record(record: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    if not record:
        return {}
    sanitized = {}
    for k, v in record.items():
        if v is None or v == "NaN":
            sanitized[k] = None
        elif isinstance(v, float) and (v != v):
            sanitized[k] = None
        else:
            sanitized[k] = v
    return sanitized


def _get_player_full_names_map() -> Dict[str, str]:
    rows = execute_query("SELECT player_id, display_name, full_name FROM players")
    out: Dict[str, str] = {}
    for r in rows:
        fname = r.get("full_name") or r.get("display_name")
        if r.get("display_name") and r["display_name"] not in out:
            out[r["display_name"]] = fname
    return out


# -------------------------------------------------------------
# 1. STATUS, METADATA & ABOUT DATASET
# -------------------------------------------------------------
@app.get("/api/status")
def get_status():
    counts = {}
    for table in ["players", "player_match_aliases", "matches", "deliveries", "batting_stats", "bowling_stats", "team_season_stats"]:
        r = execute_query(f"SELECT COUNT(*) as c FROM {table}", fetchall=False)
        counts[table] = int(r["c"]) if r else 0

    return {
        "status": "online",
        "api_version": app.version,
        "database_mode": db_manager.mode,
        "database_message": db_manager.public_status,
        "row_counts": counts,
    }


@app.get("/api/about")
def get_about_dataset():
    counts = {}
    for table in ["players", "player_match_aliases", "matches", "deliveries", "batting_stats", "bowling_stats", "team_season_stats"]:
        r = execute_query(f"SELECT COUNT(*) as c FROM {table}", fetchall=False)
        counts[table] = int(r["c"]) if r else 0

    dr = execute_query("SELECT MIN(date) as min_d, MAX(date) as max_d, COUNT(DISTINCT season) as seasons FROM matches", fetchall=False) or {}
    teams_c = execute_query("SELECT COUNT(DISTINCT team) as c FROM team_season_stats", fetchall=False) or {}
    venues_rows = execute_query("SELECT DISTINCT venue FROM matches WHERE venue IS NOT NULL")
    canonical_venues = {normalize_venue(r["venue"]) for r in venues_rows}
    res_rows = execute_query("SELECT result, COUNT(*) as c FROM matches GROUP BY result")
    decisive = sum(int(r["c"]) for r in res_rows if r.get("result") is None)
    ties = sum(int(r["c"]) for r in res_rows if (r.get("result") or "").lower() == "tie")
    no_results = sum(int(r["c"]) for r in res_rows if (r.get("result") or "").lower() == "no result")
    so_dels = execute_query("SELECT COUNT(*) as c FROM deliveries WHERE innings_no > 2", fetchall=False) or {}

    id_breakdown = execute_query("SELECT identity_status, COUNT(*) as c FROM players GROUP BY identity_status")
    dup_names = execute_query("SELECT display_name, COUNT(*) as c FROM players GROUP BY display_name HAVING COUNT(*) > 1")

    raw_only_records = []
    raw_csv = ROOT / "data" / "cleaned" / "players_raw_clean.csv"
    if raw_csv.exists():
        with open(raw_csv, "r", encoding="utf-8-sig") as f:
            for row in csv.DictReader(f):
                sid = row.get("source_player_id")
                if sid in KNOWN_RAW_ONLY_PLAYER_IDS:
                    raw_only_records.append(row)

    return {
        "dataset_version": "2026.1-cleaned",
        "date_range": {"start": str(dr.get("min_d")), "end": str(dr.get("max_d"))},
        "counts": {
            **counts,
            "seasons": int(dr.get("seasons") or 0),
            "franchises": int(teams_c.get("c") or 0),
            "raw_venue_strings": len(venues_rows),
            "canonical_venues": len(canonical_venues),
            "decisive_matches": decisive,
            "tied_matches": ties,
            "no_result_matches": no_results,
            "super_over_deliveries": int(so_dels.get("c") or 0),
        },
        "identity_summary": {
            "status_counts": {r["identity_status"]: int(r["c"]) for r in id_breakdown},
            "duplicate_display_names": [{"display_name": r["display_name"], "count": int(r["c"])} for r in dup_names],
            "raw_only_non_participants": raw_only_records,
        },
        "methodology": [
            "Batting averages return null (not 0 or total runs) when dismissals = 0.",
            "Bowling overs use true cricket notation (e.g., 17 legal balls = 2.5 overs); economy divides by legal_balls / 6.",
            "Bowler-credited wickets exclude run out, retired hurt, retired out, and obstructing the field.",
            "Bowler runs conceded exclude byes, leg-byes, and penalty runs; wides and no-balls are included.",
            "Super Over deliveries (innings_no > 2) are separated from regular innings match statistics.",
            "Distinct players sharing a display name (e.g., Harmeet Singh: 0bf15e52 and 2a72fd4f) are never merged.",
            "Auction valuations, VFM %, and trade verdicts are model-generated estimates over a 2025 reference roster snapshot.",
        ],
        "sources": [
            "Cricsheet historical IPL match & ball-by-ball dataset (2007/08–2026)",
            "Cricsheet/ESPNCricinfo register & Wikidata SPARQL (P2697) for verified player full names",
        ],
    }


# -------------------------------------------------------------
# 2. DASHBOARD SUMMARY & CHARTS
# -------------------------------------------------------------
@app.get("/api/dashboard")
def get_dashboard(season: Optional[str] = None, team: Optional[str] = None):
    match_where = []
    match_params: List[Any] = []
    if season and season != "All":
        match_where.append("season = %s")
        match_params.append(season)
    if team and team != "All":
        match_where.append("(team1 = %s OR team2 = %s)")
        match_params.extend([team, team])

    where_clause = " WHERE " + " AND ".join(match_where) if match_where else ""

    m_res = execute_query(f"SELECT COUNT(*) as total_matches FROM matches{where_clause}", tuple(match_params), fetchall=False)
    total_matches = int(m_res["total_matches"]) if m_res else 0

    # Distinct players participating in filtered matches (if filtered) + global registry count
    global_players_res = execute_query("SELECT COUNT(*) as c FROM players", fetchall=False)
    global_players = int(global_players_res["c"]) if global_players_res else 0
    if match_where:
        p_res = execute_query(
            f"""
            SELECT COUNT(DISTINCT a.player_id) as c
            FROM player_match_aliases a
            JOIN matches m ON a.match_id = m.match_id
            {where_clause}
            """,
            tuple(match_params),
            fetchall=False,
        )
        filtered_players = int(p_res["c"]) if p_res else 0
    else:
        filtered_players = global_players

    # Deliveries filtered consistently by season AND team (regular innings only)
    del_where = ["d.innings_no <= 2"]
    del_params: List[Any] = []
    if season and season != "All":
        del_where.append("m.season = %s")
        del_params.append(season)
    if team and team != "All":
        del_where.append("(m.team1 = %s OR m.team2 = %s)")
        del_params.extend([team, team])
    del_clause = " WHERE " + " AND ".join(del_where)

    d_res = execute_query(
        f"SELECT COUNT(*) as total_deliveries FROM deliveries d JOIN matches m ON d.match_id = m.match_id {del_clause}",
        tuple(del_params),
        fetchall=False,
    )
    total_deliveries = int(d_res["total_deliveries"]) if d_res else 0

    seasons_res = execute_query("SELECT DISTINCT season FROM matches ORDER BY season DESC")
    available_seasons = [r["season"] for r in seasons_res if r["season"]]

    teams_res = execute_query("SELECT DISTINCT team FROM team_season_stats ORDER BY team ASC")
    available_teams = [r["team"] for r in teams_res if r["team"]]

    win_where = match_where + ["winner IS NOT NULL", "winner != ''"]
    if team and team != "All":
        win_where.append("winner = %s")
        win_params = match_params + [team]
    else:
        win_params = match_params
    win_clause = " WHERE " + " AND ".join(win_where)
    w_res = execute_query(f"SELECT COUNT(*) as total_wins FROM matches{win_clause}", tuple(win_params), fetchall=False)
    total_wins = int(w_res["total_wins"]) if w_res else 0

    # Global season matches chart (labeled as global in response metadata)
    season_chart = execute_query("""
        SELECT season, COUNT(*) as matches, COUNT(CASE WHEN winner IS NOT NULL AND winner != '' THEN 1 END) as dec_matches
        FROM matches
        GROUP BY season
        ORDER BY MIN(date) ASC
    """)

    # Team wins chart (filtered by season if chosen)
    tw_where = ["winner IS NOT NULL", "winner != ''"]
    tw_params: List[Any] = []
    if season and season != "All":
        tw_where.append("season = %s")
        tw_params.append(season)
    team_wins = execute_query(
        f"""
        SELECT winner as team, COUNT(*) as wins
        FROM matches
        WHERE {" AND ".join(tw_where)}
        GROUP BY winner
        ORDER BY wins DESC
        LIMIT 10
        """,
        tuple(tw_params),
    )

    # Season scoring trends (regular innings, filtered by team if selected)
    st_where = ["d.innings_no <= 2"]
    st_params: List[Any] = []
    if team and team != "All":
        st_where.append("d.batting_team = %s")
        st_params.append(team)
    season_trends = execute_query(
        f"""
        SELECT
            m.season,
            SUM(d.total_runs) as total_runs,
            SUM(d.extra_runs) as extra_runs,
            COUNT(*) as total_deliveries
        FROM deliveries d
        JOIN matches m ON d.match_id = m.match_id
        WHERE {" AND ".join(st_where)}
        GROUP BY m.season
        ORDER BY MIN(m.date) ASC
        """,
        tuple(st_params),
    )

    # Toss decisions pie (respects season + team filters)
    toss_rows = execute_query(
        f"SELECT toss_decision as name, COUNT(*) as value FROM matches{where_clause} GROUP BY toss_decision",
        tuple(match_params),
    )
    toss_decision_pie = [
        {"name": "Field First" if r["name"] == "field" else "Bat First", "value": int(r["value"])}
        for r in toss_rows if r.get("name")
    ]

    # Match outcome pie (accurately separates defending, chasing, ties, and no results)
    outcome_rows = execute_query(
        f"""
        SELECT
            CASE
                WHEN m.result = 'no result' THEN 'No Result'
                WHEN m.result = 'tie' THEN 'Super Over / Tie'
                WHEN m.winner = inn1.batting_team THEN 'Defending (Bat First)'
                WHEN m.winner = inn2.batting_team THEN 'Chasing (Field First)'
                ELSE 'Other'
            END as name,
            COUNT(*) as value
        FROM matches m
        LEFT JOIN (SELECT DISTINCT match_id, batting_team FROM deliveries WHERE innings_no = 1) inn1 ON m.match_id = inn1.match_id
        LEFT JOIN (SELECT DISTINCT match_id, batting_team FROM deliveries WHERE innings_no = 2) inn2 ON m.match_id = inn2.match_id
        {where_clause}
        GROUP BY name
        """,
        tuple(match_params),
    )
    match_outcome_pie = [sanitize_record(r) for r in outcome_rows if (r.get("value") or 0) > 0]

    # Boundary share pie (regular innings, respects season + team filters)
    b_where = ["d.innings_no <= 2"]
    b_params: List[Any] = []
    if season and season != "All":
        b_where.append("m.season = %s")
        b_params.append(season)
    if team and team != "All":
        b_where.append("d.batting_team = %s")
        b_params.append(team)
    b_res = execute_query(
        f"""
        SELECT
            SUM(CASE WHEN d.batter_runs = 4 THEN 4 ELSE 0 END) as fours_runs,
            SUM(CASE WHEN d.batter_runs = 6 THEN 6 ELSE 0 END) as sixes_runs,
            SUM(CASE WHEN d.batter_runs IN (1,2,3) THEN d.batter_runs ELSE 0 END) as singles_runs,
            SUM(d.extra_runs) as extra_runs
        FROM deliveries d
        JOIN matches m ON d.match_id = m.match_id
        WHERE {" AND ".join(b_where)}
        """,
        tuple(b_params),
        fetchall=False,
    ) or {}

    boundary_share_pie = [
        {"name": "Fours (4s)", "value": int(b_res.get("fours_runs") or 0), "color": "#FB542B"},
        {"name": "Sixes (6s)", "value": int(b_res.get("sixes_runs") or 0), "color": "#434FCF"},
        {"name": "Running (1s, 2s, 3s)", "value": int(b_res.get("singles_runs") or 0), "color": "#10B981"},
        {"name": "Extras", "value": int(b_res.get("extra_runs") or 0), "color": "#F59E0B"},
    ]

    return {
        "filters_applied": {"season": season or "All", "team": team or "All"},
        "summary": {
            "total_matches": total_matches,
            "total_players": filtered_players,
            "global_total_players": global_players,
            "total_deliveries": total_deliveries,
            "total_seasons": len(available_seasons),
            "available_seasons": available_seasons,
            "available_teams": available_teams,
            "total_wins": total_wins,
        },
        "charts": {
            "season_matches": season_chart,
            "team_wins": team_wins,
            "season_trends": season_trends,
            "toss_decision_pie": toss_decision_pie,
            "match_outcome_pie": match_outcome_pie,
            "boundary_share_pie": boundary_share_pie,
        },
        "chart_scopes": {
            "season_matches": "global",
            "team_wins": "filtered_by_season",
            "season_trends": "filtered_by_team",
            "toss_decision_pie": "filtered",
            "match_outcome_pie": "filtered",
            "boundary_share_pie": "filtered",
        },
    }


# -------------------------------------------------------------
# 3. SEASONS & FULL MATCH SCORECARDS
# -------------------------------------------------------------
@app.get("/api/seasons")
def list_seasons():
    return execute_query("""
        SELECT
            season,
            COUNT(*) as matches,
            MIN(date) as start_date,
            MAX(date) as end_date,
            COUNT(DISTINCT venue) as venues,
            COUNT(DISTINCT city) as cities
        FROM matches
        GROUP BY season
        ORDER BY MIN(date) ASC
    """)


@app.get("/api/matches")
def list_matches(
    season: Optional[str] = None,
    team: Optional[str] = None,
    venue: Optional[str] = None,
    search: Optional[str] = None,
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
):
    offset = (page - 1) * limit
    where_parts = []
    params: List[Any] = []
    op = _like_op()

    if season and season != "All":
        where_parts.append("season = %s")
        params.append(season)

    if team and team != "All":
        where_parts.append("(team1 = %s OR team2 = %s)")
        params.extend([team, team])

    if venue and venue != "All":
        raw_list = raw_venues_for_canonical(venue)
        ph = ", ".join(["%s"] * len(raw_list))
        where_parts.append(f"venue IN ({ph})")
        params.extend(raw_list)

    if search and search.strip():
        s_pat = f"%{search.strip()}%"
        where_parts.append(
            f"(team1 {op} %s OR team2 {op} %s OR venue {op} %s OR COALESCE(city, '') {op} %s "
            f"OR COALESCE(winner, '') {op} %s OR COALESCE(player_of_match, '') {op} %s)"
        )
        params.extend([s_pat] * 6)

    where_str = " WHERE " + " AND ".join(where_parts) if where_parts else ""

    cnt_res = execute_query(f"SELECT COUNT(*) as total FROM matches{where_str}", tuple(params), fetchall=False)
    total = int(cnt_res["total"]) if cnt_res else 0

    rows = execute_query(
        f"""
        SELECT match_id, date, season, team1, team2, venue, city, toss_winner, toss_decision,
               winner, result, result_margin, method, player_of_match
        FROM matches
        {where_str}
        ORDER BY date DESC, match_id DESC
        LIMIT %s OFFSET %s
        """,
        tuple(params) + (limit, offset),
    )

    data = []
    for r in rows:
        rec = sanitize_record(r)
        cat, label = classify_match_result(rec)
        rec["result_category"] = cat
        rec["result_label"] = label
        rec["canonical_venue"] = normalize_venue(rec.get("venue"))
        data.append(rec)

    return {
        "total": total,
        "page": page,
        "limit": limit,
        "pages": max(1, (total + limit - 1) // limit),
        "data": data,
    }


@app.get("/api/matches/{match_id}")
def get_match_detail(match_id: str):
    m = execute_query("SELECT * FROM matches WHERE match_id = %s", (match_id,), fetchall=False)
    if not m:
        raise HTTPException(status_code=404, detail="Match not found")

    match_rec = sanitize_record(m)
    cat, label = classify_match_result(match_rec)
    match_rec["result_category"] = cat
    match_rec["result_label"] = label
    match_rec["canonical_venue"] = normalize_venue(match_rec.get("venue"))

    deliveries = execute_query(
        """
        SELECT innings_no, batting_team, over_number, delivery_position,
               batter, bowler, non_striker, batter_runs, extra_runs, total_runs,
               extras_json, wickets_json
        FROM deliveries
        WHERE match_id = %s
        ORDER BY innings_no ASC, over_number ASC, delivery_position ASC
        """,
        (match_id,),
    )

    innings_map: Dict[int, Dict[str, Any]] = {}
    for d in deliveries:
        inn_no = int(d["innings_no"])
        if inn_no not in innings_map:
            innings_map[inn_no] = {
                "innings_no": inn_no,
                "is_super_over": is_super_over(inn_no),
                "batting_team": d["batting_team"],
                "batter_runs": 0,
                "extra_runs": 0,
                "total_runs": 0,
                "legal_balls": 0,
                "wickets": 0,
                "extras_breakdown": {"wides": 0, "noballs": 0, "byes": 0, "legbyes": 0, "penalty": 0},
                "batters": {},
                "batter_order": [],
                "bowlers": {},
                "bowler_order": [],
                "fall_of_wickets": [],
                "over_progression": {},
            }

        inn = innings_map[inn_no]
        extras = parse_extras(d.get("extras_json"))
        wickets = parse_wickets(d.get("wickets_json"))
        b_runs = int(d.get("batter_runs") or 0)
        e_runs = int(d.get("extra_runs") or 0)
        t_runs = int(d.get("total_runs") or 0)
        over_no = int(d.get("over_number") or 0)
        batter = d["batter"]
        bowler = d["bowler"]

        inn["batter_runs"] += b_runs
        inn["extra_runs"] += e_runs
        inn["total_runs"] += t_runs
        for ek, ev in extras.items():
            inn["extras_breakdown"][ek] = inn["extras_breakdown"].get(ek, 0) + ev

        legal = is_legal_delivery(extras)
        if legal:
            inn["legal_balls"] += 1

        # Batting scorecard tracking
        if batter not in inn["batters"]:
            inn["batter_order"].append(batter)
            inn["batters"][batter] = {
                "batter": batter,
                "batting_team": d["batting_team"],
                "runs": 0,
                "balls": 0,
                "fours": 0,
                "sixes": 0,
                "dots": 0,
                "dismissal": "not out",
            }
        bs = inn["batters"][batter]
        bs["runs"] += b_runs
        if is_ball_faced(extras):
            bs["balls"] += 1
            if b_runs == 0:
                bs["dots"] += 1
        if b_runs == 4:
            bs["fours"] += 1
        elif b_runs == 6:
            bs["sixes"] += 1

        # Bowling scorecard tracking
        if bowler not in inn["bowlers"]:
            inn["bowler_order"].append(bowler)
            inn["bowlers"][bowler] = {
                "bowler": bowler,
                "runs_conceded": 0,
                "legal_balls": 0,
                "wickets": 0,
                "wides": 0,
                "noballs": 0,
                "dots": 0,
            }
        bw = inn["bowlers"][bowler]
        rc = runs_conceded_by_bowler(t_runs, extras)
        bw["runs_conceded"] += rc
        if legal:
            bw["legal_balls"] += 1
            if rc == 0:
                bw["dots"] += 1
        bw["wides"] += extras.get("wides", 0)
        bw["noballs"] += extras.get("noballs", 0)
        bw["wickets"] += count_bowler_wickets(wickets)

        # Wickets & Fall of Wickets
        if wickets:
            for w in wickets:
                player_out = w.get("player_out")
                kind = str(w.get("kind", "")).strip().lower()
                disp = format_dismissal(w, bowler)
                if player_out:
                    if player_out not in inn["batters"]:
                        inn["batter_order"].append(player_out)
                        inn["batters"][player_out] = {
                            "batter": player_out,
                            "batting_team": d["batting_team"],
                            "runs": 0,
                            "balls": 0,
                            "fours": 0,
                            "sixes": 0,
                            "dots": 0,
                            "dismissal": disp,
                        }
                    else:
                        inn["batters"][player_out]["dismissal"] = disp
                if kind != "retired hurt":
                    inn["wickets"] += 1
                    inn["fall_of_wickets"].append({
                        "wicket_no": inn["wickets"],
                        "score": inn["total_runs"],
                        "over": format_overs(inn["legal_balls"]),
                        "player_out": player_out,
                        "dismissal": disp,
                    })

        # Over progression
        if over_no not in inn["over_progression"]:
            inn["over_progression"][over_no] = {"over": over_no + 1, "runs": 0, "wickets": 0}
        inn["over_progression"][over_no]["runs"] += t_runs
        inn["over_progression"][over_no]["wickets"] += count_fall_of_wickets(wickets)

    innings_summary = []
    full_scorecard = []
    all_batters_agg: List[Dict[str, Any]] = []
    all_bowlers_agg: List[Dict[str, Any]] = []
    progression_by_over: Dict[int, Dict[str, Any]] = {}

    for inn_no in sorted(innings_map.keys()):
        inn = innings_map[inn_no]
        overs_str = format_overs(inn["legal_balls"])
        run_rate = bowling_economy(inn["total_runs"], inn["legal_balls"])

        batting_rows = []
        for bname in inn["batter_order"]:
            b = inn["batters"][bname]
            sr = batting_strike_rate(b["runs"], b["balls"])
            batting_rows.append({**b, "strike_rate": sr})
            if not inn["is_super_over"]:
                all_batters_agg.append({**b, "strike_rate": sr})

        bowling_rows = []
        for bwname in inn["bowler_order"]:
            bw = inn["bowlers"][bwname]
            b_econ = bowling_economy(bw["runs_conceded"], bw["legal_balls"])
            entry = {
                **bw,
                "overs": format_overs(bw["legal_balls"]),
                "economy": b_econ,
            }
            bowling_rows.append(entry)
            if not inn["is_super_over"]:
                all_bowlers_agg.append(entry)

        cumulative = 0
        over_list = []
        for ov_idx in sorted(inn["over_progression"].keys()):
            ov = inn["over_progression"][ov_idx]
            cumulative += ov["runs"]
            ov_entry = {
                "over": ov["over"],
                "runs": ov["runs"],
                "wickets": ov["wickets"],
                "cumulative_runs": cumulative,
            }
            over_list.append(ov_entry)
            if not inn["is_super_over"] and inn_no in (1, 2):
                p_row = progression_by_over.setdefault(ov["over"], {"over": ov["over"]})
                p_row[f"inn{inn_no}_runs"] = cumulative
                p_row[f"inn{inn_no}_team"] = inn["batting_team"]

        innings_summary.append({
            "innings_no": inn["innings_no"],
            "is_super_over": inn["is_super_over"],
            "batting_team": inn["batting_team"],
            "batter_runs": inn["batter_runs"],
            "extra_runs": inn["extra_runs"],
            "total_runs": inn["total_runs"],
            "wickets": inn["wickets"],
            "legal_balls": inn["legal_balls"],
            "total_deliveries": inn["legal_balls"],  # backwards compatibility
            "overs": overs_str,
            "run_rate": run_rate,
            "extras_breakdown": inn["extras_breakdown"],
        })

        full_scorecard.append({
            "innings_no": inn["innings_no"],
            "is_super_over": inn["is_super_over"],
            "batting_team": inn["batting_team"],
            "total_runs": inn["total_runs"],
            "wickets": inn["wickets"],
            "overs": overs_str,
            "run_rate": run_rate,
            "extras_breakdown": inn["extras_breakdown"],
            "batting": batting_rows,
            "bowling": bowling_rows,
            "fall_of_wickets": inn["fall_of_wickets"],
            "over_progression": over_list,
        })

    top_batters = sorted(all_batters_agg, key=lambda x: (-x["runs"], x["balls"]))[:6]
    top_bowlers = sorted(all_bowlers_agg, key=lambda x: (-x["wickets"], x["runs_conceded"]))[:6]
    progression_chart = [progression_by_over[k] for k in sorted(progression_by_over.keys())]

    return {
        "match": match_rec,
        "innings": innings_summary,
        "top_batters": top_batters,
        "top_bowlers": top_bowlers,
        "scorecard": full_scorecard,
        "progression_chart": progression_chart,
    }


# -------------------------------------------------------------
# 4. PLAYER DIRECTORY, COMPARISON & PROFILES
# -------------------------------------------------------------
@app.get("/api/players")
def list_players(
    search: Optional[str] = None,
    season: Optional[str] = None,
    role: Optional[str] = None,
    page: int = Query(1, ge=1),
    limit: int = Query(24, ge=1, le=100),
):
    offset = (page - 1) * limit
    where_parts = []
    params: List[Any] = []

    if search and search.strip():
        s_clause, s_params = build_player_search_clauses(search, "p.")
        where_parts.append(s_clause)
        params.extend(s_params)

    if role == "batter":
        where_parts.append("p.player_id IN (SELECT DISTINCT player_id FROM batting_stats)")
    elif role == "bowler":
        where_parts.append("p.player_id IN (SELECT DISTINCT player_id FROM bowling_stats)")

    if season and season != "All":
        where_parts.append(
            "(p.player_id IN (SELECT player_id FROM batting_stats WHERE season = %s) "
            "OR p.player_id IN (SELECT player_id FROM bowling_stats WHERE season = %s))"
        )
        params.extend([season, season])

    where_str = " WHERE " + " AND ".join(where_parts) if where_parts else ""

    cnt = execute_query(f"SELECT COUNT(*) as total FROM players p {where_str}", tuple(params), fetchall=False)
    total = int(cnt["total"]) if cnt else 0

    rows = execute_query(
        f"""
        SELECT
            p.player_id,
            p.display_name,
            COALESCE(p.full_name, p.display_name) as full_name,
            p.identity_status,
            p.identity_source,
            p.alias_count,
            p.matches_seen,
            p.registry_names,
            b.total_runs,
            bw.total_wickets
        FROM players p
        LEFT JOIN (SELECT player_id, SUM(runs) as total_runs FROM batting_stats GROUP BY player_id) b ON p.player_id = b.player_id
        LEFT JOIN (SELECT player_id, SUM(wickets) as total_wickets FROM bowling_stats GROUP BY player_id) bw ON p.player_id = bw.player_id
        {where_str}
        ORDER BY p.matches_seen DESC, p.display_name ASC
        LIMIT %s OFFSET %s
        """,
        tuple(params) + (limit, offset),
    )

    return {
        "total": total,
        "page": page,
        "limit": limit,
        "pages": max(1, (total + limit - 1) // limit),
        "data": [sanitize_record(r) for r in rows],
    }


def _build_player_career_summary(player_id: str) -> Dict[str, Any]:
    c_bat = execute_query(
        """
        SELECT
            SUM(matches) as matches,
            SUM(innings) as innings,
            SUM(runs) as runs,
            SUM(balls_faced) as balls_faced,
            SUM(fours) as fours,
            SUM(sixes) as sixes,
            SUM(dismissals) as dismissals,
            SUM(not_outs) as not_outs,
            SUM(fifties) as fifties,
            SUM(hundreds) as hundreds
        FROM batting_stats
        WHERE player_id = %s
        """,
        (player_id,),
        fetchall=False,
    )

    if c_bat and c_bat.get("runs") is not None:
        runs = int(c_bat["runs"] or 0)
        dismissals = int(c_bat["dismissals"] or 0)
        balls = int(c_bat["balls_faced"] or 0)
        c_bat = {
            "matches": int(c_bat["matches"] or 0),
            "innings": int(c_bat["innings"] or 0),
            "runs": runs,
            "balls_faced": balls,
            "fours": int(c_bat["fours"] or 0),
            "sixes": int(c_bat["sixes"] or 0),
            "dismissals": dismissals,
            "not_outs": int(c_bat["not_outs"] or 0),
            "fifties": int(c_bat["fifties"] or 0),
            "hundreds": int(c_bat["hundreds"] or 0),
            "career_average": batting_average(runs, dismissals),
            "career_strike_rate": batting_strike_rate(runs, balls),
        }
    else:
        c_bat = {
            "matches": 0, "innings": 0, "runs": 0, "balls_faced": 0,
            "fours": 0, "sixes": 0, "dismissals": 0, "not_outs": 0,
            "fifties": 0, "hundreds": 0, "career_average": None, "career_strike_rate": None,
        }

    c_bowl = execute_query(
        """
        SELECT
            SUM(matches) as matches,
            SUM(innings) as innings,
            SUM(legal_balls) as legal_balls,
            SUM(runs_conceded) as runs_conceded,
            SUM(wickets) as wickets
        FROM bowling_stats
        WHERE player_id = %s
        """,
        (player_id,),
        fetchall=False,
    )

    if c_bowl and c_bowl.get("legal_balls") is not None:
        lb = int(c_bowl["legal_balls"] or 0)
        rc = int(c_bowl["runs_conceded"] or 0)
        wk = int(c_bowl["wickets"] or 0)
        c_bowl = {
            "matches": int(c_bowl["matches"] or 0),
            "innings": int(c_bowl["innings"] or 0),
            "legal_balls": lb,
            "total_overs": overs_as_float(lb),
            "overs_display": format_overs(lb),
            "runs_conceded": rc,
            "wickets": wk,
            "career_economy": bowling_economy(rc, lb),
            "career_average": bowling_average(rc, wk),
            "career_strike_rate": bowling_strike_rate(lb, wk),
        }
    else:
        c_bowl = {
            "matches": 0, "innings": 0, "legal_balls": 0,
            "total_overs": 0.0, "overs_display": "0.0", "runs_conceded": 0,
            "wickets": 0, "career_economy": None, "career_average": None, "career_strike_rate": None,
        }

    return {"career_batting": c_bat, "career_bowling": c_bowl}


@app.get("/api/players/compare")
def compare_players(ids: str = Query(..., description="Comma-separated 2 to 4 player_ids")):
    player_ids = []
    for raw in ids.split(","):
        pid = raw.strip()
        if pid and pid not in player_ids:
            player_ids.append(pid)

    if len(player_ids) < 2 or len(player_ids) > 4:
        raise HTTPException(status_code=400, detail="Please provide between 2 and 4 distinct player IDs.")

    compared = []
    all_seasons = set()
    for pid in player_ids:
        p = execute_query("SELECT * FROM players WHERE player_id = %s", (pid,), fetchall=False)
        if not p:
            raise HTTPException(status_code=404, detail=f"Player ID '{pid}' not found.")

        p_rec = sanitize_record(p)
        p_rec["full_name"] = p_rec.get("full_name") or p_rec["display_name"]
        careers = _build_player_career_summary(pid)
        bat_seasons = [sanitize_record(r) for r in execute_query("SELECT * FROM batting_stats WHERE player_id = %s ORDER BY season ASC", (pid,))]
        bowl_seasons = [sanitize_record(r) for r in execute_query("SELECT * FROM bowling_stats WHERE player_id = %s ORDER BY season ASC", (pid,))]
        for r in bat_seasons:
            all_seasons.add(r["season"])
        for r in bowl_seasons:
            all_seasons.add(r["season"])

        forte_stat = compute_player_empirical_forte(p_rec["display_name"], player_id=pid)
        compared.append({
            "player": p_rec,
            "forte": forte_stat["forte"],
            "phase_analysis": forte_stat["phase_analysis"],
            **careers,
            "batting_seasons": bat_seasons,
            "bowling_seasons": bowl_seasons,
        })

    sorted_seasons = sorted(all_seasons)
    batting_trend = []
    bowling_trend = []
    for s in sorted_seasons:
        b_pt: Dict[str, Any] = {"season": s}
        bw_pt: Dict[str, Any] = {"season": s}
        for c in compared:
            pid = c["player"]["player_id"]
            bs = next((r for r in c["batting_seasons"] if r["season"] == s), None)
            bws = next((r for r in c["bowling_seasons"] if r["season"] == s), None)
            b_pt[pid] = bs["runs"] if bs else None
            bw_pt[pid] = bws["wickets"] if bws else None
        batting_trend.append(b_pt)
        bowling_trend.append(bw_pt)

    return {
        "players": compared,
        "seasons": sorted_seasons,
        "batting_trend": batting_trend,
        "bowling_trend": bowling_trend,
    }


def _compute_opponent_splits(player_id: str, aliases: List[str]) -> List[Dict[str, Any]]:
    if not aliases:
        return []
    m_rows = execute_query(
        "SELECT DISTINCT match_id FROM player_match_aliases WHERE player_id = %s",
        (player_id,),
    )
    match_ids = [r["match_id"] for r in m_rows]
    if not match_ids:
        return []

    name_ph = ", ".join(["%s"] * len(aliases))
    # Query matches in one pass for opponent lookup
    matches_map = {
        r["match_id"]: (r["team1"], r["team2"])
        for r in execute_query("SELECT match_id, team1, team2 FROM matches")
    }
    if len(match_ids) <= 400:
        mid_ph = ", ".join(["%s"] * len(match_ids))
        dels = execute_query(
            f"""
            SELECT match_id, batting_team, batter, bowler, batter_runs, total_runs, extras_json, wickets_json
            FROM deliveries
            WHERE innings_no <= 2 AND match_id IN ({mid_ph})
              AND (batter IN ({name_ph}) OR bowler IN ({name_ph}))
            """,
            tuple(match_ids) + tuple(aliases) + tuple(aliases),
        )
    else:
        dels = execute_query(
            f"""
            SELECT match_id, batting_team, batter, bowler, batter_runs, total_runs, extras_json, wickets_json
            FROM deliveries
            WHERE innings_no <= 2 AND (batter IN ({name_ph}) OR bowler IN ({name_ph}))
            """,
            tuple(aliases) + tuple(aliases),
        )

    alias_set = set(aliases)
    splits: Dict[str, Dict[str, Any]] = {}
    for d in dels:
        mid = d["match_id"]
        teams = matches_map.get(mid)
        if not teams:
            continue
        t1, t2 = teams
        bat_team = d["batting_team"]
        extras = parse_extras(d.get("extras_json"))
        wickets = parse_wickets(d.get("wickets_json"))

        if d["batter"] in alias_set:
            opp = t2 if bat_team == t1 else t1
            row = splits.setdefault(opp, {"opponent": opp, "matches": set(), "runs": 0, "balls": 0, "wickets": 0, "runs_conceded": 0, "legal_balls": 0})
            row["matches"].add(mid)
            row["runs"] += int(d.get("batter_runs") or 0)
            if is_ball_faced(extras):
                row["balls"] += 1

        if d["bowler"] in alias_set:
            opp = bat_team
            row = splits.setdefault(opp, {"opponent": opp, "matches": set(), "runs": 0, "balls": 0, "wickets": 0, "runs_conceded": 0, "legal_balls": 0})
            row["matches"].add(mid)
            row["runs_conceded"] += runs_conceded_by_bowler(int(d.get("total_runs") or 0), extras)
            if is_legal_delivery(extras):
                row["legal_balls"] += 1
            row["wickets"] += count_bowler_wickets(wickets)

    result = []
    for opp, st in splits.items():
        result.append({
            "opponent": opp,
            "matches": len(st["matches"]),
            "runs": st["runs"],
            "balls": st["balls"],
            "strike_rate": batting_strike_rate(st["runs"], st["balls"]),
            "wickets": st["wickets"],
            "overs": format_overs(st["legal_balls"]),
            "economy": bowling_economy(st["runs_conceded"], st["legal_balls"]),
        })
    result.sort(key=lambda x: (-x["matches"], -x["runs"], -x["wickets"]))
    return result


@app.get("/api/players/{player_id}")
def get_player_profile(player_id: str):
    player = execute_query("SELECT * FROM players WHERE player_id = %s", (player_id,), fetchall=False)
    if not player:
        raise HTTPException(status_code=404, detail="Player not found")

    p_rec = sanitize_record(player)
    p_rec["full_name"] = p_rec.get("full_name") or p_rec["display_name"]

    batting_seasons = execute_query("SELECT * FROM batting_stats WHERE player_id = %s ORDER BY season ASC", (player_id,))
    bowling_seasons = execute_query("SELECT * FROM bowling_stats WHERE player_id = %s ORDER BY season ASC", (player_id,))
    careers = _build_player_career_summary(player_id)

    aliases = [
        a["player_name"]
        for a in execute_query(
            "SELECT DISTINCT player_name FROM player_match_aliases WHERE player_id = %s ORDER BY player_name ASC",
            (player_id,),
        )
    ]

    forte_stat = compute_player_empirical_forte(p_rec["display_name"], player_id=player_id)
    opponent_splits = _compute_opponent_splits(player_id, aliases or [p_rec["display_name"]])

    # Check if display_name is ambiguous across master registry
    same_name = execute_query(
        "SELECT player_id, display_name, full_name, matches_seen FROM players WHERE display_name = %s AND player_id != %s",
        (p_rec["display_name"], player_id),
    )

    return {
        "player": p_rec,
        "forte": forte_stat["forte"],
        "phase_analysis": forte_stat["phase_analysis"],
        "career_batting": sanitize_record(careers["career_batting"]),
        "career_bowling": sanitize_record(careers["career_bowling"]),
        "batting_seasons": [sanitize_record(r) for r in batting_seasons],
        "bowling_seasons": [sanitize_record(r) for r in bowling_seasons],
        "opponent_splits": opponent_splits,
        "aliases": aliases,
        "identity_warning": (
            f"Note: {len(same_name)} other distinct player record(s) share the display name '{p_rec['display_name']}'. "
            "Statistics are strictly scoped to this player_id."
            if same_name else None
        ),
    }


# -------------------------------------------------------------
# 5. TEAM ANALYSIS
# -------------------------------------------------------------
@app.get("/api/teams")
def list_teams():
    teams_res = execute_query("SELECT DISTINCT team FROM team_season_stats ORDER BY team ASC")
    teams = [r["team"] for r in teams_res]

    overview = execute_query("""
        SELECT
            team,
            SUM(matches) as matches,
            SUM(wins) as wins,
            SUM(losses) as losses,
            SUM(no_result_or_tie) as no_result_or_tie,
            SUM(runs_for) as total_runs_for,
            SUM(runs_against) as total_runs_against
        FROM team_season_stats
        GROUP BY team
        ORDER BY wins DESC
    """)

    return {
        "teams": teams,
        "overview": [sanitize_record(t) for t in overview],
    }


@app.get("/api/teams/{team_name}")
def get_team_profile(team_name: str):
    seasons = execute_query("SELECT * FROM team_season_stats WHERE team = %s ORDER BY season ASC", (team_name,))
    if not seasons:
        raise HTTPException(status_code=404, detail="Team not found")

    overall = execute_query(
        """
        SELECT
            team,
            SUM(matches) as matches,
            SUM(wins) as wins,
            SUM(losses) as losses,
            SUM(no_result_or_tie) as no_result_or_tie,
            SUM(runs_for) as total_runs_for,
            SUM(runs_against) as total_runs_against
        FROM team_season_stats
        WHERE team = %s
        GROUP BY team
        """,
        (team_name,),
        fetchall=False,
    )

    recent_matches = execute_query(
        """
        SELECT match_id, date, season, team1, team2, venue, city, toss_winner, toss_decision, winner, result, result_margin, method, player_of_match
        FROM matches
        WHERE team1 = %s OR team2 = %s
        ORDER BY date DESC, match_id DESC
        LIMIT 15
        """,
        (team_name, team_name),
    )

    full_names = _get_player_full_names_map()
    top_batters_raw = execute_query(
        """
        SELECT batter, SUM(batter_runs) as total_runs, COUNT(DISTINCT match_id) as matches
        FROM deliveries
        WHERE batting_team = %s AND innings_no <= 2
        GROUP BY batter
        ORDER BY total_runs DESC
        LIMIT 10
        """,
        (team_name,),
    )
    top_batters = [
        {
            **sanitize_record(b),
            "full_name": full_names.get(b["batter"], b["batter"]),
        }
        for b in top_batters_raw
    ]

    return {
        "team_name": team_name,
        "overall": sanitize_record(overall),
        "seasons": [sanitize_record(s) for s in seasons],
        "recent_matches": [sanitize_record(m) for m in recent_matches],
        "top_batters": top_batters,
    }


# -------------------------------------------------------------
# 6. VENUE ANALYTICS
# -------------------------------------------------------------
@app.get("/api/venues")
def get_venues_analytics(
    season: Optional[str] = None,
    team: Optional[str] = None,
    venue: Optional[str] = None,
):
    where_parts = []
    params: List[Any] = []
    if season and season != "All":
        where_parts.append("season = %s")
        params.append(season)
    if team and team != "All":
        where_parts.append("(team1 = %s OR team2 = %s)")
        params.extend([team, team])
    if venue and venue != "All":
        raw_list = raw_venues_for_canonical(venue)
        ph = ", ".join(["%s"] * len(raw_list))
        where_parts.append(f"venue IN ({ph})")
        params.extend(raw_list)

    where_str = " WHERE " + " AND ".join(where_parts) if where_parts else ""
    matches = execute_query(
        f"""
        SELECT match_id, date, season, team1, team2, venue, city, toss_winner, toss_decision, winner, result, method
        FROM matches
        {where_str}
        ORDER BY date ASC
        """,
        tuple(params),
    )

    # Regular innings totals per match (innings 1 and 2 only)
    inn_rows = execute_query("""
        SELECT match_id, innings_no, batting_team, SUM(total_runs) as total_runs
        FROM deliveries
        WHERE innings_no IN (1, 2)
        GROUP BY match_id, innings_no, batting_team
    """)
    inn_by_match: Dict[str, Dict[int, Dict[str, Any]]] = {}
    for r in inn_rows:
        inn_by_match.setdefault(r["match_id"], {})[int(r["innings_no"])] = {
            "batting_team": r["batting_team"],
            "total_runs": int(r["total_runs"] or 0),
        }

    venue_stats: Dict[str, Dict[str, Any]] = {}
    selected_trends: Dict[str, Dict[str, Any]] = {}
    selected_team_records: Dict[str, Dict[str, Any]] = {}

    for m in matches:
        c_venue = normalize_venue(m.get("venue"))
        vs = venue_stats.setdefault(c_venue, {
            "venue": c_venue,
            "raw_names": set(),
            "city": m.get("city"),
            "matches": 0,
            "first_inn_scores": [],
            "all_inn_scores": [],
            "bat_first_wins": 0,
            "chasing_wins": 0,
            "ties": 0,
            "no_results": 0,
        })
        if m.get("venue"):
            vs["raw_names"].add(m["venue"])
        if not vs["city"] and m.get("city"):
            vs["city"] = m["city"]
        vs["matches"] += 1

        mi = inn_by_match.get(m["match_id"], {})
        inn1 = mi.get(1)
        inn2 = mi.get(2)
        if inn1:
            vs["first_inn_scores"].append(inn1["total_runs"])
            vs["all_inn_scores"].append(inn1["total_runs"])
        if inn2:
            vs["all_inn_scores"].append(inn2["total_runs"])

        res_type = (m.get("result") or "").lower()
        winner = m.get("winner")
        if res_type == "no result":
            vs["no_results"] += 1
        elif res_type == "tie":
            vs["ties"] += 1
        elif winner:
            if inn1 and winner == inn1["batting_team"]:
                vs["bat_first_wins"] += 1
            elif inn2 and winner == inn2["batting_team"]:
                vs["chasing_wins"] += 1

        # Scoring trend & team breakdown (for current filtered selection)
        s = m["season"]
        tr = selected_trends.setdefault(s, {"season": s, "matches": 0, "first_inn_sum": 0, "first_inn_cnt": 0})
        tr["matches"] += 1
        if inn1:
            tr["first_inn_sum"] += inn1["total_runs"]
            tr["first_inn_cnt"] += 1

        for t_name in (m["team1"], m["team2"]):
            rec = selected_team_records.setdefault(t_name, {"team": t_name, "matches": 0, "wins": 0, "losses": 0, "no_result_or_tie": 0})
            rec["matches"] += 1
            if res_type in ("no result", "tie") or not winner:
                rec["no_result_or_tie"] += 1
            elif winner == t_name:
                rec["wins"] += 1
            else:
                rec["losses"] += 1

    venues_list = []
    for v_name, vs in venue_stats.items():
        first_scores = vs["first_inn_scores"]
        all_scores = vs["all_inn_scores"]
        venues_list.append({
            "venue": v_name,
            "city": vs["city"],
            "raw_names": sorted(vs["raw_names"]),
            "matches": vs["matches"],
            "avg_first_innings": round(sum(first_scores) / len(first_scores), 1) if first_scores else None,
            "highest_score": max(all_scores) if all_scores else None,
            "lowest_score": min(all_scores) if all_scores else None,
            "bat_first_wins": vs["bat_first_wins"],
            "chasing_wins": vs["chasing_wins"],
            "ties": vs["ties"],
            "no_results": vs["no_results"],
        })
    venues_list.sort(key=lambda x: (-x["matches"], x["venue"]))

    trends_list = [
        {
            "season": s,
            "matches": tr["matches"],
            "avg_first_innings": round(tr["first_inn_sum"] / tr["first_inn_cnt"], 1) if tr["first_inn_cnt"] else None,
        }
        for s, tr in sorted(selected_trends.items())
    ]

    team_perf = [
        {
            **r,
            "win_pct": round((r["wins"] / r["matches"]) * 100.0, 1) if r["matches"] else None,
        }
        for r in selected_team_records.values()
    ]
    team_perf.sort(key=lambda x: (-x["wins"], -x["matches"]))

    # Available canonical venue names (global list for dropdown)
    all_raw_v = execute_query("SELECT DISTINCT venue FROM matches WHERE venue IS NOT NULL")
    available_venues = sorted({normalize_venue(r["venue"]) for r in all_raw_v})
    available_seasons = [r["season"] for r in execute_query("SELECT DISTINCT season FROM matches ORDER BY season DESC")]
    available_teams = [r["team"] for r in execute_query("SELECT DISTINCT team FROM team_season_stats ORDER BY team ASC")]

    return {
        "filters_applied": {"season": season or "All", "team": team or "All", "venue": venue or "All"},
        "available_venues": available_venues,
        "available_seasons": available_seasons,
        "available_teams": available_teams,
        "venues": venues_list,
        "scoring_trends": trends_list,
        "team_performance": team_perf,
    }


# -------------------------------------------------------------
# 7. BATTING & BOWLING ANALYTICS
# -------------------------------------------------------------
@app.get("/api/batting")
def get_batting_analytics(
    season: Optional[str] = None,
    search: Optional[str] = None,
    sort_by: str = "runs",
    order: str = "desc",
    page: int = Query(1, ge=1),
    limit: int = Query(25, ge=1, le=100),
):
    offset = (page - 1) * limit
    where_parts = []
    params: List[Any] = []

    if season and season != "All":
        where_parts.append("b.season = %s")
        params.append(season)

    if search and search.strip():
        s_clause, s_params = build_player_search_clauses(search, "p.")
        where_parts.append(s_clause)
        params.extend(s_params)

    where_str = " WHERE " + " AND ".join(where_parts) if where_parts else ""

    valid_sorts = {
        "runs": "b.runs",
        "balls_faced": "b.balls_faced",
        "batting_average": "b.batting_average",
        "strike_rate": "b.strike_rate",
        "sixes": "b.sixes",
        "fours": "b.fours",
        "fifties": "b.fifties",
        "hundreds": "b.hundreds",
        "matches": "b.matches",
        "innings": "b.innings",
        "dismissals": "b.dismissals",
    }
    sort_expr = valid_sorts.get(sort_by, "b.runs")
    sort_ord = "ASC" if order.lower() == "asc" else "DESC"

    cnt = execute_query(
        f"SELECT COUNT(*) as total FROM batting_stats b LEFT JOIN players p ON b.player_id = p.player_id {where_str}",
        tuple(params),
        fetchall=False,
    )
    total = int(cnt["total"]) if cnt else 0

    order_clause = (
        f"ORDER BY CASE WHEN {sort_expr} IS NULL THEN 1 ELSE 0 END ASC, {sort_expr} {sort_ord}, b.runs DESC"
    )

    rows = execute_query(
        f"""
        SELECT
            b.player_id,
            b.display_name,
            COALESCE(p.full_name, b.display_name) as full_name,
            b.season,
            b.matches,
            b.innings,
            b.runs,
            b.balls_faced,
            b.fours,
            b.sixes,
            b.dismissals,
            b.not_outs,
            b.fifties,
            b.hundreds,
            b.batting_average,
            b.strike_rate
        FROM batting_stats b
        LEFT JOIN players p ON b.player_id = p.player_id
        {where_str}
        {order_clause}
        LIMIT %s OFFSET %s
        """,
        tuple(params) + (limit, offset),
    )

    top_chart = execute_query(
        f"""
        SELECT COALESCE(p.full_name, b.display_name) as display_name,
               SUM(b.runs) as total_runs, SUM(b.sixes) as total_sixes, SUM(b.fours) as total_fours
        FROM batting_stats b
        LEFT JOIN players p ON b.player_id = p.player_id
        {where_str}
        GROUP BY b.player_id, COALESCE(p.full_name, b.display_name)
        ORDER BY total_runs DESC
        LIMIT 10
        """,
        tuple(params),
    )

    return {
        "total": total,
        "page": page,
        "limit": limit,
        "pages": max(1, (total + limit - 1) // limit),
        "data": [sanitize_record(r) for r in rows],
        "top_chart": top_chart,
    }


@app.get("/api/bowling")
def get_bowling_analytics(
    season: Optional[str] = None,
    search: Optional[str] = None,
    sort_by: str = "wickets",
    order: str = "desc",
    page: int = Query(1, ge=1),
    limit: int = Query(25, ge=1, le=100),
):
    offset = (page - 1) * limit
    where_parts = []
    params: List[Any] = []

    if season and season != "All":
        where_parts.append("b.season = %s")
        params.append(season)

    if search and search.strip():
        s_clause, s_params = build_player_search_clauses(search, "p.")
        where_parts.append(s_clause)
        params.extend(s_params)

    where_str = " WHERE " + " AND ".join(where_parts) if where_parts else ""

    valid_sorts = {
        "wickets": "b.wickets",
        "economy": "b.economy",
        "bowling_average": "b.bowling_average",
        "bowling_strike_rate": "b.bowling_strike_rate",
        "overs": "b.legal_balls",
        "runs_conceded": "b.runs_conceded",
        "legal_balls": "b.legal_balls",
        "matches": "b.matches",
        "innings": "b.innings",
    }
    sort_expr = valid_sorts.get(sort_by, "b.wickets")
    sort_ord = "ASC" if order.lower() == "asc" else "DESC"

    order_clause = (
        f"ORDER BY CASE WHEN {sort_expr} IS NULL THEN 1 ELSE 0 END ASC, {sort_expr} {sort_ord}, b.wickets DESC"
    )

    cnt = execute_query(
        f"SELECT COUNT(*) as total FROM bowling_stats b LEFT JOIN players p ON b.player_id = p.player_id {where_str}",
        tuple(params),
        fetchall=False,
    )
    total = int(cnt["total"]) if cnt else 0

    rows = execute_query(
        f"""
        SELECT
            b.player_id,
            b.display_name,
            COALESCE(p.full_name, b.display_name) as full_name,
            b.season,
            b.matches,
            b.innings,
            b.legal_balls,
            b.overs,
            b.runs_conceded,
            b.wickets,
            b.economy,
            b.bowling_average,
            b.bowling_strike_rate
        FROM bowling_stats b
        LEFT JOIN players p ON b.player_id = p.player_id
        {where_str}
        {order_clause}
        LIMIT %s OFFSET %s
        """,
        tuple(params) + (limit, offset),
    )

    top_chart = execute_query(
        f"""
        SELECT COALESCE(p.full_name, b.display_name) as display_name,
               SUM(b.wickets) as total_wickets, SUM(b.runs_conceded) as total_runs
        FROM bowling_stats b
        LEFT JOIN players p ON b.player_id = p.player_id
        {where_str}
        GROUP BY b.player_id, COALESCE(p.full_name, b.display_name)
        ORDER BY total_wickets DESC
        LIMIT 10
        """,
        tuple(params),
    )

    data = []
    for r in rows:
        rec = sanitize_record(r)
        rec["overs_display"] = format_overs(rec.get("legal_balls"))
        data.append(rec)

    return {
        "total": total,
        "page": page,
        "limit": limit,
        "pages": max(1, (total + limit - 1) // limit),
        "data": data,
        "top_chart": top_chart,
    }


# -------------------------------------------------------------
# 8. HEAD-TO-HEAD & MATCH INSIGHTS
# -------------------------------------------------------------
@app.get("/api/head-to-head")
def get_head_to_head(team1: str, team2: str):
    if not team1 or not team2 or team1 == team2:
        raise HTTPException(status_code=400, detail="Please select two different teams")

    h2h_matches = execute_query(
        """
        SELECT match_id, date, season, team1, team2, venue, city, toss_winner, toss_decision,
               winner, result, result_margin, method, player_of_match
        FROM matches
        WHERE (team1 = %s AND team2 = %s) OR (team1 = %s AND team2 = %s)
        ORDER BY date DESC, match_id DESC
        """,
        (team1, team2, team2, team1),
    )

    t1_wins = sum(1 for m in h2h_matches if m["winner"] == team1)
    t2_wins = sum(1 for m in h2h_matches if m["winner"] == team2)
    ties = sum(1 for m in h2h_matches if (m.get("result") or "").lower() == "tie")
    no_results = sum(1 for m in h2h_matches if (m.get("result") or "").lower() == "no result")

    seasons_map: Dict[str, Dict[str, Any]] = {}
    for m in h2h_matches:
        s = m["season"]
        entry = seasons_map.setdefault(s, {"season": s, "total": 0, "team1_wins": 0, "team2_wins": 0, "no_result": 0, "ties": 0})
        entry["total"] += 1
        if m["winner"] == team1:
            entry["team1_wins"] += 1
        elif m["winner"] == team2:
            entry["team2_wins"] += 1
        elif (m.get("result") or "").lower() == "tie":
            entry["ties"] += 1
            entry["no_result"] += 1
        else:
            entry["no_result"] += 1

    season_breakdown = sorted(seasons_map.values(), key=lambda x: x["season"])

    match_ids = [m["match_id"] for m in h2h_matches]
    highest_score = None
    best_bowling = None

    if match_ids:
        placeholders = ", ".join(["%s"] * len(match_ids))
        dels = execute_query(
            f"""
            SELECT match_id, batter, batting_team, bowler, batter_runs, total_runs, extras_json, wickets_json
            FROM deliveries
            WHERE innings_no <= 2 AND match_id IN ({placeholders})
            """,
            tuple(match_ids),
        )
        bat_scores: Dict[Any, Dict[str, Any]] = {}
        bowl_figs: Dict[Any, Dict[str, Any]] = {}
        for d in dels:
            extras = parse_extras(d.get("extras_json"))
            wickets = parse_wickets(d.get("wickets_json"))
            bk = (d["match_id"], d["batter"], d["batting_team"])
            bs = bat_scores.setdefault(bk, {"batter": d["batter"], "batting_team": d["batting_team"], "runs": 0, "balls": 0})
            bs["runs"] += int(d.get("batter_runs") or 0)
            if is_ball_faced(extras):
                bs["balls"] += 1

            bwk = (d["match_id"], d["bowler"])
            bw = bowl_figs.setdefault(bwk, {"bowler": d["bowler"], "runs": 0, "wickets": 0, "legal_balls": 0})
            bw["runs"] += runs_conceded_by_bowler(int(d.get("total_runs") or 0), extras)
            if is_legal_delivery(extras):
                bw["legal_balls"] += 1
            bw["wickets"] += count_bowler_wickets(wickets)

        if bat_scores:
            highest_score = max(bat_scores.values(), key=lambda x: (x["runs"], -x["balls"]))
        if bowl_figs:
            top_bw = max(bowl_figs.values(), key=lambda x: (x["wickets"], -x["runs"]))
            best_bowling = {**top_bw, "overs": format_overs(top_bw["legal_balls"])}

    formatted_matches = []
    for m in h2h_matches:
        rec = sanitize_record(m)
        cat, label = classify_match_result(rec)
        rec["result_category"] = cat
        rec["result_label"] = label
        formatted_matches.append(rec)

    return {
        "team1": team1,
        "team2": team2,
        "summary": {
            "total_matches": len(h2h_matches),
            "team1_wins": t1_wins,
            "team2_wins": t2_wins,
            "ties": ties,
            "no_results": ties + no_results,
            "pure_no_results": no_results,
        },
        "season_breakdown": season_breakdown,
        "highest_individual_score": highest_score,
        "best_bowling_figures": best_bowling,
        "matches": formatted_matches,
    }


# -------------------------------------------------------------
# 9. ENHANCED DYNAMIC DATA QUALITY & AUDIT REPORT
# -------------------------------------------------------------
@app.get("/api/quality-report")
def get_quality_report():
    checks = []
    schema_check = validate_schema()

    checks.append({
        "id": "schema_integrity",
        "title": "Database Schema Alignment",
        "description": "Verifies all required tables and player identity columns exist in the active database.",
        "status": "passed" if schema_check["valid"] else "failed",
        "details": (
            f"All required tables and player columns present in {schema_check['mode']}."
            if schema_check["valid"]
            else f"Missing tables: {schema_check['missing_tables']}, missing player columns: {schema_check['missing_player_columns']}."
        ),
    })

    # 1. Match IDs Unique
    m_uniq = execute_query("SELECT COUNT(*) as total, COUNT(DISTINCT match_id) as unique_ids FROM matches", fetchall=False)
    m_total = int(m_uniq["total"] or 0)
    m_uids = int(m_uniq["unique_ids"] or 0)
    checks.append({
        "id": "unique_match_ids",
        "title": "Match ID Uniqueness",
        "description": "Ensures no duplicate match IDs exist in the matches table.",
        "status": "passed" if m_total == m_uids and m_total > 0 else "failed",
        "details": f"{m_uids:,} unique match IDs out of {m_total:,} total records.",
    })

    # 2. Duplicate Deliveries
    dup_del = execute_query(
        """
        SELECT COUNT(*) as c FROM (
            SELECT match_id, innings_no, over_number, delivery_position
            FROM deliveries
            GROUP BY match_id, innings_no, over_number, delivery_position
            HAVING COUNT(*) > 1
        ) t
        """,
        fetchall=False,
    )["c"]
    d_total = int(execute_query("SELECT COUNT(*) as c FROM deliveries", fetchall=False)["c"])
    checks.append({
        "id": "duplicate_deliveries",
        "title": "Delivery Record Uniqueness",
        "description": "Checks for duplicate (match_id, innings_no, over_number, delivery_position) entries.",
        "status": "passed" if int(dup_del) == 0 else "failed",
        "details": f"{int(dup_del):,} duplicate delivery keys across {d_total:,} deliveries.",
    })

    # 3. Deliveries Reference Valid Matches
    orphan_del = int(execute_query("""
        SELECT COUNT(*) as c
        FROM deliveries d
        LEFT JOIN matches m ON d.match_id = m.match_id
        WHERE m.match_id IS NULL
    """, fetchall=False)["c"])
    checks.append({
        "id": "deliveries_match_fk",
        "title": "Deliveries Match Foreign Key",
        "description": f"Verifies all {d_total:,} deliveries reference a valid match record.",
        "status": "passed" if orphan_del == 0 else "failed",
        "details": f"{orphan_del:,} orphan deliveries found." if orphan_del else f"All {d_total:,} deliveries reference valid matches.",
    })

    # 4. Required Fields Check
    miss_m = int(execute_query("SELECT COUNT(*) as c FROM matches WHERE match_id IS NULL OR date IS NULL OR team1 IS NULL OR team2 IS NULL", fetchall=False)["c"])
    miss_d = int(execute_query("SELECT COUNT(*) as c FROM deliveries WHERE match_id IS NULL OR batter IS NULL OR bowler IS NULL OR total_runs IS NULL", fetchall=False)["c"])
    checks.append({
        "id": "required_fields",
        "title": "Required Field Integrity",
        "description": "Checks that essential match and delivery columns are non-null.",
        "status": "passed" if (miss_m == 0 and miss_d == 0) else "failed",
        "details": f"Missing match fields: {miss_m:,}, missing delivery fields: {miss_d:,}.",
    })

    # 5. Delivery Total Runs Checksum
    run_mismatch = int(execute_query("SELECT COUNT(*) as c FROM deliveries WHERE batter_runs + extra_runs <> total_runs", fetchall=False)["c"])
    checks.append({
        "id": "delivery_runs_checksum",
        "title": "Delivery Runs Checksum",
        "description": "Validates batter_runs + extra_runs == total_runs for every delivery.",
        "status": "passed" if run_mismatch == 0 else "failed",
        "details": f"{run_mismatch:,} run total mismatches across {d_total:,} deliveries.",
    })

    # 6. Invalid Match Results
    invalid_res = int(execute_query(
        """
        SELECT COUNT(*) as c FROM matches
        WHERE (result IS NULL AND (winner IS NULL OR winner = ''))
           OR (result NOT IN ('tie', 'no result') AND result IS NOT NULL)
        """,
        fetchall=False,
    )["c"])
    checks.append({
        "id": "match_results_validity",
        "title": "Match Result Validity",
        "description": "Ensures every match has either a decisive winner, tie, or no-result outcome.",
        "status": "passed" if invalid_res == 0 else "warning",
        "details": f"{invalid_res:,} ambiguous or invalid match result rows found.",
    })

    # 7. Batting & Bowling Foreign Keys & Calculation Consistency
    invalid_b = int(execute_query("SELECT COUNT(*) as c FROM batting_stats b LEFT JOIN players p ON b.player_id = p.player_id WHERE p.player_id IS NULL", fetchall=False)["c"])
    invalid_bw = int(execute_query("SELECT COUNT(*) as c FROM bowling_stats b LEFT JOIN players p ON b.player_id = p.player_id WHERE p.player_id IS NULL", fetchall=False)["c"])
    checks.append({
        "id": "player_stats_fk",
        "title": "Player Statistics Foreign Keys",
        "description": "Ensures all batting and bowling rows reference a valid master player_id.",
        "status": "passed" if (invalid_b == 0 and invalid_bw == 0) else "failed",
        "details": f"Invalid batter references: {invalid_b:,}, invalid bowler references: {invalid_bw:,}.",
    })

    bad_bat_calc = int(execute_query(
        """
        SELECT COUNT(*) as c FROM batting_stats
        WHERE (balls_faced > 0 AND strike_rate IS NOT NULL AND ABS(strike_rate - (runs * 100.0 / balls_faced)) > 0.05)
           OR (dismissals > 0 AND batting_average IS NOT NULL AND ABS(batting_average - (runs * 1.0 / dismissals)) > 0.05)
        """,
        fetchall=False,
    )["c"])
    checks.append({
        "id": "batting_calc_consistency",
        "title": "Batting Calculation Consistency",
        "description": "Cross-checks stored batting averages and strike rates against runs, balls, and dismissals.",
        "status": "passed" if bad_bat_calc == 0 else "failed",
        "details": f"{bad_bat_calc:,} batting stat calculation discrepancies found.",
    })

    bad_bowl_calc = int(execute_query(
        """
        SELECT COUNT(*) as c FROM bowling_stats
        WHERE (legal_balls > 0 AND economy IS NOT NULL AND ABS(economy - (runs_conceded * 6.0 / legal_balls)) > 0.05)
           OR (wickets > 0 AND bowling_average IS NOT NULL AND ABS(bowling_average - (runs_conceded * 1.0 / wickets)) > 0.05)
        """,
        fetchall=False,
    )["c"])
    checks.append({
        "id": "bowling_calc_consistency",
        "title": "Bowling Calculation Consistency",
        "description": "Cross-checks stored bowling economy (using legal_balls / 6) and bowling average.",
        "status": "passed" if bad_bowl_calc == 0 else "failed",
        "details": f"{bad_bowl_calc:,} bowling stat calculation discrepancies found.",
    })

    # 8. Team Season Consistency
    ts_res = execute_query("SELECT SUM(matches) as sm, SUM(wins) as sw FROM team_season_stats", fetchall=False)
    sum_t_matches = int(ts_res["sm"] or 0)
    sum_t_wins = int(ts_res["sw"] or 0)
    recorded_wins = int(execute_query("SELECT COUNT(*) as c FROM matches WHERE winner IS NOT NULL AND winner != ''", fetchall=False)["c"])
    is_ts_valid = (sum_t_wins == recorded_wins) and (sum_t_matches == 2 * m_total)
    checks.append({
        "id": "team_season_consistency",
        "title": "Team Season Totals vs Matches",
        "description": f"Compares team_season_stats sums against {m_total:,} match rows and {recorded_wins:,} decisive wins.",
        "status": "passed" if is_ts_valid else "warning",
        "details": f"Team wins sum: {sum_t_wins:,} vs recorded winners: {recorded_wins:,}. Team match sum: {sum_t_matches:,} vs 2×matches ({2 * m_total:,}).",
    })

    # 9. Player Match Aliases FK
    a_total = int(execute_query("SELECT COUNT(*) as c FROM player_match_aliases", fetchall=False)["c"])
    orphan_aliases = int(execute_query("SELECT COUNT(*) as c FROM player_match_aliases a LEFT JOIN players p ON a.player_id = p.player_id WHERE p.player_id IS NULL", fetchall=False)["c"])
    checks.append({
        "id": "player_aliases_fk",
        "title": "Player Match Aliases Foreign Keys",
        "description": f"Verifies all {a_total:,} player-match aliases map to existing master player IDs.",
        "status": "passed" if orphan_aliases == 0 else "failed",
        "details": f"{orphan_aliases:,} orphan aliases out of {a_total:,} records.",
    })

    # 10. Ambiguous Display Names & Unverified Identities (honest warning!)
    dup_names = execute_query("SELECT display_name, COUNT(*) as c FROM players GROUP BY display_name HAVING COUNT(*) > 1")
    display_only = int(execute_query("SELECT COUNT(*) as c FROM players WHERE identity_status != 'verified_full_name'", fetchall=False)["c"])
    checks.append({
        "id": "ambiguous_player_names",
        "title": "Ambiguous Player Identities",
        "description": "Flags distinct player IDs that share an identical display_name (intentionally kept separate).",
        "status": "warning" if dup_names else "passed",
        "details": (
            f"{len(dup_names)} shared display name(s): " + ", ".join(f"{r['display_name']} ({r['c']} IDs)" for r in dup_names)
            if dup_names else "No duplicate display names detected."
        ),
    })

    checks.append({
        "id": "identity_coverage",
        "title": "Full-Name Verification Status",
        "description": "Reports players verified with expanded full names vs display-name-only records.",
        "status": "warning" if display_only > 0 else "passed",
        "details": f"{display_only:,} player(s) remain display_name_only (kept unfabricated); remaining identities verified.",
    })

    quality_csv_path = ROOT / "data" / "cleaned" / "quality_issues.csv"
    known_issues = []
    if quality_csv_path.exists():
        with open(quality_csv_path, "r", encoding="utf-8-sig") as f:
            known_issues = list(csv.DictReader(f))

    passed = sum(1 for c in checks if c["status"] == "passed")
    failed = sum(1 for c in checks if c["status"] == "failed")
    warnings = sum(1 for c in checks if c["status"] == "warning")

    return {
        "status": "failed" if failed > 0 else ("validated_with_warnings" if warnings > 0 else "validated"),
        "dataset_version": "2026.1-cleaned",
        "data_source": "Cricsheet IPL historical ball-by-ball dataset (2008–2026) + verified identity register",
        "audit_timestamp": datetime.now(timezone.utc).isoformat(),
        "total_checks": len(checks),
        "passed_checks": passed,
        "failed_checks": failed,
        "warning_checks": warnings,
        "checks": checks,
        "known_data_quality_issues": known_issues,
    }


# -------------------------------------------------------------
# 10. AUCTION INTELLIGENCE & WAR ROOM
# -------------------------------------------------------------
@app.get("/api/auction/franchises")
def get_auction_franchises():
    return list_all_franchises()


@app.get("/api/auction/teams/{team_name}")
def get_auction_team(team_name: str):
    return get_franchise_auction_profile(team_name)


class TradeSimulationRequest(BaseModel):
    team: str = Field(..., min_length=1)
    give_player: str = Field(..., min_length=1)
    get_player: str = Field(..., min_length=1)
    cash_cr: float = Field(0.0, ge=-50.0, le=50.0)
    current_purse_cr: Optional[float] = Field(None, ge=0.0, le=120.0)
    existing_players: Optional[List[str]] = None


class BidEvaluationRequest(BaseModel):
    team: str = Field(..., min_length=1)
    player: str = Field(..., min_length=1)
    bid_cr: float = Field(..., gt=0.0, le=120.0)
    role: str = Field("All-Rounder")
    is_overseas: bool = Field(False)
    current_purse_cr: Optional[float] = Field(None, ge=0.0, le=120.0)
    current_squad_size: Optional[int] = Field(None, ge=0, le=MAX_SQUAD_SIZE)
    current_overseas_count: Optional[int] = Field(None, ge=0, le=MAX_OVERSEAS_SQUAD)
    existing_player_ids: Optional[List[str]] = None


@app.post("/api/auction/simulate-trade")
def api_simulate_trade(req: TradeSimulationRequest):
    return simulate_franchise_trade(
        req.team,
        req.give_player,
        req.get_player,
        req.cash_cr,
        current_purse_override=req.current_purse_cr,
        existing_players=req.existing_players,
    )


@app.post("/api/auction/evaluate-bid")
def api_evaluate_bid(req: BidEvaluationRequest):
    return evaluate_custom_auction_bid(
        req.team,
        req.player,
        req.bid_cr,
        req.role,
        req.is_overseas,
        current_purse_override=req.current_purse_cr,
        current_squad_size_override=req.current_squad_size,
        current_overseas_count_override=req.current_overseas_count,
        existing_player_ids=req.existing_player_ids,
    )


# -------------------------------------------------------------
# 11. FRONTEND STATIC FILES & SPA FALLBACK (PATH-SAFE)
# -------------------------------------------------------------
DIST_DIR = (ROOT / "frontend" / "dist").resolve()
LOGOS_DIR = (ROOT / "frontend" / "public" / "logos").resolve()

if LOGOS_DIR.exists():
    app.mount("/logos", StaticFiles(directory=str(LOGOS_DIR)), name="logos")

if DIST_DIR.exists():
    if (DIST_DIR / "assets").exists():
        app.mount("/assets", StaticFiles(directory=str(DIST_DIR / "assets")), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API route not found")
        if full_path:
            candidate = (DIST_DIR / full_path).resolve()
            if candidate.is_relative_to(DIST_DIR) and candidate.exists() and candidate.is_file():
                return FileResponse(candidate)
        return FileResponse(DIST_DIR / "index.html")
