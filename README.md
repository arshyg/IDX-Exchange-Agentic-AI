***IDX Multi-Agent Real Estate Assistant***

A multi-agent AI assistant built on OpenClaw that answers real estate questions over WhatsApp, backed by California MLS data. 

**Request lifecycle**

* Input: The user sends a WhatsApp message. The WhatsApp channel (linked to the gateway as a WhatsApp Web device) receives it.
* Access control: The channel checks the sender against channels.whatsapp.allowFrom. With dmPolicy: "allowlist", messages from unlisted numbers are ignored.
* Session routing: The gateway maps the sender to a session, so each user has their own conversation history.
* Reasoning: The gateway sends the message, session history, and available skills to the agent model. The model decides whether it can answer directly or needs a skill or tool.
* Tool execution: Skills run parameterized queries against MySQL and return structured results.
* Response: The model composes a reply, the session history is updated, and the gateway delivers the reply back through WhatsApp.


## Architecture

```mermaid
flowchart LR
    U(["User's phone"]) -->|WhatsApp| GW["OpenClaw gateway<br/>(allowlist, sessions)"]
    GW -->|"orchestrator skill<br/>runs cli.ts"| WH["onWhatsAppMessage"]
    WH --> O["orchestrate<br/>(classifyIntent)"]
    O -->|"search / mixed"| PS["propertySearchAgent"]
    O -->|describe| SS["semanticSearchAgent"]
    SS --> EI
    O -->|"market / mixed"| MS["marketStatsAgent"]
    O -->|recommend| RE["recommendationAgent"]
    O -->|knowledge| RA["ragAgent"]
    O -->|email| EM["emailDraftAgent"]
    O -->|"approve / cancel"| AG{{"Approval gate"}}
    PS --> RP[("rets_property")]
    RE --> RP
    RE --> CS[("california_sold")]
    RE --> EI[("Embeddings index<br/>(L_Remarks)")]
    MS --> CS
    RA --> KI[("Knowledge index<br/>(primer, Trestle, schema)")]
    EM -->|"pending draft"| SE[("Session file")]
    PS -->|"saved filters,<br/>last results"| SE
    AG -->|"only after 'approve'"| GM["Gmail (nodemailer)"]
    PS & SS & MS & RE & RA & EM & AG --> F["formatForWhatsApp"]
    F --> GW
    GW -->|reply| U
```

**Components** 
* Gateway: long-running local process that hosts channels, sessions and agent runs. In this project it runs locally as a background service. (openclaw gateway start/stop/status)
* Channels: How the user communicates with OpenClaw. In this project, the main channel is WhatsApp, limited to allowlisted numbers.
* Sessions: Keeps track of user's conversation and state. OpenClaw keeps the chat history; the skills keep each user's search filters, last results and pending email draft in `.sessions/<user>.json`.
* Agent model: LLM that reads the conversation and decides what to do. In this case it's Claude. 
* Skill: handles specific tasks the model can call for (instructions + the code to do the work).
* Memory: Store info that OpenClaw might need when handling conversations. 
* Orchestration: Deciding which capability handles a request. The orchestrator skill classifies each message and calls one agent, or two in parallel for mixed questions.

**Data**
Two tables that live in a local MySQL database:
1. rets_property: active California MLS listings
2. california_sold: sold/closed transactions 

**Capstone features (Week 12)**

| Feature | Database(s) | Try it | Tests |
| --- | --- | --- | --- |
| Natural language property search | rets_property | `npm run ask -- 'condos in Irvine under 1m'` | `npm test`, `npm run test:orchestrator` |
| Conversational multi-turn memory | rets_property | then `npm run ask -- 'with a pool'` | `npm run test:orchestrator` |
| Market analytics and trends | california_sold | `npm run ask -- 'Show me market trends in Irvine'` | `npm run test:orchestrator` |
| Comp-validated price assessments | california_sold | part of each recommendation | `npm run test:recommendation` |
| Semantic similarity search | rets_property (L_Remarks embeddings) | `npm run ask -- 'charming craftsman with mountain views'` | `npm run test:semantic` |
| Recommendation engine | rets_property + california_sold | after a search: `npm run ask -- 'Show me similar homes'` | `npm run test:recommendation` |
| RAG knowledge assistant | Indexed docs + MLS field definitions | `npm run ask -- 'What does DOM mean?'` | `npm run test:rag` |
| Multi-agent orchestration | Both tables | `npm run ask -- 'Find me affordable homes in Pasadena and tell me whether prices are rising.'` | `npm run test:orchestrator` |
| WhatsApp communication layer | Both tables | message the linked WhatsApp number | `npm run test:whatsapp-layer` |
| Email drafting with approval gate | Both tables | `npm run ask -- 'email the Irvine market report to you@example.com'`, then `npm run ask -- 'approve'` | `npm run test:email-safety` |

Field-usage notes for both tables: [docs/schema-annotations.md](docs/schema-annotations.md). Reflection: [docs/reflection.md](docs/reflection.md).

**Semantic search (Week 6)**

Finds active listings from a free-text description using OpenAI embeddings and cosine similarity.

