# Reflection

## What I built

A WhatsApp real estate assistant on OpenClaw that answers questions over two California MLS tables (`rets_property` and `california_sold`). One orchestrator routes each message to six agents: property search, semantic search, market stats, recommendations, a RAG knowledge agent, and an email agent with an approval gate.

## What worked

- **Building in layers.** Each week reused the previous one: the Week 2 parser fed the Week 3 SQL, which fed the Week 4 sessions. By Week 9 the orchestrator was mostly wiring together pieces that already existed.
- **Keyword-based routing.** I classified intent with keyword rules instead of another LLM call. Routing is instant and free, and I could test it without an API key.
- **Parallel agents with failure isolation.** Mixed questions run property search and market stats at the same time, and if one agent fails the user still gets the other's answer.
- **Testing with fakes.** Faking the agents and the email sender meant my tests ran without a database, API key or Gmail account, so I could run them constantly.
- **Safety by design.** Approval is the only code path that can send an email, a draft can only be sent once, credentials are never logged, results are capped at 50 rows, and export requests are refused before any agent runs.
- **Comp-validated recommendations.** Scoring 60% on structured features and 40% on description similarity, then checking the price against recent similar-size sales, gave recommendations that are explainable instead of a black box.

## Problems I hit

- **OpenClaw runs each message in a new process,** so the handbook's in-memory session map lost everything between messages. I saved each user's session to a JSON file instead.
- **OpenClaw runs skills through a symlink,** which broke paths to `.env` and the data files until I resolved the real path back to the repo.
- **A filter bug that went unnoticed for weeks.** The pool and view filters searched for `'True'`, but the database stores `'1'`, so "with a pool" never returned anything. I only found it during live WhatsApp testing, because my tests checked the parsed filters but never the values actually in the database.
- **Filters that stuck around.** Sessions only added filters, so a new search inherited old ones. I changed it so naming a city starts a fresh search and added a "start over" command.
- **Gaps in the handbook code.** The routing switch had no path to the email agent, the WhatsApp formatter would have dropped the market half of mixed replies, and the comp check could divide by zero.
- **Messy data.** Duplicate listing IDs (the same home relisted, which showed up as "similar to itself"), DECIMAL columns returned as strings, zero square footage, and field names like `L_Keyword2` that turned out to mean bedrooms.

## What didn't work: the RAG agent

The RAG agent was the weakest part of my demo. I indexed two of the three recommended sources: the Trestle field definitions and my market summaries. The Real Estate Data Analyst Primer was missing, so the only definition of "list-to-close ratio" was a thin Trestle field description. The same question was answered once and then missed 23 minutes later. When it missed, the assistant fell back to general knowledge. It labeled that clearly, but its definition used the original list price, while my market stats use the list price at sale. Grounding only works when the sources actually cover the question, and the model on top has to be told firmly not to fill gaps.

## What I would change

- **Index complete sources** (the primer, plus my own schema notes), and require the assistant to say "not in my documents" instead of answering from general knowledge.
- **Test against the real data earlier.** A few integration tests against the database would have caught the pool filter bug in Week 2 instead of Week 12.
- **Use an LLM classifier as a fallback** when the keyword rules return "unknown", so unusual phrasing still gets routed.
- **Store sessions and drafts in the database** instead of JSON files, and use a vector database instead of flat embedding files, so it scales beyond the 500 listings I indexed.
- **Finish the remaining email types** (new-listing alerts and a recommendation digest) and schedule the weekly report.
- **Commit more often.** I committed once per week. Smaller commits would have made it easier to see when a bug came in.
