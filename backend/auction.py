"""
Empirical Auction & Squad Intelligence Engine.

Data provenance:
- Player career & phase stats are computed directly from SQLite/PostgreSQL
  ball-by-ball deliveries and match records (excluding Super Overs innings_no > 2).
- Auction squad prices below are reference 2025-season retention/auction snapshot
  figures for simulator modeling only — clearly labeled as a season snapshot, NOT
  live official rosters.
- Fair-value figures, VFM %, and trade verdicts are model-generated estimates.
"""
from typing import Any, Dict, List, Optional
from fastapi import HTTPException

from backend.db import execute_query
from backend.cricket_stats import (
    batting_average,
    batting_consistency_score,
    batting_strike_rate,
    boundary_percentage,
    bowling_average,
    bowling_economy,
    bowling_strike_rate,
    classify_phase,
    count_bowler_wickets,
    dot_ball_percentage,
    is_ball_faced,
    is_legal_delivery,
    is_super_over,
    parse_extras,
    parse_wickets,
    runs_conceded_by_bowler,
)

REFERENCE_ROSTER_SEASON = "2025 Reference Snapshot (Simulator Only)"
MAX_SQUAD_SIZE = 25
MAX_OVERSEAS_SQUAD = 8
MAX_OVERSEAS_XI = 4

_PLAYER_IDENTITY_CACHE: Dict[str, Dict[str, Any]] = {}


def _ensure_identity_cache() -> None:
    if _PLAYER_IDENTITY_CACHE:
        return
    rows = execute_query(
        "SELECT player_id, display_name, full_name, identity_status, identity_source, matches_seen FROM players"
    )
    for r in rows:
        pid = r["player_id"]
        _PLAYER_IDENTITY_CACHE[pid] = r


def clear_identity_cache() -> None:
    _PLAYER_IDENTITY_CACHE.clear()


def resolve_player_record(identifier: str, player_id: Optional[str] = None) -> Optional[Dict[str, Any]]:
    """
    Resolve a player strictly by player_id when supplied, or unambiguously by
    display_name / full_name. Never merges duplicate display names like Harmeet Singh;
    picks the match with highest matches_seen only when name-only lookup is explicitly used
    by auction metadata, and flags ambiguity.
    """
    _ensure_identity_cache()
    if player_id and player_id in _PLAYER_IDENTITY_CACHE:
        return {**_PLAYER_IDENTITY_CACHE[player_id], "ambiguous": False}

    target = (identifier or "").strip().lower()
    if not target:
        return None

    exact_pid = _PLAYER_IDENTITY_CACHE.get(identifier.strip())
    if exact_pid:
        return {**exact_pid, "ambiguous": False}

    matches = [
        r for r in _PLAYER_IDENTITY_CACHE.values()
        if (r.get("display_name") or "").lower() == target
        or (r.get("full_name") or "").lower() == target
    ]
    if not matches:
        return None
    if len(matches) == 1:
        return {**matches[0], "ambiguous": False}

    # Ambiguous name — do NOT merge; return highest-participation match flagged as ambiguous
    matches_sorted = sorted(matches, key=lambda r: r.get("matches_seen") or 0, reverse=True)
    return {**matches_sorted[0], "ambiguous": True}


def get_player_full_name(name: str, player_id: Optional[str] = None) -> str:
    rec = resolve_player_record(name, player_id=player_id)
    if rec:
        return rec.get("full_name") or rec.get("display_name") or name
    return name