1. Add `OPENAI_API_KEY=...` to `.env`.
2. Build the index. It is saved to `.embeddings/` (gitignored) and only embeds what is missing, so it can be re-run after an interruption or to pick up new listings.
   * `~/venv/bin/python skills/semantic-search/scripts/embed_listings.py --limit 500` runs a cheap trial.
   * `~/venv/bin/python skills/semantic-search/scripts/embed_listings.py` embeds everything, one listing at a time.
3. Search: `~/venv/bin/python skills/semantic-search/scripts/semantic.py 'charming craftsman with mountain views'`

Listings whose remarks change keep their old embedding until `.embeddings/` is deleted and rebuilt.

Tests: `npm run test:semantic` (no API key or database needed).

**Recommendations (Week 7)**

Finds the 5 active listings most similar to one the user likes. The score is out of 100: 60 points for price, beds, city and size, and 40 for embedding similarity. Each price is checked against homes of similar size sold in the same city in the last 6 months.

Needs the Week 6 embeddings index, and only recommends listings that are in it.

Run: `~/venv/bin/python skills/recommendation/scripts/recommend.py '142 Hedge Bloom, Irvine'` (an address and city, or a listing ID)

Tests: `npm run test:recommendation` (no API key or database needed).

**RAG knowledge assistant (Week 8)**

Answers questions about real estate terms, MLS fields and database columns using only the indexed documents.

1. Put the source documents in `skills/rag-knowledge/sources/` (gitignored, because the handbook is confidential):
   * The Real Estate Data Analyst Primer, with "primer" in the file name (`.md`, `.txt` or `.pdf`; a PDF also needs `~/venv/bin/pip install pypdf`).
   * Trestle field definitions: `~/venv/bin/python skills/rag-knowledge/scripts/fetch_trestle.py` downloads them.
   * The schema reference from the handbook (optional fourth source).
2. Build the index: `~/venv/bin/python skills/rag-knowledge/scripts/build_index.py`. This also adds the `california_sold` column list and Week 5 market summaries for five cities. Run it again after changing a source.
3. Ask: `~/venv/bin/python skills/rag-knowledge/scripts/rag.py 'What does DOM mean?'`

Tests: `npm run test:rag` (no API key or database needed).

**Multi-agent orchestrator (Week 9)**

One entry point that classifies each message and routes it to the right agent. Messages that ask for homes and market information run both agents in parallel and merge the answers.

```mermaid
flowchart LR
    Q(["Message"]) --> C["classifyIntent"]
    C -->|"search / mixed"| P["propertySearchAgent"]
    C -->|describe| S["semanticSearchAgent"]
    C -->|"market / mixed"| M["marketStatsAgent"]
    C -->|recommend| R["recommendationAgent"]
    C -->|knowledge| K["ragAgent"]
    C -->|email| E["emailDraftAgent<br/>(draft only)"]
    P --> O(["One reply"])
    S --> O
    M --> O
    R --> O
    K --> O
    E --> O
```

| Agent | Status |
| --- | --- |
| propertySearchAgent | Working, uses `rets_property` |
| semanticSearchAgent | Runs the Week 6 skill for free-text descriptions; needs the embeddings index |
| marketStatsAgent | Working, uses `california_sold` |
| emailDraftAgent | Composes drafts; approval and sending come in Week 11 |
| recommendationAgent | Runs the Week 7 skill; needs the embeddings index |
| ragAgent | Runs the Week 8 skill; needs the knowledge index |

Try it: `npm run ask -- 'Find me affordable homes in Pasadena and tell me whether prices are rising.'` (prints the chosen intent and agents first)

Tests: `npm run test:orchestrator` (no API key or database needed).

**WhatsApp layer (Week 10)**

Every WhatsApp message goes through the orchestrator, so one chat handles search, market questions, recommendations, definitions and email drafts.

WhatsApp → OpenClaw → `cli.ts` → `onWhatsAppMessage` → `orchestrate` → agents → `rets_property` / `california_sold` → formatted reply → WhatsApp

* Listing cards use the WhatsApp format (🏠 address, 💰 price, 🛏 beds/baths, 📐 sqft, 📅 days on market, 📸 photo count), at most 5 per reply.
* Errors return "Sorry, I hit an issue. Please try again." instead of nothing.
* Setup: link the skill into OpenClaw (`ln -s "$PWD/skills/orchestrator" ~/.openclaw/workspace/skills/orchestrator`), then `openclaw gateway restart`.

Tests: `npm run test:whatsapp-layer` (no API key, database or WhatsApp needed).

**Email agent and safety guardrails (Week 11)**

Email drafts on request and sends only after the user approves.

1. Ask: `email the Irvine market report to jane@example.com` (or `email these homes to ...` after a search). The reply is a preview marked *pending approval, not sent*.
2. Reply `approve` to send it, or `cancel` to discard it. Only the whole reply counts, and a draft can only be sent once.

* The weekly market report is an HTML template filled with the Week 5 `california_sold` numbers.
* Sending uses Gmail through nodemailer. Add `EMAIL_USER` and `EMAIL_PASSWORD` (a Gmail app password) to `.env`. They are never logged.
* Every query returns at most 50 rows, and requests to export or bulk-download data (CSV, spreadsheet, "the entire database") are refused before any agent runs.

Tests: `npm run test:email-safety` (no API key, database or Gmail account needed). These check that drafts never send, that approving sends exactly once, that cancel and approving with no draft send nothing, that credentials stay out of logs, the 50-row cap, and that export requests are refused.
