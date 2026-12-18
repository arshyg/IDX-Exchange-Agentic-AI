cat > skills/market-stats/SKILL.md <<'EOF'
---
name: market-stats
description: Use for California housing market questions about a city: median and average sold price, price per sqft, days on market, list-to-close ratio, and 12-month price trend.
---

# Market Stats

When the user asks about the housing market in a California city (for example "Is now a good time to buy in San Diego?" or "What's the price per sqft in Pasadena?"), use the `exec` tool to run:

```bash
cd PROJECT_DIR && ~/venv/bin/python skills/market-stats/scripts/market.py '<City>'
```

Rules for `<City>`:
- Use only the city name, letters and spaces only.
- Always wrap it in single quotes.

Summarize the result in a few sentences: median price, days on market, list-to-close ratio, and the 12-month trend. Only use numbers from the output. If no sales were found, say so.

This skill answers market questions. For finding specific homes for sale, use property-search instead.
EOF
sed -i '' "s|PROJECT_DIR|$(pwd)|" skills/market-stats/SKILL.md
cp -R skills/market-stats ~/.openclaw/workspace/skills/
openclaw skills list