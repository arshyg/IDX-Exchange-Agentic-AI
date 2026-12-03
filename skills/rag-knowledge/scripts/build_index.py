import json
import sys
from pathlib import Path

from rag import INDEX_DIR, INDEX_FILE, index_documents
from semantic import engine

SKILLS = Path(__file__).resolve().parents[2]
SOURCES_DIR = SKILLS / "rag-knowledge/sources"

sys.path.insert(0, str(SKILLS / "market-stats/scripts"))
from market import market_report

# Cities whose Week 5 market summaries are indexed
CITIES = ["Irvine", "Pasadena", "San Diego", "Los Angeles", "Riverside"]


def read_file(path: Path) -> str:
    if path.suffix.lower() == ".pdf":
        from pypdf import PdfReader  # only needed for PDFs: ~/venv/bin/pip install pypdf
        return "\n".join(page.extract_text() for page in PdfReader(path).pages)
    return path.read_text()


# The primer, Trestle documentation and handbook schema saved in sources/
def load_files() -> list[dict]:
    paths = sorted(p for p in SOURCES_DIR.glob("*") if p.suffix.lower() in {".md", ".txt", ".pdf"})
    return [{"title": path.stem, "content": read_file(path)} for path in paths]


# The exact column names in each table. One document per 20 columns, so every chunk names its table.
def load_table_columns(table: str) -> list[dict]:
    sql = """
        SELECT COLUMN_NAME FROM information_schema.columns
        WHERE table_schema = DATABASE() AND table_name = %s
        ORDER BY ordinal_position
    """
    with engine.connect() as conn:
        columns = [row[0] for row in conn.exec_driver_sql(sql, (table,))]
    return [{
        "title": f"{table} columns",
        "content": f"Columns in {table} ({start + 1} to {min(start + 20, len(columns))} of {len(columns)}): "
                   + ", ".join(columns[start:start + 20]),
    } for start in range(0, len(columns), 20)]


def load_market_summaries() -> list[dict]:
    return [{"title": f"{city} market summary", "content": market_report(city)} for city in CITIES]


def main():
    files = load_files()
    names = " ".join(doc["title"].lower() for doc in files)
    for required in ["primer", "trestle"]:
        if required not in names:
            print(f"WARNING: no {required} document in {SOURCES_DIR}. Answers that depend on it will be missing.")

    docs = files + load_table_columns("california_sold") + load_market_summaries()
    print(f"Indexing {len(docs)} documents...")
    index = index_documents(docs)
    INDEX_DIR.mkdir(exist_ok=True)
    INDEX_FILE.write_text(json.dumps(index))
    print(f"Done. {len(index)} chunks in {INDEX_FILE}")


if __name__ == "__main__":
    main()
