"""
Authoritative Cricket Statistical Calculation Engine.

Pure, unit-testable functions following MCC Laws of Cricket and official
IPL / T20 conventions:
- Cricket overs notation (17 legal balls -> '2.5', 40 -> '6.4', 47 -> '7.5').
- Economy rate uses legal_balls / 6.0 (never decimal overs!).
- Undefined averages / strike rates / economies return None (never 0 or runs).
- Extras correctly separate wides, noballs, byes, legbyes, and penalty runs.
- Wickets parse JSON arrays (handling multiple wicket events per delivery) and
  only credit bowler-attributed dismissals.
- Super Overs (innings_no > 2) are distinguished from regular innings.
- Explicit, non-fuzzy venue normalization preserving distinct stadiums.
"""
import json
from typing import Any, Dict, List, Optional, Tuple

BOWLER_WICKET_KINDS = frozenset({
    "bowled",
    "caught",
    "caught and bowled",
    "lbw",
    "stumped",
    "hit wicket",
})

NON_BOWLER_WICKET_KINDS = frozenset({
    "run out",
    "retired hurt",
    "retired out",
    "obstructing the field",
    "handled the ball",
    "timed out",
    "hit the ball twice",
})

# Dismissals that count against a batter's dismissal tally for batting average.
BATTER_DISMISSAL_KINDS = frozenset({
    "bowled",
    "caught",
    "caught and bowled",
    "lbw",
    "stumped",
    "hit wicket",
    "run out",
    "obstructing the field",
    "retired out",
    "handled the ball",
    "timed out",
    "hit the ball twice",
})


def format_overs(legal_balls: Optional[int]) -> str:
    """Format legal balls in true cricket overs notation (e.g., 17 -> '2.5')."""
    if legal_balls is None or legal_balls < 0:
        return "0.0"
    balls = int(legal_balls)
    return f"{balls // 6}.{balls % 6}"


