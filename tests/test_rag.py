# Week 8 tests. No API key or database needed: embeddings and the chat model are faked.
import os
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace

import numpy as np

os.environ.setdefault("OPENAI_API_KEY", "test-key-not-used")
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "skills/rag-knowledge/scripts"))

import build_index
import fetch_trestle
import rag

DOCS = [
    {"title": "glossary", "content": "DOM mean days on market"},
    {"title": "ratio", "content": "list-to-close ratio is close price divided by list price"},
    {"title": "columns", "content": "columns in california_sold ClosePrice CloseDate"},
    {"title": "pool", "content": "swimming pool heater"},
    {"title": "garage", "content": "garage spaces"},
]


# Each word switches on its own dimension, so shared words mean higher similarity
def fake_embedding(text):
    vector = np.full(1536, 0.001)
    for word in text.lower().replace("?", "").split():
        vector[sum(word.encode()) * 31 % 1536] += 1
    return vector.tolist()


def test_chunks_are_600_characters_with_100_overlap():
    text = "".join(chr(97 + i % 26) for i in range(1200))
    chunks = rag.chunk_text(text)
    assert [len(c) for c in chunks] == [600, 600, 200]
    assert chunks[0][-100:] == chunks[1][:100]


def test_handbook_questions_retrieve_the_right_source():
    index = rag.index_documents(DOCS)
    for question, source in [("What does DOM mean?", "glossary"),
                             ("What columns are in california_sold?", "columns"),
                             ("What is a list-to-close ratio?", "ratio")]:
        results = rag.retrieve(question, index)
        assert results[0]["source"] == source, question
        assert len(results) == 4


def test_answer_prompt_contains_the_context_and_question():
    captured = {}
    def create(model, messages):
        captured.update(model=model, prompt=messages[0]["content"])
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content="Days on market."))])
    rag.client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))
    assert rag.rag_answer("What does DOM mean?", rag.index_documents(DOCS)) == "Days on market."
    assert captured["model"] == "gpt-4o-mini"
    assert captured["prompt"].startswith("Answer using only the context below:")
    assert "DOM mean days on market" in captured["prompt"]
    assert captured["prompt"].endswith("Question: What does DOM mean?")


def test_source_files_are_loaded():
    with tempfile.TemporaryDirectory() as folder:
        build_index.SOURCES_DIR = Path(folder)
        (Path(folder) / "primer.md").write_text("DOM is days on market")
        (Path(folder) / "ignored.png").write_bytes(b"x")
        assert build_index.load_files() == [{"title": "primer", "content": "DOM is days on market"}]


def test_trestle_rows_are_parsed():
    page = '<tr><td><a href="x">DaysOnMarket</a></td><td>\nInt32 </td><td style="a">4</td><td>Days &amp; more.</td></tr>'
    assert fetch_trestle.parse_fields(page) == ["DaysOnMarket (Int32): Days & more."]


if __name__ == "__main__":
    rag.get_embedding = fake_embedding
    tests = [value for name, value in list(globals().items()) if name.startswith("test_")]
    for test in tests:
        test()
        print(f"ok  {test.__name__}")
    print(f"{len(tests)} passed")
