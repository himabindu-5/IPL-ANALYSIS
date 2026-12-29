"""Automated backend unit & integration tests (uses Python stdlib unittest)."""
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from fastapi.testclient import TestClient

from backend.cricket_stats import (
    batting_average,
    batting_consistency_score,
    batting_strike_rate,
    boundary_percentage,
    bowling_average,
    bowling_economy,
    bowling_strike_rate,
    classify_match_result,
    classify_phase,
    count_bowler_wickets,
    dot_ball_percentage,
    format_overs,
    is_ball_faced,
    is_legal_delivery,
    is_super_over,
    normalize_venue,
    overs_as_float,
    parse_extras,
    parse_wickets,
    runs_conceded_by_bowler,
)
from backend.db import validate_schema
from backend.main import app


class TestCricketStatsUnit(unittest.TestCase):
    def test_cricket_overs_notation(self):
        self.assertEqual(format_overs(0), "0.0")
        self.assertEqual(format_overs(17), "2.5")
        self.assertEqual(format_overs(18), "3.0")
        self.assertEqual(format_overs(40), "6.4")
        self.assertEqual(format_overs(47), "7.5")
        self.assertEqual(overs_as_float(40), 6.4)
        self.assertEqual(overs_as_float(47), 7.5)

    def test_undefined_averages_return_none(self):
        self.assertIsNone(batting_average(100, 0))
        self.assertIsNone(batting_strike_rate(0, 0))
        self.assertIsNone(bowling_economy(10, 0))
        self.assertIsNone(bowling_average(50, 0))
        self.assertIsNone(bowling_strike_rate(60, 0))
        self.assertEqual(batting_average(100, 4), 25.0)
        self.assertEqual(bowling_economy(24, 18), 8.0)

    def test_extras_and_bowler_runs(self):
        self.assertTrue(is_legal_delivery(parse_extras("{}")))
        self.assertFalse(is_legal_delivery(parse_extras('{"wides": 1}')))
        self.assertFalse(is_legal_delivery(parse_extras('{"noballs": 1}')))
        self.assertTrue(is_legal_delivery(parse_extras('{"legbyes": 2}')))
        self.assertFalse(is_ball_faced(parse_extras('{"wides": 1}')))
        self.assertTrue(is_ball_faced(parse_extras('{"noballs": 1}')))
        self.assertEqual(runs_conceded_by_bowler(4, parse_extras('{"legbyes": 4}')), 0)
        self.assertEqual(runs_conceded_by_bowler(5, parse_extras('{"penalty": 5}')), 0)
        self.assertEqual(runs_conceded_by_bowler(5, parse_extras('{"noballs": 1}')), 5)

    def test_wicket_attribution_and_multiple_events(self):
        w = parse_wickets(
            '[{"kind": "caught", "player_out": "A"}, '
            '{"kind": "run out", "player_out": "B"}, '
            '{"kind": "retired hurt", "player_out": "C"}, '
            '{"kind": "retired out", "player_out": "D"}, '
            '{"kind": "bowled", "player_out": "E"}]'
        )
        self.assertEqual(len(w), 5)
        self.assertEqual(count_bowler_wickets(w), 2)

    def test_phases_and_super_over(self):
        self.assertEqual(classify_phase(0), "powerplay")
        self.assertEqual(classify_phase(5), "powerplay")
        self.assertEqual(classify_phase(6), "middle")
        self.assertEqual(classify_phase(14), "middle")
        self.assertEqual(classify_phase(15), "death")
        self.assertEqual(classify_phase(19), "death")
        self.assertFalse(is_super_over(1))
        self.assertFalse(is_super_over(2))
        self.assertTrue(is_super_over(3))

    def test_percentages_and_consistency(self):
        self.assertEqual(dot_ball_percentage(6, 12), 50.0)
        self.assertEqual(boundary_percentage(3, 1, 20), 20.0)
        self.assertIsNone(batting_consistency_score([10, 20, 30]))
        self.assertIsNotNone(batting_consistency_score([20, 22, 18, 25, 20]))

    def test_match_result_classification(self):
        self.assertEqual(classify_match_result({"result": "no result"})[0], "no_result")
        self.assertEqual(classify_match_result({"result": "tie", "winner": None})[0], "tie")
        self.assertEqual(classify_match_result({"result": "tie", "winner": "MI"})[0], "super_over")
        self.assertEqual(classify_match_result({"winner": "CSK", "result": "runs", "result_margin": 12, "method": "D/L"})[0], "interrupted_win")

    def test_venue_normalization_keeps_distinct_stadiums(self):
        self.assertEqual(normalize_venue("Wankhede Stadium"), "Wankhede Stadium, Mumbai")
        self.assertEqual(normalize_venue("Feroz Shah Kotla"), "Arun Jaitley Stadium, Delhi")
        self.assertNotEqual(normalize_venue("Wankhede Stadium"), normalize_venue("Brabourne Stadium"))
        self.assertNotEqual(normalize_venue("Wankhede Stadium"), normalize_venue("Dr DY Patil Sports Academy"))