def overs_as_float(legal_balls: Optional[int]) -> float:
    """Return cricket overs notation as numeric X.Y (matching bowling_stats.csv)."""
    if legal_balls is None or legal_balls < 0:
        return 0.0
    balls = int(legal_balls)
    return round((balls // 6) + (balls % 6) / 10.0, 1)


def parse_extras(extras_json: Optional[str]) -> Dict[str, int]:
    """Safely parse delivery extras JSON into integer counts."""
    if not extras_json:
        return {}
    raw = str(extras_json).strip()
    if raw in ("", "{}"):
        return {}
    try:
        parsed = json.loads(raw)
        if not isinstance(parsed, dict):
            return {}
        return {str(k).lower(): int(v) for k, v in parsed.items() if v}
    except (ValueError, TypeError):
        return {}


def parse_wickets(wickets_json: Optional[str]) -> List[Dict[str, Any]]:
    """Safely parse delivery wickets JSON (supports multiple events per ball)."""
    if not wickets_json:
        return []
    raw = str(wickets_json).strip()
    if raw in ("", "[]", "null", "None"):
        return []
    try:
        parsed = json.loads(raw)
        if isinstance(parsed, list):
            return [w for w in parsed if isinstance(w, dict)]
        if isinstance(parsed, dict):
            return [parsed]
        return []
    except (ValueError, TypeError):
        return []


def is_super_over(innings_no: Optional[int]) -> bool:
    return innings_no is not None and int(innings_no) > 2


def is_legal_delivery(extras: Dict[str, int]) -> bool:
    """A delivery is legal if it is neither a wide nor a no-ball."""
    return extras.get("wides", 0) == 0 and extras.get("noballs", 0) == 0


def is_ball_faced(extras: Dict[str, int]) -> bool:
    """Wides do not count as a ball faced by the batter; no-balls do."""
    return extras.get("wides", 0) == 0


def runs_conceded_by_bowler(total_runs: int, extras: Dict[str, int]) -> int:
    """
    Runs charged to a bowler: total_runs minus byes, legbyes, and penalty runs.
    Wides and no-balls (plus batter runs off no-balls) ARE charged to the bowler.
    """
    excluded = extras.get("byes", 0) + extras.get("legbyes", 0) + extras.get("penalty", 0)
    return max(0, int(total_runs or 0) - excluded)


def count_bowler_wickets(wickets: List[Dict[str, Any]]) -> int:
    return sum(1 for w in wickets if str(w.get("kind", "")).strip().lower() in BOWLER_WICKET_KINDS)


def count_fall_of_wickets(wickets: List[Dict[str, Any]]) -> int:
    """Total team wickets lost (excludes retired hurt)."""
    return sum(1 for w in wickets if str(w.get("kind", "")).strip().lower() != "retired hurt")


def is_batter_dismissed(wickets: List[Dict[str, Any]], batter_name: str) -> bool:
    for w in wickets:
        kind = str(w.get("kind", "")).strip().lower()
        player_out = str(w.get("player_out", "")).strip()
        if player_out == batter_name and kind in BATTER_DISMISSAL_KINDS:
            return True
    return False


def format_dismissal(wicket_event: Dict[str, Any], bowler: str) -> str:
    kind = str(wicket_event.get("kind", "")).strip().lower()
    fielders_raw = wicket_event.get("fielders") or []
    fielder_names = [
        f.get("name", "") if isinstance(f, dict) else str(f)
        for f in fielders_raw
    ]
    fielder_names = [n for n in fielder_names if n]
    f_str = ", ".join(fielder_names)

    if kind == "bowled":
        return f"b {bowler}"
    if kind == "caught":
        return f"c {f_str} b {bowler}" if f_str else f"c b {bowler}"
    if kind == "caught and bowled":
        return f"c & b {bowler}"
    if kind == "lbw":
        return f"lbw b {bowler}"
    if kind == "stumped":
        return f"st {f_str} b {bowler}" if f_str else f"st b {bowler}"
    if kind == "hit wicket":
        return f"hit wicket b {bowler}"
    if kind == "run out":
        return f"run out ({f_str})" if f_str else "run out"
    if kind == "retired hurt":
        return "retired hurt"
    if kind == "retired out":
        return "retired out"
    if kind == "obstructing the field":
        return "obstructing the field"
    return kind or "out"


def batting_average(runs: Optional[int], dismissals: Optional[int]) -> Optional[float]:
    if runs is None or dismissals is None or dismissals <= 0:
        return None
    return round(float(runs) / float(dismissals), 2)


def batting_strike_rate(runs: Optional[int], balls_faced: Optional[int]) -> Optional[float]:
    if runs is None or balls_faced is None or balls_faced <= 0:
        return None
    return round((float(runs) / float(balls_faced)) * 100.0, 2)


def bowling_economy(runs_conceded: Optional[int], legal_balls: Optional[int]) -> Optional[float]:
    if runs_conceded is None or legal_balls is None or legal_balls <= 0:
        return None
    return round(float(runs_conceded) / (float(legal_balls) / 6.0), 2)


def bowling_average(runs_conceded: Optional[int], wickets: Optional[int]) -> Optional[float]:
    if runs_conceded is None or wickets is None or wickets <= 0:
        return None
    return round(float(runs_conceded) / float(wickets), 2)


def bowling_strike_rate(legal_balls: Optional[int], wickets: Optional[int]) -> Optional[float]:
    if legal_balls is None or wickets is None or wickets <= 0:
        return None
    return round(float(legal_balls) / float(wickets), 2)


def dot_ball_percentage(dot_balls: int, legal_balls: int) -> Optional[float]:
    if legal_balls <= 0:
        return None
    return round((float(dot_balls) / float(legal_balls)) * 100.0, 2)


def boundary_percentage(fours: int, sixes: int, balls_faced: int) -> Optional[float]:
    if balls_faced <= 0:
        return None
    return round((float(fours + sixes) / float(balls_faced)) * 100.0, 2)


def batting_consistency_score(innings_scores: List[int]) -> Optional[float]:
    """
    Coefficient-of-variation stability score (0-100, higher = more consistent).
    Requires at least 5 innings to avoid small-sample noise.
    """
    if len(innings_scores) < 5:
        return None
    mean = sum(innings_scores) / len(innings_scores)
    if mean <= 0:
        return 0.0
    var = sum((x - mean) ** 2 for x in innings_scores) / len(innings_scores)
    std = var ** 0.5
    cv = std / mean
    return round(max(0.0, min(100.0, (1.0 - min(cv, 1.5) / 1.5) * 100.0)), 1)


def classify_phase(over_number: int) -> str:
    """0-based over_number: 0..5 powerplay, 6..14 middle, 15..19 death."""
    if over_number < 6:
        return "powerplay"
    if over_number < 15:
        return "middle"
    return "death"


def classify_match_result(match: Dict[str, Any]) -> Tuple[str, str]:
    """
    Returns (category, display_label):
      category in {'win', 'interrupted_win', 'tie', 'super_over', 'no_result'}
    """
    winner = (match.get("winner") or "").strip()
    result = (match.get("result") or "").strip().lower()
    method = (match.get("method") or "").strip()
    margin = match.get("result_margin")

    if result == "no result":
        return "no_result", "No Result"
    if result == "tie":
        if winner:
            return "super_over", f"{winner} won via Super Over"
        return "tie", "Match Tied (Super Over / Tie)"
    if winner:
        margin_str = ""
        if margin is not None:
            m_val = int(margin) if float(margin).is_integer() else margin
            if result in ("runs", "wickets"):
                margin_str = f" by {m_val} {result}"
            else:
                margin_str = f" by {m_val}"
        if method:
            return "interrupted_win", f"{winner} won{margin_str} ({method})"
        return "win", f"{winner} won{margin_str}"
    return "no_result", "No Result"


# Explicit, verified venue normalization map.
# ONLY merges exact city-suffix duplicates and officially renamed identical grounds.
# Distinct stadiums in the same city (e.g., Wankhede, Brabourne, DY Patil) stay separate.
VENUE_CANONICAL_MAP: Dict[str, str] = {
    "Arun Jaitley Stadium": "Arun Jaitley Stadium, Delhi",
    "Arun Jaitley Stadium, Delhi": "Arun Jaitley Stadium, Delhi",
    "Feroz Shah Kotla": "Arun Jaitley Stadium, Delhi",
    "Brabourne Stadium": "Brabourne Stadium, Mumbai",
    "Brabourne Stadium, Mumbai": "Brabourne Stadium, Mumbai",
    "Dr DY Patil Sports Academy": "Dr DY Patil Sports Academy, Mumbai",
    "Dr DY Patil Sports Academy, Mumbai": "Dr DY Patil Sports Academy, Mumbai",
    "Dr. Y.S. Rajasekhara Reddy ACA-VDCA Cricket Stadium": "ACA-VDCA Cricket Stadium, Visakhapatnam",
    "Dr. Y.S. Rajasekhara Reddy ACA-VDCA Cricket Stadium, Visakhapatnam": "ACA-VDCA Cricket Stadium, Visakhapatnam",
    "Eden Gardens": "Eden Gardens, Kolkata",
    "Eden Gardens, Kolkata": "Eden Gardens, Kolkata",
    "Himachal Pradesh Cricket Association Stadium": "HPCA Stadium, Dharamsala",
    "Himachal Pradesh Cricket Association Stadium, Dharamsala": "HPCA Stadium, Dharamsala",
    "M Chinnaswamy Stadium": "M Chinnaswamy Stadium, Bengaluru",
    "M Chinnaswamy Stadium, Bengaluru": "M Chinnaswamy Stadium, Bengaluru",
    "M.Chinnaswamy Stadium": "M Chinnaswamy Stadium, Bengaluru",
    "MA Chidambaram Stadium": "MA Chidambaram Stadium, Chepauk, Chennai",
    "MA Chidambaram Stadium, Chepauk": "MA Chidambaram Stadium, Chepauk, Chennai",
    "MA Chidambaram Stadium, Chepauk, Chennai": "MA Chidambaram Stadium, Chepauk, Chennai",
    "Maharaja Yadavindra Singh International Cricket Stadium, Mullanpur": "Mullanpur Cricket Stadium, New Chandigarh",
    "Maharaja Yadavindra Singh International Cricket Stadium, New Chandigarh": "Mullanpur Cricket Stadium, New Chandigarh",
    "Maharashtra Cricket Association Stadium": "Maharashtra Cricket Association Stadium, Pune",
    "Maharashtra Cricket Association Stadium, Pune": "Maharashtra Cricket Association Stadium, Pune",
    "Subrata Roy Sahara Stadium": "Maharashtra Cricket Association Stadium, Pune",
    "Narendra Modi Stadium, Ahmedabad": "Narendra Modi Stadium, Ahmedabad",
    "Sardar Patel Stadium, Motera": "Narendra Modi Stadium, Ahmedabad",
    "Punjab Cricket Association IS Bindra Stadium": "PCA IS Bindra Stadium, Mohali",
    "Punjab Cricket Association IS Bindra Stadium, Mohali": "PCA IS Bindra Stadium, Mohali",
    "Punjab Cricket Association IS Bindra Stadium, Mohali, Chandigarh": "PCA IS Bindra Stadium, Mohali",
    "Punjab Cricket Association Stadium, Mohali": "PCA IS Bindra Stadium, Mohali",
    "Rajiv Gandhi International Stadium": "Rajiv Gandhi International Stadium, Uppal, Hyderabad",
    "Rajiv Gandhi International Stadium, Uppal": "Rajiv Gandhi International Stadium, Uppal, Hyderabad",
    "Rajiv Gandhi International Stadium, Uppal, Hyderabad": "Rajiv Gandhi International Stadium, Uppal, Hyderabad",
    "Sawai Mansingh Stadium": "Sawai Mansingh Stadium, Jaipur",
    "Sawai Mansingh Stadium, Jaipur": "Sawai Mansingh Stadium, Jaipur",
    "Shaheed Veer Narayan Singh International Stadium": "Shaheed Veer Narayan Singh Stadium, Raipur",
    "Shaheed Veer Narayan Singh International Stadium, Raipur": "Shaheed Veer Narayan Singh Stadium, Raipur",
    "Sheikh Zayed Stadium": "Sheikh Zayed Stadium, Abu Dhabi",
    "Zayed Cricket Stadium, Abu Dhabi": "Sheikh Zayed Stadium, Abu Dhabi",
    "Wankhede Stadium": "Wankhede Stadium, Mumbai",
    "Wankhede Stadium, Mumbai": "Wankhede Stadium, Mumbai",
}


def normalize_venue(venue: Optional[str]) -> str:
    if not venue:
        return "Unknown Venue"
    v = venue.strip()
    return VENUE_CANONICAL_MAP.get(v, v)


def raw_venues_for_canonical(canonical: str) -> List[str]:
    matches = [raw for raw, norm in VENUE_CANONICAL_MAP.items() if norm == canonical]
    if canonical not in matches:
        matches.append(canonical)
    return sorted(set(matches))
