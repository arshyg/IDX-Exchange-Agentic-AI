# Week 6 tests. No API key or database needed: embeddings and listing lookups are faked.
import os
import shutil
import sys
import tempfile
from pathlib import Path

import numpy as np

os.environ.setdefault("OPENAI_API_KEY", "test-key-not-used")

SCRIPTS = Path(__file__).resolve().parents[1] / "skills/semantic-search/scripts"
sys.path.insert(0, str(SCRIPTS))

import embed_listings
import semantic

real_get_embedding = semantic.get_embedding


# Each word switches on its own dimension, so shared words mean higher similarity
def fake_embedding(text, model=None):
    vector = np.zeros(semantic.DIM)
    for word in text.lower().replace(".", " ").replace(",", " ").split():
        vector[sum(word.encode()) * 31 % semantic.DIM] += 1
    return vector.tolist()


def row(listing_id, remarks):
    return {"L_ListingID": listing_id, "L_Type_": "Condominium", "L_City": "Pasadena", "L_Keyword2": 3,
            "LM_Dec_3": 2.5, "LM_Int2_3": 1500, "YearBuilt": 1925, "L_SystemPrice": 900000, "L_Remarks": remarks}


def card(listing_id):
    return {"L_ListingID": listing_id, "L_Address": f"{listing_id} Main St", "L_City": "Pasadena", "price": 900000,
            "beds": 3, "baths": 2.5, "sqft": 1500, "DaysOnMarket": 12, "L_Remarks": "Nice home"}


def use_temp_index(folder):
    for module in (semantic, embed_listings):
        module.INDEX_DIR = folder
        module.VECTORS_FILE = folder / "vectors.bin"
        module.IDS_FILE = folder / "ids.txt"


def test_listing_text_uses_handbook_fields():
    captured = []
    semantic.get_embedding = lambda text: captured.append(text) or []
    semantic.build_listing_embedding(row("A", "Lovely craftsman"))
    semantic.get_embedding = fake_embedding
    for expected in ["Condominium in Pasadena, CA.", "3 beds, 2.5 baths.", "1500 sq ft. Built 1925.", "Price: $900,000.", "Lovely craftsman"]:
        assert expected in captured[0], expected


def test_long_text_is_cut_and_newlines_removed():
    captured = {}
    class FakeEmbeddings:
        def create(self, model, input):
            captured["model"], captured["input"] = model, input
            return type("Response", (), {"data": [type("Item", (), {"embedding": [0.0]})()]})
    real_client = semantic.client
    semantic.client = type("FakeClient", (), {"embeddings": FakeEmbeddings()})()
    try:
        real_get_embedding("a\nb " + "x" * 9000)
    finally:
        semantic.client = real_client
    assert captured["model"] == "text-embedding-3-small"
    assert captured["input"].startswith("a b x") and len(captured["input"]) == 8000


def test_duplicate_and_done_ids_are_skipped():
    rows = [row("A", "a"), row("B", "b"), row("B", "b again"), row("C", "c")]
    assert [r["L_ListingID"] for r in embed_listings.select_todo(rows, ["A"])] == ["B", "C"]


def test_search_returns_closest_listing_first():
    rows = [row("POOL", "resort pool cabana palm trees"),
            row("CRAFT", "craftsman mountain views character"),
            row("LOFT", "industrial downtown loft concrete")]
    embed_listings.repair_index()
    embed_listings.embed_and_save(rows)
    ids = semantic.find_similar_listings("craftsman mountain views character", semantic.load_listing_embeddings(), top_k=2)
    assert ids[0] == "CRAFT" and len(ids) == 2


def test_top_5_is_the_default():
    rows = [row(f"EXTRA{i}", f"filler {i}") for i in range(6)]
    embed_listings.embed_and_save(rows)
    assert len(semantic.find_similar_listings("filler", semantic.load_listing_embeddings())) == 5


def test_rerun_embeds_only_new_listings():
    calls = []
    real_build = embed_listings.build_listing_embedding
    embed_listings.build_listing_embedding = lambda r: calls.append(r["L_ListingID"]) or real_build(r)
    try:
        rows = [row("POOL", "x"), row("NEW", "brand new listing")]
        embed_listings.embed_and_save(embed_listings.select_todo(rows, embed_listings.repair_index()))
    finally:
        embed_listings.build_listing_embedding = real_build
    assert calls == ["NEW"]
    listing_embeddings = semantic.load_listing_embeddings()
    assert listing_embeddings[-1][0] == "NEW" and listing_embeddings[-1][1].shape == (semantic.DIM,)


def test_interrupted_write_is_repaired():
    before = semantic.read_ids()
    with open(semantic.VECTORS_FILE, "ab") as f:
        f.write(b"\0" * 100)  # vector written, id never was
    with open(semantic.IDS_FILE, "a") as f:
        f.write("HALF")  # id cut off before its newline
    assert embed_listings.repair_index() == before
    assert semantic.VECTORS_FILE.stat().st_size == len(before) * semantic.DIM * 4
    semantic.load_listing_embeddings()


def test_output_keeps_rank_order_and_handles_missing_fields():
    semantic.find_similar_listings = lambda query, listing_embeddings: ["B", "A"]
    semantic.fetch_active_listings = lambda ids: [card(i) for i in ids]
    output = semantic.semantic_search("anything")
    assert output.index("1. *B Main St") < output.index("2. *A Main St")
    listing = {**card("A"), "price": None, "beds": None, "baths": None, "sqft": None, "DaysOnMarket": None, "L_Remarks": None}
    assert "Price N/A | ?bd/?ba | ? sqft" in semantic.format_match(1, listing)
    assert len(semantic.format_match(1, {**card("A"), "L_Remarks": "y" * 500}).split("\n")[-1]) == 203


if __name__ == "__main__":
    folder = Path(tempfile.mkdtemp())
    use_temp_index(folder)
    semantic.get_embedding = fake_embedding
    tests = [value for name, value in list(globals().items()) if name.startswith("test_")]
    try:
        for test in tests:
            test()
            print(f"ok  {test.__name__}")
    finally:
        shutil.rmtree(folder)
    print(f"{len(tests)} passed")
