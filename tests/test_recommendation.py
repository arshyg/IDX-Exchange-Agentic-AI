# Week 7 tests. No API key or database needed: embeddings and queries are faked.
import os
import sys
from pathlib import Path

os.environ.setdefault("OPENAI_API_KEY", "test-key-not-used")
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "skills/recommendation/scripts"))

import recommend

SAME, DIFFERENT = [1.0, 0.0], [0.0, 1.0]


def home(listing_id="T", **changes):
    return {"L_ListingID": listing_id, "L_Address": f"{listing_id} Main St", "L_City": "Irvine", "L_Keyword2": 3,
            "LM_Dec_3": 2.5, "LM_Int2_3": 1500, "L_SystemPrice": 1_000_000, "DaysOnMarket": 10, **changes}


def score(**changes):
    return recommend.calculate_similarity_score(home(), home("C", **changes), SAME, DIFFERENT)


def test_perfect_match_scores_100():
    assert recommend.calculate_similarity_score(home(), home("C"), SAME, SAME) == 100


def test_structured_points_match_the_handbook():
    assert score() == 60
    for price_diff, points in [(49_999, 20), (50_000, 12), (150_000, 5), (300_000, 0)]:
        assert score(L_SystemPrice=1_000_000 + price_diff) == 40 + points, price_diff
    for sqft_diff, points in [(299, 10), (300, 5), (700, 0)]:
        assert score(LM_Int2_3=1500 + sqft_diff) == 50 + points, sqft_diff
    assert score(L_Keyword2=4) == 45
    assert score(L_City="Tustin") == 45


def test_top_5_best_first_without_the_target():
    rows = [home("T")] + [home(f"C{i}", L_SystemPrice=1_000_000 + i * 60_000) for i in range(7)]
    rows += [home("C0"), home("NOT_EMBEDDED")]  # a duplicate row, and one missing from the index
    recommend.get_candidates = lambda: rows
    recommend.load_listing_embeddings = lambda: [(i, SAME) for i in ["T"] + [f"C{i}" for i in range(7)]]
    results = recommend.recommend(home())
    ids = [row["L_ListingID"] for _, row in results]
    assert ids == ["C0", "C1", "C2", "C3", "C4"], ids


def test_relisted_homes_are_not_recommended_twice():
    # R1 is the target relisted under a new ID; R2 and R3 are one other home listed twice
    rows = [home("R1", L_Address="T Main St"), home("R2", L_Address="9 Elm St"), home("R3", L_Address="9 Elm St"), home("C9")]
    recommend.get_candidates = lambda: rows
    recommend.load_listing_embeddings = lambda: [(i, SAME) for i in ["T", "R1", "R2", "R3", "C9"]]
    ids = [row["L_ListingID"] for _, row in recommend.recommend(home())]
    assert ids == ["R2", "C9"], ids


def test_comp_validation():
    captured = []
    recommend.query = lambda sql, params: captured.append(params) or [{"avg_ppsf": 500.0, "comp_count": 12}]
    comps = recommend.validate_with_comps("Irvine", 1000, 550_000)
    assert captured == [["Irvine", 800.0, 1200.0]]
    assert comps == {"comp_price": 500_000, "list_price": 550_000, "comp_count": 12, "delta_pct": 10.0}
    assert recommend.format_comps(comps) == "Price check: 10.0% above the $500,000 comp estimate (12 sales)"


def test_no_comps_does_not_crash():
    recommend.query = lambda sql, params: [{"avg_ppsf": None, "comp_count": 0}]
    comps = recommend.validate_with_comps("Nowhere", 1000, 550_000)
    assert comps["delta_pct"] is None
    assert "no similar-size sales" in recommend.format_comps(comps)


def test_unknown_listing():
    recommend.query = lambda sql, params: []
    assert recommend.recommendation_report("nope") == "No listing found for nope."


if __name__ == "__main__":
    tests = [value for name, value in list(globals().items()) if name.startswith("test_")]
    for test in tests:
        test()
        print(f"ok  {test.__name__}")
    print(f"{len(tests)} passed")
