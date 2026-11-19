import argparse
import sys

import numpy as np

from semantic import DIM, IDS_FILE, INDEX_DIR, VECTORS_FILE, build_listing_embedding, engine, read_ids


def fetch_rows() -> list[dict]:
    query = """
        SELECT L_ListingID, L_Type_, L_City, L_Keyword2, LM_Dec_3, LM_Int2_3,
               YearBuilt, L_SystemPrice, L_Remarks
        FROM rets_property
        WHERE L_Status = 'Active'
        ORDER BY L_ListingID
    """
    with engine.connect() as conn:
        return [dict(row) for row in conn.exec_driver_sql(query).mappings().all()]


# Drops anything an interrupted run left half-written, so the two files line up again
def repair_index() -> list[str]:
    ids = read_ids()
    INDEX_DIR.mkdir(exist_ok=True)
    if IDS_FILE.exists():
        IDS_FILE.write_text("".join(f"{i}\n" for i in ids))
    if VECTORS_FILE.exists():
        expected = len(ids) * DIM * 4
        if VECTORS_FILE.stat().st_size < expected:
            sys.exit("Embeddings are corrupt (fewer vectors than ids). Delete .embeddings/ and rebuild.")
        with open(VECTORS_FILE, "r+b") as f:
            f.truncate(expected)
    return ids


# Listings not embedded yet, one row per id (rets_property has a few duplicate ids)
def select_todo(rows: list[dict], done: list[str]) -> list[dict]:
    seen = set(done)
    todo = []
    for row in rows:
        listing_id = str(row["L_ListingID"])
        if listing_id not in seen:
            seen.add(listing_id)
            todo.append(row)
    return todo


# Vectors go first and ids second, so an id on disk always has its vector
def embed_and_save(todo: list[dict]) -> None:
    with open(VECTORS_FILE, "ab") as vectors_out, open(IDS_FILE, "a") as ids_out:
        for count, row in enumerate(todo, 1):
            vector = np.array(build_listing_embedding(row), dtype=np.float32)
            vectors_out.write(vector.tobytes())
            vectors_out.flush()
            ids_out.write(f"{row['L_ListingID']}\n")
            ids_out.flush()
            if count % 100 == 0 or count == len(todo):
                print(f"Embedded {count}/{len(todo)}", flush=True)


def main():
    parser = argparse.ArgumentParser(description="Embed active listings. Safe to re-run: only embeds what is missing.")
    parser.add_argument("--limit", type=int, help="embed at most this many listings (for a cheap trial)")
    args = parser.parse_args()

    done = repair_index()
    todo = select_todo(fetch_rows(), done)[:args.limit]
    print(f"Already embedded: {len(done)}. To embed: {len(todo)}.")
    embed_and_save(todo)
    print(f"Done. {len(read_ids())} listings in {INDEX_DIR}")


if __name__ == "__main__":
    main()
