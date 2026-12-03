***IDX Multi-Agent Real Estate Assistant***

A multi-agent AI assistant built on OpenClaw that answers real estate questions over WhatsApp, backed by California MLS data. 

**Request lifecycle**

* Input: The user sends a WhatsApp message. The WhatsApp channel (linked to the gateway as a WhatsApp Web device) receives it.
* Access control: The channel checks the sender against channels.whatsapp.allowFrom. With dmPolicy: "allowlist", messages from unlisted numbers are ignored.
* Session routing: The gateway maps the sender to a session, so each user has their own conversation history.
* Reasoning: The gateway sends the message, session history, and available skills to the agent model. The model decides whether it can answer directly or needs a skill or tool.
* Tool execution: Skills run parameterized queries against MySQL and return structured results.
* Response: The model composes a reply, the session history is updated, and the gateway delivers the reply back through WhatsApp.


**Architecture Workflow Diagram**
## Architecture

```mermaid
flowchart LR
    U(["User's phone"]) -->|WhatsApp message| WA["WhatsApp channel"]
    WA -->|"allowlist check"| GW["OpenClaw Gateway<br/>(local process)"]
    GW --> S["Session<br/>(conversation history)"]
    S --> M["Agent model<br/>(Claude via claude-cli)"]
    M -->|"picks skill by<br/>SKILL.md description"| SK["Skill<br/>(property-search, ...)"]
    SK -->|"exec tool runs<br/>script"| SC["Script<br/>(parse-query.ts)"]
    SC -->|"parameterized SQL<br/>(Week 3+)"| DB[("MySQL: idx_exchange<br/>rets_property · california_sold")]
    DB --> SC
    SC -->|"JSON result"| M
    M -->|"reply"| S
    S --> GW
    GW --> WA
    WA -->|"formatted reply"| U
```


**Components** 
* Gateway: long-running local process that hosts channels, sessions and agent runs. In this project it runs locally as a background service. (openclaw gateway start/stop/status)
* Channels: How the user communicates with OpenClaw. In this project, the main channel is Whatsapp. ()
* Sessions: Keeps track of user's conversation and state. ()
* Agent model: LLM that reads the conversation and decides what to do. In this case it's Claude. 
* Skill: handles specific tasks the model can call for (instructions + the code to do the work).
* Memory: Store info that OpenClaw might need when handling conversations. 
* Orchestration: Deciding which capability handles a request. 

**Data**
Two tables that live in a local MySQL database:
1. rets_property: active California MLS listings
2. california_sold: sold/closed transactions 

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