class TestBackendApiIntegration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)

    def test_schema_valid(self):
        res = validate_schema()
        self.assertTrue(res["valid"], f"Schema validation failed: {res}")

    def test_pagination_validation(self):
        self.assertEqual(self.client.get("/api/matches?page=0").status_code, 422)
        self.assertEqual(self.client.get("/api/matches?limit=101").status_code, 422)
        self.assertEqual(self.client.get("/api/players?limit=0").status_code, 422)
        self.assertEqual(self.client.get("/api/batting?page=-1").status_code, 422)

    def test_batting_sort_by_balls_faced(self):
        r = self.client.get("/api/batting?sort_by=balls_faced&order=desc&limit=5")
        self.assertEqual(r.status_code, 200)
        rows = r.json()["data"]
        self.assertEqual(len(rows), 5)
        self.assertGreaterEqual(rows[0]["balls_faced"], rows[1]["balls_faced"])

    def test_distinct_harmeet_singh_identities(self):
        p1 = self.client.get("/api/players/0bf15e52")
        p2 = self.client.get("/api/players/2a72fd4f")
        self.assertEqual(p1.status_code, 200)
        self.assertEqual(p2.status_code, 200)
        self.assertNotEqual(p1.json()["player"]["matches_seen"], p2.json()["player"]["matches_seen"])
        self.assertTrue(p1.json()["identity_warning"])
        self.assertTrue(p2.json()["identity_warning"])

    def test_player_comparison_and_venues(self):
        cmp_res = self.client.get("/api/players/compare?ids=ba607b88,462411b3")
        self.assertEqual(cmp_res.status_code, 200)
        self.assertEqual(len(cmp_res.json()["players"]), 2)
        self.assertEqual(self.client.get("/api/players/compare?ids=ba607b88").status_code, 400)

        v_res = self.client.get("/api/venues")
        self.assertEqual(v_res.status_code, 200)
        self.assertGreater(len(v_res.json()["venues"]), 20)

    def test_match_scorecard_tie_super_over(self):
        r = self.client.get("/api/matches/1082625")
        self.assertEqual(r.status_code, 200)
        data = r.json()
        self.assertEqual(data["match"]["result_category"], "tie")
        self.assertTrue(any(i["is_super_over"] for i in data["scorecard"]))

    def test_auction_validations(self):
        self.assertEqual(self.client.get("/api/auction/teams/UnknownTeam").status_code, 404)
        self.assertEqual(
            self.client.post("/api/auction/evaluate-bid", json={"team": "CSK", "player": "V Kohli", "bid_cr": -2, "role": "Batter"}).status_code,
            422,
        )
        self.assertEqual(
            self.client.post("/api/auction/evaluate-bid", json={"team": "CSK", "player": "V Kohli", "bid_cr": 0, "role": "Batter"}).status_code,
            422,
        )
        self.assertEqual(
            self.client.post("/api/auction/evaluate-bid", json={"team": "CSK", "player": "FakePlayerXYZ", "bid_cr": 5, "role": "Batter"}).status_code,
            404,
        )
        # Duplicate player on CSK roster should be rejected for acquisition
        dup = self.client.post("/api/auction/evaluate-bid", json={"team": "CSK", "player": "MS Dhoni", "bid_cr": 4, "role": "Wicketkeeper"})
        self.assertEqual(dup.status_code, 200)
        self.assertTrue(dup.json()["is_duplicate"])
        self.assertFalse(dup.json()["can_acquire"])
        # Invalid outgoing player in trade
        self.assertEqual(
            self.client.post("/api/auction/simulate-trade", json={"team": "CSK", "give_player": "V Kohli", "get_player": "RG Sharma", "cash_cr": 0}).status_code,
            400,
        )

    def test_quality_report(self):
        r = self.client.get("/api/quality-report")
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertEqual(body["failed_checks"], 0)
        self.assertIn("audit_timestamp", body)
        self.assertIn("dataset_version", body)


if __name__ == "__main__":
    unittest.main()
