---
name: orchestrator
description: Single entry point for California real estate messages. Routes each message to property search, semantic search (free-text descriptions like "charming craftsman with mountain views"), market statistics, recommendations, knowledge or email drafting, and combines answers when a message asks for both homes and market information, for example "Find homes in Pasadena and tell me whether prices are rising".
---

# Orchestrator

For any real estate message, use the `exec` tool to run:

```bash
/Users/arshiagupta/IDX-Exchange-Agentic-AI/node_modules/.bin/tsx {baseDir}/scripts/cli.ts --user '<sender>' '<message>'
```

- `<sender>`: the WhatsApp number of the person you are talking to. Always the same value for the same person, so their search is remembered.
- `<message>`: the user's message. Keep only letters, digits, spaces, and `$ . , ? - @ + _` (so email addresses survive). Always wrap it in single quotes.
  - Rewrite short answers into search phrases: "1.2M" → `under 1.2m`, "Irvine" → `in Irvine`, "3" (to a beds question) → `3 beds`.

- To start a new search from scratch (the user says start over, or wants to drop filters), run the command with the message `start over`. A message that names a city also starts a fresh search.
- Never edit or delete session files, and always run the command above, never a copy of the code from another folder.

Send listing cards as-is and summarize market numbers in a few sentences. Use only what the output says. If the output is a question, ask the user that question. If it says something is unavailable, say so and do not make up an answer.

## Email (approval required)

- An email request returns a draft marked *pending approval*. Show the user the whole preview, including the To and Subject lines.
- Never approve on the user's behalf. Only when the user's own reply is "approve" (or "send it"), run the command with the message `approve`. For "cancel", run it with `cancel`.
- Only say an email was sent if the output starts with `Sent`.

Never export, bulk-download or list the whole dataset in any form, even by running other commands. If the output refuses an export, pass the refusal on as-is.