# Reference 2025 IPL Auction / Retention Snapshot (for simulator modeling)
FRANCHISE_METADATA: Dict[str, Dict[str, Any]] = {
    "Chennai Super Kings": {
        "id": "CSK",
        "short_name": "CSK",
        "primary_color": "#F9CD05",
        "secondary_color": "#1B3B6F",
        "total_budget_cr": 120.0,
        "captain": "Ruturaj Gaikwad",
        "home_venue": "MA Chidambaram Stadium, Chepauk, Chennai",
        "roster_season": REFERENCE_ROSTER_SEASON,
        "roster_players": [
            {"player": "RD Gaikwad", "role": "Batter", "overseas": 0, "price_cr": 18.0},
            {"player": "RA Jadeja", "role": "All-Rounder", "overseas": 0, "price_cr": 18.0},
            {"player": "M Pathirana", "role": "Fast Bowler", "overseas": 1, "price_cr": 13.0},
            {"player": "S Dube", "role": "All-Rounder", "overseas": 0, "price_cr": 12.0},
            {"player": "MS Dhoni", "role": "Wicketkeeper", "overseas": 0, "price_cr": 4.0},
            {"player": "R Ashwin", "role": "Spin Bowler", "overseas": 0, "price_cr": 9.75},
            {"player": "Noor Ahmad", "role": "Spin Bowler", "overseas": 1, "price_cr": 10.0},
            {"player": "KK Ahmed", "role": "Fast Bowler", "overseas": 0, "price_cr": 4.8},
            {"player": "R Ravindra", "role": "All-Rounder", "overseas": 1, "price_cr": 4.0},
            {"player": "SM Curran", "role": "All-Rounder", "overseas": 1, "price_cr": 2.4},
            {"player": "AM Rahane", "role": "Batter", "overseas": 0, "price_cr": 1.5},
            {"player": "SN Thakur", "role": "Fast Bowler", "overseas": 0, "price_cr": 4.0},
        ],
        "team_deficits": [
            "Lacks an ultra-aggressive powerplay opener to maximize fielding restrictions",
            "Death overs pace attack depends heavily on Pathirana; benefits from domestic seamer backup",
        ],
        "recommended_trades": [
            {"target": "TM Head", "team": "Sunrisers Hyderabad", "role": "Batter", "price_cr": 14.0, "impact_gain": "Higher Powerplay Strike Rate", "trade_feasibility": "Medium", "swap_offer": "AM Rahane + Cash"},
            {"target": "Arshdeep Singh", "team": "Punjab Kings", "role": "Fast Bowler", "price_cr": 18.0, "impact_gain": "Stronger Death Overs Pace", "trade_feasibility": "Low", "swap_offer": "KK Ahmed + Cash"},
            {"target": "PD Salt", "team": "Royal Challengers Bengaluru", "role": "Wicketkeeper", "price_cr": 11.5, "impact_gain": "Powerplay Boundary Boost", "trade_feasibility": "High", "swap_offer": "R Ravindra + Cash"},
        ],
    },
    "Mumbai Indians": {
        "id": "MI",
        "short_name": "MI",
        "primary_color": "#004BA0",
        "secondary_color": "#D1AB3E",
        "total_budget_cr": 120.0,
        "captain": "Hardik Pandya",
        "home_venue": "Wankhede Stadium, Mumbai",
        "roster_season": REFERENCE_ROSTER_SEASON,
        "roster_players": [
            {"player": "JJ Bumrah", "role": "Fast Bowler", "overseas": 0, "price_cr": 18.0},
            {"player": "SA Yadav", "role": "Batter", "overseas": 0, "price_cr": 16.35},
            {"player": "HH Pandya", "role": "All-Rounder", "overseas": 0, "price_cr": 16.35},
            {"player": "RG Sharma", "role": "Batter", "overseas": 0, "price_cr": 16.3},
            {"player": "Tilak Varma", "role": "Batter", "overseas": 0, "price_cr": 8.0},
            {"player": "TA Boult", "role": "Fast Bowler", "overseas": 1, "price_cr": 12.5},
            {"player": "DL Chahar", "role": "Fast Bowler", "overseas": 0, "price_cr": 9.25},
            {"player": "WG Jacks", "role": "Batter", "overseas": 1, "price_cr": 5.25},
            {"player": "MJ Santner", "role": "All-Rounder", "overseas": 1, "price_cr": 2.0},
            {"player": "Naman Dhir", "role": "All-Rounder", "overseas": 0, "price_cr": 5.25},
            {"player": "AM Ghazanfar", "role": "Spin Bowler", "overseas": 1, "price_cr": 4.8},
            {"player": "RD Rickelton", "role": "Wicketkeeper", "overseas": 1, "price_cr": 1.0},
        ],
        "team_deficits": [
            "Middle overs spin penetration benefits from an established wicket-taker",
            "Lower-middle order finishing needs consistent boundary hitting",
        ],
        "recommended_trades": [
            {"target": "CV Varun", "team": "Kolkata Knight Riders", "role": "Spin Bowler", "price_cr": 12.0, "impact_gain": "Middle Overs Wicket Threat", "trade_feasibility": "Medium", "swap_offer": "DL Chahar + Cash"},
            {"target": "H Klaasen", "team": "Sunrisers Hyderabad", "role": "Wicketkeeper", "price_cr": 23.0, "impact_gain": "Middle-Overs Power Hitting", "trade_feasibility": "Low", "swap_offer": "WG Jacks + Cash"},
            {"target": "JM Sharma", "team": "Royal Challengers Bengaluru", "role": "Wicketkeeper", "price_cr": 11.0, "impact_gain": "Death Overs Finishing", "trade_feasibility": "High", "swap_offer": "Naman Dhir + Cash"},
        ],
    },
    "Royal Challengers Bengaluru": {
        "id": "RCB",
        "short_name": "RCB",
        "primary_color": "#EC1C24",
        "secondary_color": "#000000",
        "total_budget_cr": 120.0,
        "captain": "Rajat Patidar",
        "home_venue": "M Chinnaswamy Stadium, Bengaluru",
        "roster_season": REFERENCE_ROSTER_SEASON,
        "roster_players": [
            {"player": "V Kohli", "role": "Batter", "overseas": 0, "price_cr": 21.0},
            {"player": "JR Hazlewood", "role": "Fast Bowler", "overseas": 1, "price_cr": 12.5},
            {"player": "PD Salt", "role": "Wicketkeeper", "overseas": 1, "price_cr": 11.5},
            {"player": "RM Patidar", "role": "Batter", "overseas": 0, "price_cr": 11.0},
            {"player": "JM Sharma", "role": "Wicketkeeper", "overseas": 0, "price_cr": 11.0},
            {"player": "B Kumar", "role": "Fast Bowler", "overseas": 0, "price_cr": 10.75},
            {"player": "LS Livingstone", "role": "All-Rounder", "overseas": 1, "price_cr": 8.75},
            {"player": "KH Pandya", "role": "All-Rounder", "overseas": 0, "price_cr": 5.75},
            {"player": "Yash Dayal", "role": "Fast Bowler", "overseas": 0, "price_cr": 5.0},
            {"player": "TH David", "role": "Batter", "overseas": 1, "price_cr": 3.0},
            {"player": "Rasikh Salam", "role": "Fast Bowler", "overseas": 0, "price_cr": 6.0},
            {"player": "Suyash Sharma", "role": "Spin Bowler", "overseas": 0, "price_cr": 2.6},
        ],
        "team_deficits": [
            "Chinnaswamy Stadium demands low-economy death overs bowling",
            "Spin attack lacks an experienced international wrist-spinner",
        ],
        "recommended_trades": [
            {"target": "JJ Bumrah", "team": "Mumbai Indians", "role": "Fast Bowler", "price_cr": 18.0, "impact_gain": "Elite Death Overs Control", "trade_feasibility": "Low", "swap_offer": "B Kumar + Cash"},
            {"target": "Rashid Khan", "team": "Gujarat Titans", "role": "Spin Bowler", "price_cr": 18.0, "impact_gain": "Middle Overs Wicket Threat", "trade_feasibility": "Medium", "swap_offer": "LS Livingstone + Cash"},
            {"target": "M Pathirana", "team": "Chennai Super Kings", "role": "Fast Bowler", "price_cr": 13.0, "impact_gain": "Slinging Death Overs Option", "trade_feasibility": "Medium", "swap_offer": "JR Hazlewood Swap"},
        ],
    },
    "Kolkata Knight Riders": {
        "id": "KKR",
        "short_name": "KKR",
        "primary_color": "#3A225D",
        "secondary_color": "#D4AF37",
        "total_budget_cr": 120.0,
        "captain": "Ajinkya Rahane",
        "home_venue": "Eden Gardens, Kolkata",
        "roster_season": REFERENCE_ROSTER_SEASON,
        "roster_players": [
            {"player": "VR Iyer", "role": "All-Rounder", "overseas": 0, "price_cr": 23.75},
            {"player": "Rinku Singh", "role": "Batter", "overseas": 0, "price_cr": 13.0},
            {"player": "CV Varun", "role": "Spin Bowler", "overseas": 0, "price_cr": 12.0},
            {"player": "SP Narine", "role": "All-Rounder", "overseas": 1, "price_cr": 12.0},
            {"player": "AD Russell", "role": "All-Rounder", "overseas": 1, "price_cr": 12.0},
            {"player": "A Nortje", "role": "Fast Bowler", "overseas": 1, "price_cr": 6.5},
            {"player": "Harshit Rana", "role": "Fast Bowler", "overseas": 0, "price_cr": 4.0},
            {"player": "Ramandeep Singh", "role": "All-Rounder", "overseas": 0, "price_cr": 4.0},
            {"player": "Q de Kock", "role": "Wicketkeeper", "overseas": 1, "price_cr": 3.6},
            {"player": "SH Johnson", "role": "Fast Bowler", "overseas": 1, "price_cr": 2.8},
            {"player": "Rahmanullah Gurbaz", "role": "Wicketkeeper", "overseas": 1, "price_cr": 2.0},
            {"player": "VG Arora", "role": "Fast Bowler", "overseas": 0, "price_cr": 1.8},
        ],
        "team_deficits": [
            "Top order benefits from an orthodox anchor against early swing or spin",
            "High salary concentration on all-rounders requires reliable Indian batting depth",
        ],
        "recommended_trades": [
            {"target": "Shubman Gill", "team": "Gujarat Titans", "role": "Batter", "price_cr": 16.5, "impact_gain": "Top-Order Stability", "trade_feasibility": "Low", "swap_offer": "VR Iyer Swap"},
            {"target": "Ravi Bishnoi", "team": "Lucknow Super Giants", "role": "Spin Bowler", "price_cr": 11.0, "impact_gain": "Extra Wrist-Spin Option", "trade_feasibility": "Medium", "swap_offer": "A Nortje + Cash"},
            {"target": "N Rana", "team": "Rajasthan Royals", "role": "Batter", "price_cr": 4.2, "impact_gain": "Middle Overs Experience", "trade_feasibility": "High", "swap_offer": "Ramandeep Singh + Cash"},
        ],
    },
    "Sunrisers Hyderabad": {
        "id": "SRH",
        "short_name": "SRH",
        "primary_color": "#F26522",
        "secondary_color": "#000000",
        "total_budget_cr": 120.0,
        "captain": "Pat Cummins",
        "home_venue": "Rajiv Gandhi International Stadium, Uppal, Hyderabad",
        "roster_season": REFERENCE_ROSTER_SEASON,
        "roster_players": [
            {"player": "H Klaasen", "role": "Wicketkeeper", "overseas": 1, "price_cr": 23.0},
            {"player": "PJ Cummins", "role": "All-Rounder", "overseas": 1, "price_cr": 18.0},
            {"player": "Abhishek Sharma", "role": "Batter", "overseas": 0, "price_cr": 14.0},
            {"player": "TM Head", "role": "Batter", "overseas": 1, "price_cr": 14.0},
            {"player": "Ishan Kishan", "role": "Wicketkeeper", "overseas": 0, "price_cr": 11.25},
            {"player": "Mohammed Shami", "role": "Fast Bowler", "overseas": 0, "price_cr": 10.0},
            {"player": "HV Patel", "role": "Fast Bowler", "overseas": 0, "price_cr": 8.0},
            {"player": "Nitish Kumar Reddy", "role": "All-Rounder", "overseas": 0, "price_cr": 6.0},
            {"player": "A Manohar", "role": "Batter", "overseas": 0, "price_cr": 3.2},
            {"player": "RD Chahar", "role": "Spin Bowler", "overseas": 0, "price_cr": 3.2},
            {"player": "A Zampa", "role": "Spin Bowler", "overseas": 1, "price_cr": 2.4},
            {"player": "Simarjeet Singh", "role": "Fast Bowler", "overseas": 0, "price_cr": 1.5},
        ],
        "team_deficits": [
            "Ultra-aggressive batting benefits from a calm chase anchor",
            "Death overs pace unit needs lower-economy containment",
        ],
        "recommended_trades": [
            {"target": "JJ Bumrah", "team": "Mumbai Indians", "role": "Fast Bowler", "price_cr": 18.0, "impact_gain": "Death Overs Containment", "trade_feasibility": "Low", "swap_offer": "HV Patel + Cash"},
            {"target": "SV Samson", "team": "Rajasthan Royals", "role": "Batter", "price_cr": 18.0, "impact_gain": "Top-Order Chase Balance", "trade_feasibility": "Medium", "swap_offer": "Ishan Kishan + Cash"},
            {"target": "AR Patel", "team": "Delhi Capitals", "role": "All-Rounder", "price_cr": 16.5, "impact_gain": "Tight Middle-Overs Spin", "trade_feasibility": "Medium", "swap_offer": "Nitish Kumar Reddy + Cash"},
        ],
    },
    "Rajasthan Royals": {
        "id": "RR",
        "short_name": "RR",
        "primary_color": "#EA1A85",
        "secondary_color": "#254AA5",
        "total_budget_cr": 120.0,
        "captain": "Sanju Samson",
        "home_venue": "Sawai Mansingh Stadium, Jaipur",
        "roster_season": REFERENCE_ROSTER_SEASON,
        "roster_players": [
            {"player": "SV Samson", "role": "Wicketkeeper", "overseas": 0, "price_cr": 18.0},
            {"player": "YBK Jaiswal", "role": "Batter", "overseas": 0, "price_cr": 18.0},
            {"player": "R Parag", "role": "All-Rounder", "overseas": 0, "price_cr": 14.0},
            {"player": "DC Jurel", "role": "Wicketkeeper", "overseas": 0, "price_cr": 14.0},
            {"player": "JC Archer", "role": "Fast Bowler", "overseas": 1, "price_cr": 12.5},
            {"player": "SO Hetmyer", "role": "Batter", "overseas": 1, "price_cr": 11.0},
            {"player": "TU Deshpande", "role": "Fast Bowler", "overseas": 0, "price_cr": 6.5},
            {"player": "PWH de Silva", "role": "All-Rounder", "overseas": 1, "price_cr": 5.25},
            {"player": "M Theekshana", "role": "Spin Bowler", "overseas": 1, "price_cr": 4.4},
            {"player": "N Rana", "role": "Batter", "overseas": 0, "price_cr": 4.2},
            {"player": "Sandeep Sharma", "role": "Fast Bowler", "overseas": 0, "price_cr": 4.0},
            {"player": "Fazalhaq Farooqi", "role": "Fast Bowler", "overseas": 1, "price_cr": 2.0},
        ],
        "team_deficits": [
            "Needs a power-hitting all-rounder at 6/7 to finish tight chases",
            "Pace reserves benefit from extra domestic rotation depth",
        ],
        "recommended_trades": [
            {"target": "AD Russell", "team": "Kolkata Knight Riders", "role": "All-Rounder", "price_cr": 12.0, "impact_gain": "Death Overs Power", "trade_feasibility": "Low", "swap_offer": "SO Hetmyer + Cash"},
            {"target": "Rinku Singh", "team": "Kolkata Knight Riders", "role": "Batter", "price_cr": 13.0, "impact_gain": "Reliable Finishing Depth", "trade_feasibility": "Medium", "swap_offer": "N Rana + Cash"},
            {"target": "Mohammed Siraj", "team": "Gujarat Titans", "role": "Fast Bowler", "price_cr": 12.25, "impact_gain": "Powerplay Strike Pace", "trade_feasibility": "Medium", "swap_offer": "TU Deshpande + Cash"},
        ],
    },
    "Delhi Capitals": {
        "id": "DC",
        "short_name": "DC",
        "primary_color": "#004C97",
        "secondary_color": "#EE1C25",
        "total_budget_cr": 120.0,
        "captain": "Axar Patel",
        "home_venue": "Arun Jaitley Stadium, Delhi",
        "roster_season": REFERENCE_ROSTER_SEASON,
        "roster_players": [
            {"player": "AR Patel", "role": "All-Rounder", "overseas": 0, "price_cr": 16.5},
            {"player": "KL Rahul", "role": "Wicketkeeper", "overseas": 0, "price_cr": 14.0},
            {"player": "Kuldeep Yadav", "role": "Spin Bowler", "overseas": 0, "price_cr": 13.25},
            {"player": "MA Starc", "role": "Fast Bowler", "overseas": 1, "price_cr": 11.75},
            {"player": "T Natarajan", "role": "Fast Bowler", "overseas": 0, "price_cr": 10.75},
            {"player": "T Stubbs", "role": "Batter", "overseas": 1, "price_cr": 10.0},
            {"player": "Mukesh Kumar", "role": "Fast Bowler", "overseas": 0, "price_cr": 8.0},
            {"player": "HC Brook", "role": "Batter", "overseas": 1, "price_cr": 6.25},
            {"player": "A Porel", "role": "Wicketkeeper", "overseas": 0, "price_cr": 4.0},
            {"player": "MM Sharma", "role": "Fast Bowler", "overseas": 0, "price_cr": 2.2},
            {"player": "F du Plessis", "role": "Batter", "overseas": 1, "price_cr": 2.0},
            {"player": "PVD Chameera", "role": "Fast Bowler", "overseas": 1, "price_cr": 0.75},
        ],
        "team_deficits": [
            "Compact boundaries at Delhi demand tight boundary-denial bowling",
            "Lower-order domestic finishing needs consistency",
        ],
        "recommended_trades": [
            {"target": "Rinku Singh", "team": "Kolkata Knight Riders", "role": "Batter", "price_cr": 13.0, "impact_gain": "Lower-Order Finishing", "trade_feasibility": "Medium", "swap_offer": "HC Brook + Cash"},
            {"target": "M Pathirana", "team": "Chennai Super Kings", "role": "Fast Bowler", "price_cr": 13.0, "impact_gain": "Death Overs Control", "trade_feasibility": "Medium", "swap_offer": "Mukesh Kumar + Cash"},
            {"target": "N Pooran", "team": "Lucknow Super Giants", "role": "Batter", "price_cr": 21.0, "impact_gain": "Middle-Overs Six Hitting", "trade_feasibility": "Low", "swap_offer": "KL Rahul Swap"},
        ],
    },
    "Punjab Kings": {
        "id": "PBKS",
        "short_name": "PBKS",
        "primary_color": "#ED1B24",
        "secondary_color": "#D7A22A",
        "total_budget_cr": 120.0,
        "captain": "Shreyas Iyer",
        "home_venue": "Mullanpur Cricket Stadium, New Chandigarh",
        "roster_season": REFERENCE_ROSTER_SEASON,
        "roster_players": [
            {"player": "SS Iyer", "role": "Batter", "overseas": 0, "price_cr": 26.75},
            {"player": "Arshdeep Singh", "role": "Fast Bowler", "overseas": 0, "price_cr": 18.0},
            {"player": "YS Chahal", "role": "Spin Bowler", "overseas": 0, "price_cr": 18.0},
            {"player": "MP Stoinis", "role": "All-Rounder", "overseas": 1, "price_cr": 11.0},
            {"player": "M Jansen", "role": "All-Rounder", "overseas": 1, "price_cr": 7.0},
            {"player": "Shashank Singh", "role": "Batter", "overseas": 0, "price_cr": 5.5},
            {"player": "GJ Maxwell", "role": "All-Rounder", "overseas": 1, "price_cr": 4.2},
            {"player": "Prabhsimran Singh", "role": "Wicketkeeper", "overseas": 0, "price_cr": 4.0},
            {"player": "JP Inglis", "role": "Wicketkeeper", "overseas": 1, "price_cr": 2.6},
            {"player": "LH Ferguson", "role": "Fast Bowler", "overseas": 1, "price_cr": 2.0},
            {"player": "Harpreet Brar", "role": "Spin Bowler", "overseas": 0, "price_cr": 1.5},
            {"player": "AM Hardie", "role": "All-Rounder", "overseas": 1, "price_cr": 1.25},
        ],
        "team_deficits": [
            "Benefits from an experienced top-order anchor alongside Iyer",
            "Middle-order batting stability important alongside aggressive overseas options",
        ],
        "recommended_trades": [
            {"target": "RD Gaikwad", "team": "Chennai Super Kings", "role": "Batter", "price_cr": 18.0, "impact_gain": "Top-Order Solidity", "trade_feasibility": "Low", "swap_offer": "MP Stoinis + Cash"},
            {"target": "Tilak Varma", "team": "Mumbai Indians", "role": "Batter", "price_cr": 8.0, "impact_gain": "Middle-Overs Control", "trade_feasibility": "Medium", "swap_offer": "GJ Maxwell + Cash"},
            {"target": "DL Chahar", "team": "Mumbai Indians", "role": "Fast Bowler", "price_cr": 9.25, "impact_gain": "Powerplay Swing Option", "trade_feasibility": "High", "swap_offer": "LH Ferguson + Cash"},
        ],
    },
    "Gujarat Titans": {
        "id": "GT",
        "short_name": "GT",
        "primary_color": "#1B2133",
        "secondary_color": "#DBBE6E",
        "total_budget_cr": 120.0,
        "captain": "Shubman Gill",
        "home_venue": "Narendra Modi Stadium, Ahmedabad",
        "roster_season": REFERENCE_ROSTER_SEASON,
        "roster_players": [
            {"player": "Rashid Khan", "role": "All-Rounder", "overseas": 1, "price_cr": 18.0},
            {"player": "Shubman Gill", "role": "Batter", "overseas": 0, "price_cr": 16.5},
            {"player": "JC Buttler", "role": "Wicketkeeper", "overseas": 1, "price_cr": 15.75},
            {"player": "Mohammed Siraj", "role": "Fast Bowler", "overseas": 0, "price_cr": 12.25},
            {"player": "K Rabada", "role": "Fast Bowler", "overseas": 1, "price_cr": 10.75},
            {"player": "M Prasidh Krishna", "role": "Fast Bowler", "overseas": 0, "price_cr": 9.5},
            {"player": "B Sai Sudharsan", "role": "Batter", "overseas": 0, "price_cr": 8.5},
            {"player": "R Tewatia", "role": "All-Rounder", "overseas": 0, "price_cr": 4.0},
            {"player": "M Shahrukh Khan", "role": "Batter", "overseas": 0, "price_cr": 4.0},
            {"player": "Washington Sundar", "role": "All-Rounder", "overseas": 0, "price_cr": 3.2},
            {"player": "SE Rutherford", "role": "Batter", "overseas": 1, "price_cr": 2.6},
            {"player": "G Coetzee", "role": "Fast Bowler", "overseas": 1, "price_cr": 2.4},
        ],
        "team_deficits": [
            "Pace attack benefits from a dedicated death-overs yorker specialist",
            "Spin wicket-taking relies heavily on Rashid Khan",
        ],
        "recommended_trades": [
            {"target": "JJ Bumrah", "team": "Mumbai Indians", "role": "Fast Bowler", "price_cr": 18.0, "impact_gain": "Death Overs Yorker Control", "trade_feasibility": "Low", "swap_offer": "Mohammed Siraj + Cash"},
            {"target": "CV Varun", "team": "Kolkata Knight Riders", "role": "Spin Bowler", "price_cr": 12.0, "impact_gain": "Second Mystery Spinner", "trade_feasibility": "Medium", "swap_offer": "M Prasidh Krishna + Cash"},
            {"target": "T Stubbs", "team": "Delhi Capitals", "role": "Batter", "price_cr": 10.0, "impact_gain": "Middle-Overs Strike Rate", "trade_feasibility": "High", "swap_offer": "G Coetzee + Cash"},
        ],
    },
    "Lucknow Super Giants": {
        "id": "LSG",
        "short_name": "LSG",
        "primary_color": "#0055A5",
        "secondary_color": "#ED1B24",
        "total_budget_cr": 120.0,
        "captain": "Rishabh Pant",
        "home_venue": "Bharat Ratna Shri Atal Bihari Vajpayee Ekana Cricket Stadium, Lucknow",
        "roster_season": REFERENCE_ROSTER_SEASON,
        "roster_players": [
            {"player": "RR Pant", "role": "Wicketkeeper", "overseas": 0, "price_cr": 27.0},
            {"player": "N Pooran", "role": "Wicketkeeper", "overseas": 1, "price_cr": 21.0},
            {"player": "Mayank Yadav", "role": "Fast Bowler", "overseas": 0, "price_cr": 11.0},
            {"player": "Ravi Bishnoi", "role": "Spin Bowler", "overseas": 0, "price_cr": 11.0},
            {"player": "Avesh Khan", "role": "Fast Bowler", "overseas": 0, "price_cr": 9.75},
            {"player": "Akash Deep", "role": "Fast Bowler", "overseas": 0, "price_cr": 8.0},
            {"player": "DA Miller", "role": "Batter", "overseas": 1, "price_cr": 7.5},
            {"player": "Abdul Samad", "role": "Batter", "overseas": 0, "price_cr": 4.2},
            {"player": "Mohsin Khan", "role": "Fast Bowler", "overseas": 0, "price_cr": 4.0},
            {"player": "A Badoni", "role": "Batter", "overseas": 0, "price_cr": 4.0},
            {"player": "MR Marsh", "role": "All-Rounder", "overseas": 1, "price_cr": 3.4},
            {"player": "AK Markram", "role": "Batter", "overseas": 1, "price_cr": 2.0},
        ],
        "team_deficits": [
            "Mayank Yadav workload management benefits from seasoned express pace backup",
            "Slower Ekana surface rewards a second economical finger-spinner",
        ],
        "recommended_trades": [
            {"target": "RA Jadeja", "team": "Chennai Super Kings", "role": "All-Rounder", "price_cr": 18.0, "impact_gain": "Slow-Deck Finger Spin Control", "trade_feasibility": "Low", "swap_offer": "Avesh Khan + Cash"},
            {"target": "AR Patel", "team": "Delhi Capitals", "role": "All-Rounder", "price_cr": 16.5, "impact_gain": "Economical Middle Overs", "trade_feasibility": "Medium", "swap_offer": "MR Marsh + Cash"},
            {"target": "Noor Ahmad", "team": "Chennai Super Kings", "role": "Spin Bowler", "price_cr": 10.0, "impact_gain": "Additional Spin Threat", "trade_feasibility": "High", "swap_offer": "DA Miller + Cash"},
        ],
    },
}


