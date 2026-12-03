---
name: rag-knowledge
description: Answers questions about real estate terms, MLS field definitions and database columns from indexed documents, for example "What does DOM mean?", "What columns are in california_sold?" or "What is a list-to-close ratio?".
---

# RAG Knowledge

When the user asks what a real estate term, MLS field or database column means, use the `exec` tool to run:

```bash
~/venv/bin/python {baseDir}/scripts/rag.py '<question>'
```

- `<question>`: the user's question. Keep only letters, digits, spaces, and `_ , . ? -`. Always wrap it in single quotes.

Send the answer as-is. Do not add facts from your own knowledge. If the answer says the context does not cover it, tell the user the documents do not include it.

For current market numbers in a city, use market-stats instead.
