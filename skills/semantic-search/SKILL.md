---
name: semantic-search
description: Finds active California listings by feel, style or description rather than exact filters, for example "charming craftsman with mountain views and character" or "modern home that feels like a resort". Returns the 5 most similar listings using embeddings of the listing descriptions.
---

# Semantic Search

When the user describes the style, character or feel of a home they want, use the `exec` tool to run:

```bash
~/venv/bin/python {baseDir}/scripts/semantic.py '<description>'
```

Rules for `<description>`:
- Use the user's own words for what they want.
- Keep only letters, digits, spaces, and `$ . , -`. Always wrap it in single quotes.

Send the numbered results as-is, then say in a sentence why they fit, using only what the output says. Do not invent listings or fields.

This skill does not apply exact limits, so results may fall outside a stated city or budget. Say so if they do. For searches by city, budget, beds or property type, use property-search instead.