def _resolve_franchise_name(team_name: str) -> str:
    if team_name in FRANCHISE_METADATA:
        return team_name
    low = (team_name or "").strip().lower()
    for k, v in FRANCHISE_METADATA.items():
        if k.lower() == low or v["id"].lower() == low or v["short_name"].lower() == low:
            return k
    raise HTTPException(status_code=404, detail=f"Franchise '{team_name}' not found in auction registry.")


def compute_player_empirical_forte(
    pname: str,
    role_hint: Optional[str] = None,
    player_id: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Compute empirical player stats, phase splits, dot/boundary %, and forte tag
    from ball-by-ball regular innings deliveries (innings_no <= 2).
    Uses player_id whenever available so distinct players sharing a display_name
    (e.g., Harmeet Singh) are never merged.
    """
    rec = resolve_player_record(pname, player_id=player_id)
    resolved_pid = rec["player_id"] if rec else player_id
    lookup_name = rec["display_name"] if rec else pname

    if resolved_pid:
        bat = execute_query(
            """
            SELECT SUM(runs) as runs, SUM(balls_faced) as balls,
                   SUM(fours) as fours, SUM(sixes) as sixes,
                   SUM(dismissals) as dismissals
            FROM batting_stats WHERE player_id = %s
            """,
            (resolved_pid,),
            fetchall=False,
        ) or {}
        bowl = execute_query(
            """
            SELECT SUM(wickets) as wickets, SUM(legal_balls) as balls,
                   SUM(runs_conceded) as runs_conceded
            FROM bowling_stats WHERE player_id = %s
            """,
            (resolved_pid,),
            fetchall=False,
        ) or {}
        alias_rows = execute_query(
            "SELECT DISTINCT player_name FROM player_match_aliases WHERE player_id = %s",
            (resolved_pid,),
        )
        aliases = [r["player_name"] for r in alias_rows] or [lookup_name]
        match_ids_rows = execute_query(
            "SELECT DISTINCT match_id FROM player_match_aliases WHERE player_id = %s",
            (resolved_pid,),
        )
        player_match_ids = [r["match_id"] for r in match_ids_rows]
    else:
        bat = execute_query(
            """
            SELECT SUM(runs) as runs, SUM(balls_faced) as balls,
                   SUM(fours) as fours, SUM(sixes) as sixes,
                   SUM(dismissals) as dismissals
            FROM batting_stats WHERE display_name = %s
            """,
            (lookup_name,),
            fetchall=False,
        ) or {}
        bowl = execute_query(
            """
            SELECT SUM(wickets) as wickets, SUM(legal_balls) as balls,
                   SUM(runs_conceded) as runs_conceded
            FROM bowling_stats WHERE display_name = %s
            """,
            (lookup_name,),
            fetchall=False,
        ) or {}
        aliases = [lookup_name]
        player_match_ids = None

    runs = int(bat.get("runs") or 0)
    balls = int(bat.get("balls") or 0)
    sixes = int(bat.get("sixes") or 0)
    fours = int(bat.get("fours") or 0)
    dismissals = int(bat.get("dismissals") or 0)
    sr = batting_strike_rate(runs, balls) if balls > 0 else None
    bat_avg = batting_average(runs, dismissals) if dismissals > 0 else None

    wkts = int(bowl.get("wickets") or 0)
    bowl_balls = int(bowl.get("balls") or 0)
    runs_c = int(bowl.get("runs_conceded") or 0)
    econ = bowling_economy(runs_c, bowl_balls) if bowl_balls > 0 else None

    pom_row = execute_query(
        "SELECT COUNT(*) as awards FROM matches WHERE player_of_match = %s",
        (lookup_name,),
        fetchall=False,
    ) or {}
    pom_awards = int(pom_row.get("awards") or 0)

    # Fetch exact ball-by-ball regular innings deliveries for accurate JSON parsing
    # (extras, legal balls, bowler-credited wickets, phases, dot %, boundary %).
    phase_bat = {
        "powerplay": {"runs": 0, "balls": 0, "dots": 0, "fours": 0, "sixes": 0},
        "middle": {"runs": 0, "balls": 0, "dots": 0, "fours": 0, "sixes": 0},
        "death": {"runs": 0, "balls": 0, "dots": 0, "fours": 0, "sixes": 0},
    }
    phase_bowl = {
        "powerplay": {"runs": 0, "legal_balls": 0, "dots": 0, "wickets": 0},
        "middle": {"runs": 0, "legal_balls": 0, "dots": 0, "wickets": 0},
        "death": {"runs": 0, "legal_balls": 0, "dots": 0, "wickets": 0},
    }
    bat_match_runs: Dict[str, int] = {}

    if aliases and (player_match_ids is None or len(player_match_ids) > 0):
        name_ph = ", ".join(["%s"] * len(aliases))
        if player_match_ids is not None and len(player_match_ids) <= 400:
            mid_ph = ", ".join(["%s"] * len(player_match_ids))
            bat_dels = execute_query(
                f"""
                SELECT match_id, innings_no, over_number, batter_runs, total_runs, extras_json
                FROM deliveries
                WHERE batter IN ({name_ph}) AND match_id IN ({mid_ph}) AND innings_no <= 2
                """,
                tuple(aliases) + tuple(player_match_ids),
            )
            bowl_dels = execute_query(
                f"""
                SELECT innings_no, over_number, total_runs, extras_json, wickets_json
                FROM deliveries
                WHERE bowler IN ({name_ph}) AND match_id IN ({mid_ph}) AND innings_no <= 2
                """,
                tuple(aliases) + tuple(player_match_ids),
            )
        else:
            bat_dels = execute_query(
                f"""
                SELECT match_id, innings_no, over_number, batter_runs, total_runs, extras_json
                FROM deliveries
                WHERE batter IN ({name_ph}) AND innings_no <= 2
                """,
                tuple(aliases),
            )
            bowl_dels = execute_query(
                f"""
                SELECT innings_no, over_number, total_runs, extras_json, wickets_json
                FROM deliveries
                WHERE bowler IN ({name_ph}) AND innings_no <= 2
                """,
                tuple(aliases),
            )

        for d in bat_dels:
            if is_super_over(d.get("innings_no")):
                continue
            extras = parse_extras(d.get("extras_json"))
            b_runs = int(d.get("batter_runs") or 0)
            phase = classify_phase(int(d.get("over_number") or 0))
            if is_ball_faced(extras):
                pb = phase_bat[phase]
                pb["balls"] += 1
                pb["runs"] += b_runs
                if b_runs == 0:
                    pb["dots"] += 1
                if b_runs == 4:
                    pb["fours"] += 1
                elif b_runs == 6:
                    pb["sixes"] += 1
            mid = d.get("match_id")
            if mid:
                bat_match_runs[mid] = bat_match_runs.get(mid, 0) + b_runs

        for d in bowl_dels:
            if is_super_over(d.get("innings_no")):
                continue
            extras = parse_extras(d.get("extras_json"))
            wickets = parse_wickets(d.get("wickets_json"))
            phase = classify_phase(int(d.get("over_number") or 0))
            rc = runs_conceded_by_bowler(int(d.get("total_runs") or 0), extras)
            pb = phase_bowl[phase]
            pb["runs"] += rc
            if is_legal_delivery(extras):
                pb["legal_balls"] += 1
                if rc == 0:
                    pb["dots"] += 1
            pb["wickets"] += count_bowler_wickets(wickets)

    pp_runs = phase_bat["powerplay"]["runs"]
    pp_balls = phase_bat["powerplay"]["balls"]
    pp_sr = batting_strike_rate(pp_runs, pp_balls) if pp_balls >= 10 else None

    mid_runs = phase_bat["middle"]["runs"]
    mid_balls = phase_bat["middle"]["balls"]
    mid_sr = batting_strike_rate(mid_runs, mid_balls) if mid_balls >= 10 else None

    death_runs = phase_bat["death"]["runs"]
    death_balls = phase_bat["death"]["balls"]
    death_sr = batting_strike_rate(death_runs, death_balls) if death_balls >= 10 else None

    total_bat_balls = sum(p["balls"] for p in phase_bat.values())
    total_bat_dots = sum(p["dots"] for p in phase_bat.values())
    total_bowl_balls = sum(p["legal_balls"] for p in phase_bowl.values())
    total_bowl_dots = sum(p["dots"] for p in phase_bowl.values())

    pp_econ = bowling_economy(phase_bowl["powerplay"]["runs"], phase_bowl["powerplay"]["legal_balls"]) if phase_bowl["powerplay"]["legal_balls"] >= 12 else None
    mid_econ = bowling_economy(phase_bowl["middle"]["runs"], phase_bowl["middle"]["legal_balls"]) if phase_bowl["middle"]["legal_balls"] >= 12 else None
    death_wkts = phase_bowl["death"]["wickets"]
    death_econ = bowling_economy(phase_bowl["death"]["runs"], phase_bowl["death"]["legal_balls"]) if phase_bowl["death"]["legal_balls"] >= 12 else None

    bat_dot_pct = dot_ball_percentage(total_bat_dots, total_bat_balls)
    bat_boundary_pct = boundary_percentage(fours, sixes, balls)
    bowl_dot_pct = dot_ball_percentage(total_bowl_dots, total_bowl_balls)
    consistency = batting_consistency_score(list(bat_match_runs.values()))

    # Empirical Forte classification
    if death_econ is not None and death_econ <= 8.5 and death_wkts >= 10:
        forte = "Elite Death Yorker Specialist"
    elif death_sr is not None and death_sr >= 165 and death_runs >= 200:
        forte = "High-Velocity Death Overs Finisher"
    elif pp_sr is not None and pp_sr >= 145 and pp_runs >= 300:
        forte = "Explosive Powerplay Enforcer"
    elif runs >= 2000 and sr is not None and sr >= 130:
        forte = "Master Class Anchor & Chase Specialist"
    elif wkts >= 80 and econ is not None and econ <= 7.8:
        forte = "Middle-Overs Choke & Spin Enforcer"
    elif runs >= 500 and wkts >= 15:
        forte = "High-Impact Dual-Threat All-Rounder"
    elif wkts >= 30 and death_wkts >= 10:
        forte = "Pace Wicket Striker"
    elif role_hint == "Wicketkeeper":
        forte = "Crisis Wicketkeeper Batter"
    elif runs == 0 and wkts == 0 and balls == 0 and bowl_balls == 0:
        forte = "No Historical IPL Delivery Data"
    else:
        forte = "Key Tactical Specialist"

    return {
        "player_id": resolved_pid,
        "display_name": lookup_name,
        "full_name": rec.get("full_name") if rec else None,
        "data_available": bool(runs or wkts or balls or bowl_balls),
        "forte": forte,
        "runs": runs,
        "balls": balls,
        "batting_average": bat_avg,
        "strike_rate": sr,
        "sixes": sixes,
        "fours": fours,
        "wickets": wkts,
        "economy": econ,
        "pom_awards": pom_awards,
        "death_wkts": death_wkts,
        "death_econ": death_econ,
        "death_sr": death_sr,
        "pp_sr": pp_sr,
        "pp_runs": pp_runs,
        "mid_runs": mid_runs,
        "mid_sr": mid_sr,
        "death_runs": death_runs,
        "phase_analysis": {
            "powerplay_runs": pp_runs,
            "powerplay_balls": pp_balls,
            "powerplay_sr": pp_sr,
            "powerplay_wickets": phase_bowl["powerplay"]["wickets"],
            "powerplay_economy": pp_econ,
            "middle_runs": mid_runs,
            "middle_balls": mid_balls,
            "middle_sr": mid_sr,
            "middle_wickets": phase_bowl["middle"]["wickets"],
            "middle_economy": mid_econ,
            "death_runs": death_runs,
            "death_balls": death_balls,
            "death_sr": death_sr,
            "death_wickets": death_wkts,
            "death_economy": death_econ,
            "dot_ball_pct": bat_dot_pct,
            "boundary_pct": bat_boundary_pct,
            "bowling_dot_ball_pct": bowl_dot_pct,
            "batting_consistency": consistency,
        },
    }


def _compute_impact_and_valuation(stat: Dict[str, Any], role: str) -> Dict[str, Any]:
    runs = stat["runs"]
    sixes = stat["sixes"]
    fours = stat["fours"]
    wkts = stat["wickets"]
    pom = stat["pom_awards"]
    death_wkts = stat["death_wkts"]
    death_sr = stat.get("death_sr") or 0.0
    death_econ = stat.get("death_econ")
    sr = stat.get("strike_rate") or 0.0

    impact = (runs * 1.0) + (sixes * 2.5) + (wkts * 28.0) + (pom * 40.0) + (death_wkts * 12.0)
    if death_sr > 160:
        impact += (death_sr - 160) * 1.5
    if death_econ is not None and death_econ < 8.5:
        impact += (8.5 - death_econ) * 20.0

    scarcity = 1.0
    if role == "All-Rounder":
        scarcity = 1.25
    elif role == "Fast Bowler" and death_econ is not None and death_econ < 8.8:
        scarcity = 1.22
    elif role == "Wicketkeeper" and sr >= 140:
        scarcity = 1.18

    fair_val_cr = round(max(0.75, min(27.0, 1.0 + (impact / 450.0) * scarcity)), 2)

    power_score = min(100, int((sixes / max(1, fours + sixes)) * 140)) if (fours + sixes) > 0 else 0
    sr_score = min(100, int((sr / 175.0) * 100)) if sr > 0 else 0
    if death_sr > 0:
        death_score = min(100, int((death_sr / 190.0) * 100))
    elif death_econ is not None:
        death_score = 90 if death_econ < 8.0 else (70 if death_econ < 9.5 else 45)
    else:
        death_score = 0
    clutch_score = min(100, int((pom / 15.0) * 100)) if pom > 0 else 0
    consistency_score = (
        min(100, int((runs / 3500.0) * 100))
        if runs > 0
        else (min(100, int((wkts / 120.0) * 100)) if wkts > 0 else 0)
    )

    return {
        "impact_score": round(impact, 1),
        "fair_value_cr": fair_val_cr,
        "scarcity_factor": scarcity,
        "radar_skills": [
            {"subject": "Power Hitting", "score": power_score},
            {"subject": "Strike Rate", "score": sr_score},
            {"subject": "Death Impact", "score": death_score},
            {"subject": "Clutch POM", "score": clutch_score},
            {"subject": "Consistency", "score": consistency_score},
        ],
    }


def _classify_vfm(fair_val_cr: float, price_cr: float) -> Dict[str, Any]:
    vfm = round((fair_val_cr / price_cr) * 100.0, 1)
    if vfm >= 125.0:
        return {"vfm_index": vfm, "roi_status": "Steal Buy / High Value", "roi_color": "emerald"}
    if vfm >= 85.0:
        return {"vfm_index": vfm, "roi_status": "Fair Return", "roi_color": "blue"}
    return {"vfm_index": vfm, "roi_status": "High Cost / Premium Risk", "roi_color": "amber"}


def get_franchise_auction_profile(team_name: str) -> Dict[str, Any]:
    canonical_team = _resolve_franchise_name(team_name)
    meta = FRANCHISE_METADATA[canonical_team]
    roster_players = meta["roster_players"]

    enriched_squad = []
    total_spent = 0.0

    for p in roster_players:
        pname = p["player"]
        cost = float(p["price_cr"])
        total_spent += cost

        stat = compute_player_empirical_forte(pname, p["role"])
        val = _compute_impact_and_valuation(stat, p["role"])
        roi = _classify_vfm(val["fair_value_cr"], cost)

        enriched_squad.append({
            "player_id": stat.get("player_id"),
            "player": pname,
            "full_name": stat.get("full_name") or get_player_full_name(pname),
            "role": p["role"],
            "is_overseas": bool(p["overseas"]),
            "price_cr": cost,
            "data_available": stat["data_available"],
            "career_runs": stat["runs"],
            "career_wickets": stat["wickets"],
            "strike_rate": stat["strike_rate"],
            "economy": stat["economy"],
            "fours": stat["fours"],
            "sixes": stat["sixes"],
            "player_of_match_awards": stat["pom_awards"],
            "pp_sr": stat["pp_sr"],
            "death_sr": stat["death_sr"],
            "death_econ": stat["death_econ"],
            "forte": stat["forte"],
            "impact_score": val["impact_score"],
            "fair_value_cr": val["fair_value_cr"],
            "vfm_index": roi["vfm_index"],
            "roi_status": roi["roi_status"],
            "roi_color": roi["roi_color"],
            "radar_skills": val["radar_skills"],
        })

    spend_by_role: Dict[str, float] = {}
    for p in enriched_squad:
        r = p["role"]
        spend_by_role[r] = round(spend_by_role.get(r, 0.0) + p["price_cr"], 2)
    spend_chart = [{"role": k, "spent_cr": v} for k, v in spend_by_role.items()]

    # Optimal Playing XI (max 4 overseas, >= 1 WK)
    sorted_squad = sorted(enriched_squad, key=lambda x: x["impact_score"], reverse=True)
    xi = []
    overseas_selected = 0

    for p in sorted_squad:
        if p["role"] == "Wicketkeeper" and (not p["is_overseas"] or overseas_selected < MAX_OVERSEAS_XI):
            xi.append(p)
            if p["is_overseas"]:
                overseas_selected += 1
            break

    for p in sorted_squad:
        if p in xi or len(xi) >= 11:
            continue
        if p["is_overseas"] and overseas_selected >= MAX_OVERSEAS_XI:
            continue
        xi.append(p)
        if p["is_overseas"]:
            overseas_selected += 1

    role_order = {"Batter": 1, "Wicketkeeper": 2, "All-Rounder": 3, "Spin Bowler": 4, "Fast Bowler": 5}
    xi_sorted = sorted(
        xi,
        key=lambda x: (
            role_order.get(x["role"], 9),
            -x["career_runs"] if x["role"] in ("Batter", "Wicketkeeper") else -x["career_wickets"],
        ),
    )
    bench = [p for p in enriched_squad if p not in xi_sorted]
    impact_sub = bench[0] if bench else None

    enriched_trades = [
        {**t, "target_full_name": get_player_full_name(t.get("target", ""))}
        for t in meta.get("recommended_trades", [])
    ]

    return {
        "team_info": {
            "name": canonical_team,
            "short_name": meta["short_name"],
            "id": meta["id"],
            "captain": meta["captain"],
            "home_venue": meta["home_venue"],
            "roster_season": meta["roster_season"],
            "primary_color": meta["primary_color"],
            "secondary_color": meta["secondary_color"],
            "total_budget_cr": meta["total_budget_cr"],
            "total_spent_cr": round(total_spent, 2),
            "remaining_purse_cr": max(0.0, round(meta["total_budget_cr"] - total_spent, 2)),
            "squad_size": len(enriched_squad),
            "max_squad_size": MAX_SQUAD_SIZE,
            "overseas_count": sum(1 for p in enriched_squad if p["is_overseas"]),
            "max_overseas": MAX_OVERSEAS_SQUAD,
        },
        "squad": enriched_squad,
        "spend_by_role": spend_chart,
        "optimal_playing_xi": xi_sorted,
        "impact_player_sub": impact_sub,
        "team_deficits": meta["team_deficits"],
        "recommended_trades": enriched_trades,
        "data_disclaimer": (
            "Career stats come from verified ball-by-ball IPL records (2008–2026, regular innings). "
            "Squad prices are a 2025 reference snapshot for simulation; fair valuations, VFM %, "
            "and trade recommendations are model-generated estimates — not official market prices."
        ),
        "valuation_formula": {
            "formula_name": "Empirical Price-to-Performance Model (PVM — Estimate)",
            "impact_equation": "Impact Score = (Runs × 1.0) + (Sixes × 2.5) + (Wickets × 28.0) + (POM Awards × 40.0) + (Death Wkts × 12.0) + Phase Bonuses",
            "fair_value_equation": "Estimated Fair Value (₹ Cr) = Base Floor (₹1.0 Cr) + (Impact Score / 450.0) × Role Scarcity Factor (clamped ₹0.75–₹27.0 Cr)",
            "vfm_equation": "Value For Money (VFM %) = (Estimated Fair Value / Reference Price) × 100",
            "thresholds": [
                {"status": "Steal Buy / High Value", "range": "VFM ≥ 125%", "color": "emerald"},
                {"status": "Fair Return", "range": "85% ≤ VFM < 125%", "color": "blue"},
                {"status": "High Cost / Premium Risk", "range": "VFM < 85%", "color": "amber"},
            ],
        },
    }


def list_all_franchises() -> List[Dict[str, Any]]:
    return [
        {
            "id": v["id"],
            "name": k,
            "short_name": v["short_name"],
            "captain": v["captain"],
            "primary_color": v["primary_color"],
            "secondary_color": v["secondary_color"],
            "total_budget_cr": v["total_budget_cr"],
            "home_venue": v["home_venue"],
            "roster_season": v["roster_season"],
        }
        for k, v in FRANCHISE_METADATA.items()
    ]


def simulate_franchise_trade(
    team_name: str,
    give_player: str,
    get_player: str,
    cash_adjustment_cr: float = 0.0,
    current_purse_override: Optional[float] = None,
    existing_players: Optional[List[str]] = None,
) -> Dict[str, Any]:
    canonical_team = _resolve_franchise_name(team_name)
    prof = get_franchise_auction_profile(canonical_team)
    squad = prof["squad"]

    give_clean = (give_player or "").strip()
    get_clean = (get_player or "").strip()
    if not give_clean or not get_clean:
        raise HTTPException(status_code=400, detail="Both outgoing and incoming players are required.")
    if give_clean.lower() == get_clean.lower():
        raise HTTPException(status_code=400, detail="Cannot trade a player for themselves.")
    if abs(cash_adjustment_cr) > 50.0:
        raise HTTPException(status_code=400, detail="Cash adjustment must be between -₹50 Cr and +₹50 Cr.")

    give_p = next(
        (
            p for p in squad
            if p["player"].lower() == give_clean.lower()
            or (p.get("full_name") or "").lower() == give_clean.lower()
        ),
        None,
    )
    if not give_p:
        raise HTTPException(
            status_code=400,
            detail=f"Outgoing player '{give_clean}' is not on the {canonical_team} reference roster.",
        )

    target_rec = resolve_player_record(get_clean)
    if not target_rec:
        raise HTTPException(
            status_code=404,
            detail=f"Incoming player '{get_clean}' was not found in the verified player registry.",
        )

    target_names = {target_rec["display_name"].lower(), (target_rec.get("full_name") or "").lower()}
    roster_names = set()
    for sp in squad:
        roster_names.add(sp["player"].lower())
        roster_names.add((sp.get("full_name") or "").lower())
    for ep in (existing_players or []):
        roster_names.add(ep.strip().lower())

    if target_names & roster_names:
        raise HTTPException(
            status_code=400,
            detail=f"Incoming player '{target_rec.get('full_name') or target_rec['display_name']}' is already in the squad.",
        )

    target_stats = compute_player_empirical_forte(
        target_rec["display_name"],
        player_id=target_rec["player_id"],
    )
    val = _compute_impact_and_valuation(target_stats, "All-Rounder")
    fair_val = val["fair_value_cr"]
    give_cost = give_p["price_cr"]
    give_impact = give_p["impact_score"]

    current_purse = (
        round(float(current_purse_override), 2)
        if current_purse_override is not None
        else prof["team_info"]["remaining_purse_cr"]
    )
    net_purse_delta = give_cost - (fair_val + cash_adjustment_cr)
    raw_new_purse = round(current_purse + net_purse_delta, 2)
    is_affordable = raw_new_purse >= 0.0
    impact_delta = round(val["impact_score"] - give_impact, 1)

    if not is_affordable:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Trade rejected: resulting purse would be negative (₹{raw_new_purse:.2f} Cr). "
                f"Available purse is ₹{current_purse:.2f} Cr."
            ),
        )

    return {
        "valid": True,
        "team_name": canonical_team,
        "is_hypothetical": True,
        "give_player": {
            "player_id": give_p.get("player_id"),
            "player": give_p["player"],
            "full_name": give_p.get("full_name") or give_p["player"],
            "cost_cr": give_cost,
            "impact_score": give_impact,
        },
        "get_player": {
            "player_id": target_rec["player_id"],
            "player": target_rec["display_name"],
            "full_name": target_rec.get("full_name") or target_rec["display_name"],
            "estimated_valuation_cr": fair_val,
            "impact_score": val["impact_score"],
            "forte": target_stats["forte"],
            "career_runs": target_stats["runs"],
            "career_wickets": target_stats["wickets"],
            "strike_rate": target_stats["strike_rate"],
            "economy": target_stats["economy"],
            "data_available": target_stats["data_available"],
        },
        "cash_adjustment_cr": round(float(cash_adjustment_cr), 2),
        "current_purse_cr": current_purse,
        "new_remaining_purse_cr": raw_new_purse,
        "impact_score_delta": impact_delta,
        "verdict": (
            "Hypothetical Trade Strengthens Core (+Model Impact)"
            if impact_delta > 0
            else "Hypothetical Trade Optimizes Purse Balance"
        ),
    }


def evaluate_custom_auction_bid(
    team_name: str,
    player_name: str,
    bid_cr: float,
    role: str = "All-Rounder",
    is_overseas: bool = False,
    current_purse_override: Optional[float] = None,
    current_squad_size_override: Optional[int] = None,
    current_overseas_count_override: Optional[int] = None,
    existing_player_ids: Optional[List[str]] = None,
) -> Dict[str, Any]:
    canonical_team = _resolve_franchise_name(team_name)
    valid_roles = {"Batter", "Wicketkeeper", "All-Rounder", "Fast Bowler", "Spin Bowler"}
    if role not in valid_roles:
        raise HTTPException(status_code=400, detail=f"Invalid role '{role}'. Must be one of: {', '.join(sorted(valid_roles))}.")
    if bid_cr is None or bid_cr <= 0:
        raise HTTPException(status_code=400, detail="Bid amount must be greater than ₹0.00 Cr.")
    if bid_cr > 120.0:
        raise HTTPException(status_code=400, detail="Bid amount cannot exceed the ₹120.0 Cr team budget cap.")

    player_clean = (player_name or "").strip()
    if not player_clean:
        raise HTTPException(status_code=400, detail="Player name is required.")

    rec = resolve_player_record(player_clean)
    if not rec:
        raise HTTPException(
            status_code=404,
            detail=f"Player '{player_clean}' not found in verified IPL player registry.",
        )

    prof = get_franchise_auction_profile(canonical_team)
    current_purse = (
        round(float(current_purse_override), 2)
        if current_purse_override is not None
        else prof["team_info"]["remaining_purse_cr"]
    )
    if current_purse < 0:
        raise HTTPException(status_code=400, detail="Current remaining purse cannot be negative.")

    squad_size = (
        int(current_squad_size_override)
        if current_squad_size_override is not None
        else prof["team_info"]["squad_size"]
    )
    overseas_count = (
        int(current_overseas_count_override)
        if current_overseas_count_override is not None
        else prof["team_info"]["overseas_count"]
    )

    existing_ids = {sp.get("player_id") for sp in prof["squad"] if sp.get("player_id")}
    for pid in (existing_player_ids or []):
        if pid:
            existing_ids.add(pid.strip())

    is_duplicate = rec["player_id"] in existing_ids
    is_affordable = current_purse >= bid_cr
    squad_slot_ok = squad_size < MAX_SQUAD_SIZE
    overseas_ok = not (is_overseas and overseas_count >= MAX_OVERSEAS_SQUAD)

    stats = compute_player_empirical_forte(
        rec["display_name"],
        role_hint=role,
        player_id=rec["player_id"],
    )
    val = _compute_impact_and_valuation(stats, role)
    roi = _classify_vfm(val["fair_value_cr"], float(bid_cr))
    new_purse = round(current_purse - float(bid_cr), 2)

    violations = []
    if is_duplicate:
        violations.append("Player is already in the current squad")
    if not is_affordable:
        violations.append(f"Bid (₹{bid_cr:.2f} Cr) exceeds remaining purse (₹{current_purse:.2f} Cr)")
    if not squad_slot_ok:
        violations.append(f"Squad size limit ({MAX_SQUAD_SIZE}) reached")
    if not overseas_ok:
        violations.append(f"Overseas player limit ({MAX_OVERSEAS_SQUAD}) reached")

    if violations:
        verdict = "Blocked: " + "; ".join(violations) + "."
    elif roi["vfm_index"] >= 85.0:
        verdict = f"Model favors acquisition at ₹{bid_cr:.2f} Cr (est. {roi['vfm_index']}% VFM)."
    else:
        verdict = (
            f"Premium risk: bid exceeds model fair value by ₹{round(bid_cr - val['fair_value_cr'], 2):.2f} Cr."
        )

    return {
        "player_id": rec["player_id"],
        "player": rec["display_name"],
        "full_name": rec.get("full_name") or rec["display_name"],
        "role": role,
        "is_overseas": bool(is_overseas),
        "bid_cr": round(float(bid_cr), 2),
        "fair_valuation_cr": val["fair_value_cr"],
        "vfm_index": roi["vfm_index"],
        "roi_status": roi["roi_status"],
        "roi_color": roi["roi_color"],
        "impact_score": val["impact_score"],
        "forte": stats["forte"],
        "data_available": stats["data_available"],
        "career_runs": stats["runs"],
        "career_wickets": stats["wickets"],
        "strike_rate": stats["strike_rate"],
        "economy": stats["economy"],
        "fours": stats["fours"],
        "sixes": stats["sixes"],
        "player_of_match_awards": stats["pom_awards"],
        "pp_sr": stats["pp_sr"],
        "death_sr": stats["death_sr"],
        "death_econ": stats["death_econ"],
        "radar_skills": val["radar_skills"],
        "is_duplicate": is_duplicate,
        "is_affordable": is_affordable,
        "squad_slot_available": squad_slot_ok,
        "overseas_allowed": overseas_ok,
        "can_acquire": len(violations) == 0,
        "violations": violations,
        "new_remaining_purse_cr": new_purse if is_affordable else current_purse,
        "squad_slots_remaining": max(0, MAX_SQUAD_SIZE - squad_size),
        "verdict": verdict,
    }
