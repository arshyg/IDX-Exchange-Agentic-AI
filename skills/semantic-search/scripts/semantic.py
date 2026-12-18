import json
import os
import sys
from pathlib import Path

import numpy as np
from dotenv import load_dotenv
from openai import OpenAI
from sklearn.metrics.pairwise import cosine_similarity
from sqlalchemy import create_engine
from sqlalchemy.engine import URL

# resolve() follows the ~/.openclaw/workspace/skills symlink back to the repo
ROOT = Path(__file__).resolve().parents[3]
load_dotenv(ROOT / ".env")

engine = create_engine(URL.create(
    "mysql+mysqlconnector",
    username=os.getenv("MYSQL_USER"),
    password=os.getenv("MYSQL_PASSWORD"),
    host=os.getenv("MYSQL_HOST"),
    database=os.getenv("MYSQL_DATABASE"),
))

client = OpenAI()

DIM = 1536

# Built by embed_listings.py. Row N of vectors.bin belongs to line N of ids.txt.
INDEX_DIR = ROOT / ".embeddings"
VECTORS_FILE = INDEX_DIR / "vectors.bin"
IDS_FILE = INDEX_DIR / "ids.txt"


# Embedding generation (handbook code)
def get_embedding(text: str, model="text-embedding-3-small") -> list[float]:
    text = text.replace("\n", " ").strip()[:8000]  # max token safety
    response = client.embeddings.create(model=model, input=text)
    return response.data[0].embedding


# Build embedding for a listing (handbook code)
def build_listing_embedding(row: dict) -> list[float]:
    text = f"""
        {row["L_Type_"]} in {row["L_City"]}, CA.
        {row["L_Keyword2"]} beds, {row["LM_Dec_3"]} baths.
        {row["LM_Int2_3"]} sq ft. Built {row["YearBuilt"]}.
        Price: ${row["L_SystemPrice"]:,}.
        {row.get("L_Remarks", "")}
    """.strip()
    return get_embedding(text)


# Cosine similarity search (handbook code)
def find_similar_listings(
    query: str,
    listing_embeddings: list[tuple[str, list[float]]],
    top_k: int = 5
) -> list[str]:
    """Return top_k listing IDs most similar to the query."""
    query_vec = np.array(get_embedding(query)).reshape(1, -1)
    scores = []
    for listing_id, emb in listing_embeddings:
        sim = cosine_similarity(query_vec, np.array(emb).reshape(1, -1))[0][0]
        scores.append((listing_id, float(sim)))
    scores.sort(key=lambda x: x[1], reverse=True)
    return [lid for lid, _ in scores[:top_k]]


# Ids of fully written rows. Text after the last newline is an interrupted write.
def read_ids() -> list[str]:
    if not IDS_FILE.exists():
        return []
    return IDS_FILE.read_text().split("\n")[:-1]


def load_listing_embeddings() -> list[tuple[str, np.ndarray]]:
    ids = read_ids()
    if not ids:
        sys.exit("No embeddings found. Build them first: ~/venv/bin/python skills/semantic-search/scripts/embed_listings.py")
    vectors = np.memmap(VECTORS_FILE, dtype=np.float32, mode="r")
    return list(zip(ids, vectors[:len(ids) * DIM].reshape(-1, DIM)))


# Full listing details for the matched ids, best match first
def fetch_active_listings(listing_ids: list[str]) -> list[dict]:
    placeholders = ", ".join(["%s"] * len(listing_ids))
    query = f"""
        SELECT
          L_ListingID, L_Address, L_City,
          L_SystemPrice AS price, L_Keyword2 AS beds, LM_Dec_3 AS baths,
          LM_Int2_3 AS sqft, DaysOnMarket, PhotoCount, L_Remarks
        FROM rets_property
        WHERE L_Status = 'Active' AND L_ListingID IN ({placeholders})
    """
    with engine.connect() as conn:
        rows = conn.exec_driver_sql(query, tuple(listing_ids)).mappings().all()
    by_id = {row["L_ListingID"]: dict(row) for row in rows}
    return [by_id[i] for i in listing_ids if i in by_id]


def or_unknown(value) -> str:
    return "?" if value is None or value == "" else str(value)


def format_match(rank: int, listing: dict) -> str:
    price = f"${listing['price']:,}" if listing["price"] else "Price N/A"
    baths = f"{float(listing['baths']):g}" if listing["baths"] is not None else "?"
    remarks = " ".join((listing["L_Remarks"] or "").split())
    snippet = remarks[:200] + "..." if len(remarks) > 200 else remarks
    lines = [
        f"{rank}. *{listing['L_Address']}, {listing['L_City']}*",
        f"{price} | {or_unknown(listing['beds'])}bd/{baths}ba | {or_unknown(listing['sqft'])} sqft",
        f"{or_unknown(listing['DaysOnMarket'])} days on market",
    ]
    if snippet:
        lines.append(snippet)
    return "\n".join(lines)


def semantic_search(query: str) -> str:
    listing_ids = find_similar_listings(query, load_listing_embeddings())
    listings = fetch_active_listings(listing_ids)
    if not listings:
        return "No active listings found."
    return "\n\n".join(format_match(i, listing) for i, listing in enumerate(listings, 1))


# Run from the terminal: python semantic.py 'charming craftsman with mountain views'
# --json prints the listing rows instead, for the orchestrator (it saves them so "similar homes" can follow)
if __name__ == "__main__":
    as_json = "--json" in sys.argv[1:]
    query = " ".join(a for a in sys.argv[1:] if a != "--json").strip()
    if not query:
        print("Usage: python semantic.py <description> [--json]")
        sys.exit(1)
    if as_json:
        print(json.dumps(fetch_active_listings(find_similar_listings(query, load_listing_embeddings())), default=str))
    else:
        print(semantic_search(query))
