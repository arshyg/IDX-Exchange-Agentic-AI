import json
import sys
from pathlib import Path

import numpy as np
from sklearn.metrics.pairwise import cosine_similarity

# Reuse the OpenAI client and embedding function from Week 6
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "semantic-search/scripts"))
from semantic import INDEX_DIR, client, get_embedding

INDEX_FILE = INDEX_DIR / "rag_index.json"  # built by build_index.py


# 1. Chunk documents (handbook code). The overlap keeps sentences that fall on a boundary.
def chunk_text(text: str, chunk_size=600, overlap=100) -> list[str]:
    chunks, start = [], 0
    while start < len(text):
        end = min(start + chunk_size, len(text))
        chunks.append(text[start:end])
        start += chunk_size - overlap
    return chunks


# 2. Index chunks (handbook code)
def index_documents(docs: list[dict]) -> list[dict]:
    indexed = []
    for doc in docs:
        for chunk in chunk_text(doc["content"]):
            indexed.append({
                "source": doc["title"],
                "chunk":  chunk,
                "embedding": get_embedding(chunk)
            })
    return indexed


# 3. Retrieve relevant chunks for a query (handbook code)
def retrieve(query: str, index: list[dict], top_k=4) -> list[dict]:
    q_emb = np.array(get_embedding(query)).reshape(1,-1)
    scored = [
        (doc, cosine_similarity(q_emb, np.array(doc["embedding"]).reshape(1,-1))[0][0])
        for doc in index
    ]
    scored.sort(key=lambda x: x[1], reverse=True)
    return [doc for doc, _ in scored[:top_k]]


# 4. Generate grounded answer (handbook code)
def rag_answer(query: str, index: list[dict]) -> str:
    chunks = retrieve(query, index)
    context = "\n\n".join(c["chunk"] for c in chunks)
    prompt = f"Answer using only the context below:\n\n{context}\n\nQuestion: {query}"
    resp = client.chat.completions.create(
        model="gpt-4o-mini",
        messages=[{"role": "user", "content": prompt}]
    )
    return resp.choices[0].message.content


def load_index() -> list[dict]:
    if not INDEX_FILE.exists():
        sys.exit("No knowledge index found. Build it first: ~/venv/bin/python skills/rag-knowledge/scripts/build_index.py")
    return json.loads(INDEX_FILE.read_text())


# Run from the terminal: python rag.py 'What does DOM mean?'
if __name__ == "__main__":
    question = " ".join(sys.argv[1:]).strip()
    if not question:
        print("Usage: python rag.py <question>")
        sys.exit(1)
    print(rag_answer(question, load_index()))
