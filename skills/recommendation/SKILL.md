---
name: recommendation
description: Finds the 5 active California listings most similar to one the user likes, for example "show me homes like the first one" or "anything similar to 142 Hedge Bloom?". Checks each price against recent sold comps.
---

# Recommendation

When the user likes a specific listing and wants similar ones, use the `exec` tool to run:

```bash
~/venv/bin/python {baseDir}/scripts/recommend.py '<address, city>'
```

- `<address, city>`: copy it exactly from the listing card, for example `142 Hedge Bloom, Irvine`. A listing ID also works. Always wrap it in single quotes.
- If the user says "the first one" or "that one", use the matching card from your last reply. If it is unclear which listing they mean, ask.

Send the numbered results as-is. The price check compares the list price with the average price per sqft of similar-size homes sold in that city in the last 6 months. It is an estimate, not an appraisal. Do not invent listings or numbers.
