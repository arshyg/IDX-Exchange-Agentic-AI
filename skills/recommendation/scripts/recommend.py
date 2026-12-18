import sys
from pathlib import Path

# Reuse the database connection and embeddings from Week 6
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "semantic-search/scripts"))
from semantic import build_listing_embedding, engine, load_listing_embeddings, or_unknown


def query(sql: str, params: list) -> list[dict]:
    with engine.connect() as conn:
        return [dict(row) for row in conn.exec_driver_sql(sql, tuple(params)).mappings().all()]


# Hybrid scoring model (handbook code): 60 points structured + 40 points semantic
def calculate_similarity_score(
    target: dict,
    candidate: dict,
    target_emb: list[float],
    candidate_emb: list[float]
) -> float:
    score = 0.0
    # Structured similarity (60% of total score)
    price_diff = abs(target["L_SystemPrice"] - candidate["L_SystemPrice"])
    if price_diff < 50_000:   score += 20
    elif price_diff < 150_000: score += 12
    elif price_diff < 300_000: score += 5
    if target["L_Keyword2"] == candidate["L_Keyword2"]:       score += 15
    if target["L_City"]     == candidate["L_City"]:           score += 15
    sqft_diff = abs(target["LM_Int2_3"] - candidate["LM_Int2_3"])
    if sqft_diff < 300:  score += 10
    elif sqft_diff < 700: score += 5
    # Semantic similarity (40% of total score)
    from sklearn.metrics.pairwise import cosine_similarity
    import numpy as np
    sem_sim = cosine_similarity(
        np.array(target_emb).reshape(1,-1),
        np.array(candidate_emb).reshape(1,-1)
    )[0][0]
    score += sem_sim * 40
    return round(score, 2)


# Check if recommended price is supported by recent comps (handbook code)
def validate_with_comps(city: str, sqft: int, price: int) -> dict:
    sql = """
        SELECT
          AVG(ClosePrice / NULLIF(LivingArea,0)) AS avg_ppsf,
          COUNT(*) AS comp_count
        FROM california_sold
        WHERE City = %s AND PropertyType = 'Residential'
          AND LivingArea BETWEEN %s AND %s
          AND CloseDate >= DATE_SUB(CURDATE(), INTERVAL 6 MONTH)
    """
    result = query(sql, [city, sqft * 0.8, sqft * 1.2])
    avg_ppsf = result[0]["avg_ppsf"] or 0
    comp_price = avg_ppsf * sqft
    return {
        "comp_price":  round(comp_price),
        "list_price":  price,
        "comp_count":  result[0]["comp_count"],
        # Added to the handbook code: no comps would mean dividing by zero
        "delta_pct":   round((price - comp_price) / comp_price * 100, 1) if comp_price else None
    }


# The listing the user likes, by listing ID or by "address, city" as shown on the cards
def get_target(listing: str) -> dict | None:
    rows = query("""
        SELECT L_ListingID, L_Address, L_City, L_Type_, L_Keyword2, LM_Dec_3, LM_Int2_3,
               YearBuilt, L_SystemPrice, L_Remarks
        FROM rets_property
        WHERE L_ListingID = %s OR CONCAT(L_Address, ', ', L_City) = %s
        LIMIT 1
    """, [listing, listing])
    return rows[0] if rows else None


# Scoring subtracts price and sqft, so listings missing either one are left out
def get_candidates() -> list[dict]:
    return query("""
        SELECT L_ListingID, L_Address, L_City, L_Keyword2, LM_Dec_3, LM_Int2_3,
               L_SystemPrice, DaysOnMarket
        FROM rets_property
        WHERE L_Status = 'Active' AND L_SystemPrice > 0 AND LM_Int2_3 > 0
    """, [])


# Scores every active listing against the target and returns (score, listing), best first
def recommend(target: dict, top_k: int = 5) -> list[tuple[float, dict]]:
    embeddings = dict(load_listing_embeddings())
    target_id = str(target["L_ListingID"])
    target_emb = embeddings.get(target_id)
    if target_emb is None:  # not in the Week 6 index yet
        target_emb = build_listing_embedding(target)

    # Keyed by ID because rets_property has a few duplicate rows
    candidates = {str(row["L_ListingID"]): row for row in get_candidates()}
    scored = [
        (calculate_similarity_score(target, row, target_emb, embeddings[listing_id]), row)
        for listing_id, row in candidates.items()
        if listing_id != target_id and listing_id in embeddings
    ]
    scored.sort(key=lambda x: x[0], reverse=True)

    # A relisted home has a new ID but the same address: skip the target's own address and repeats
    def address(row: dict) -> tuple[str, str]:
        return (str(row["L_Address"]).strip().lower(), str(row["L_City"]).strip().lower())
    seen = {address(target)}
    unique = []
    for score, row in scored:
        if address(row) not in seen:
            seen.add(address(row))
            unique.append((score, row))
    return unique[:top_k]


def format_comps(comps: dict) -> str:
    if comps["delta_pct"] is None:
        return "Price check: no similar-size sales in the last 6 months"
    direction = "above" if comps["delta_pct"] >= 0 else "below"
    return (f"Price check: {abs(comps['delta_pct'])}% {direction} the ${comps['comp_price']:,} "
            f"comp estimate ({comps['comp_count']} sales)")


def format_recommendation(rank: int, score: float, listing: dict, comps: dict) -> str:
    baths = f"{float(listing['LM_Dec_3']):g}" if listing["LM_Dec_3"] is not None else "?"
    return "\n".join([
        f"{rank}. 🏠 *{listing['L_Address']}, {listing['L_City']}*",
        f"💰 ${listing['L_SystemPrice']:,} | 🛏 {or_unknown(listing['L_Keyword2'])}bd/{baths}ba | 📐 {listing['LM_Int2_3']} sqft",
        f"📅 {or_unknown(listing['DaysOnMarket'])} days on market | Match score {score:.1f}/100",
        format_comps(comps),
    ])


def recommendation_report(listing: str) -> str:
    target = get_target(listing)
    if target is None:
        return f"No listing found for {listing}."
    if not target["L_SystemPrice"] or not target["LM_Int2_3"]:
        return "That listing has no price or square footage, so it cannot be compared."

    results = recommend(target)
    if not results:
        return "No similar active listings found."
    lines = [f"Homes similar to {target['L_Address']}, {target['L_City']} (${target['L_SystemPrice']:,}):"]
    for rank, (score, row) in enumerate(results, 1):
        comps = validate_with_comps(row["L_City"], row["LM_Int2_3"], row["L_SystemPrice"])
        lines.append(format_recommendation(rank, score, row, comps))
    return "\n\n".join(lines)


# Run from the terminal: python recommend.py '142 Hedge Bloom, Irvine'
if __name__ == "__main__":
    listing = " ".join(sys.argv[1:]).strip()
    if not listing:
        print("Usage: python recommend.py <listing ID or 'address, city'>")
        sys.exit(1)
    print(recommendation_report(listing))
