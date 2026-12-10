# App Intelligence MCP

An MCP server that turns real App Store and Google Play reviews into answers
for app builders. Ask what users complain about or ask for, and every point
comes back with the review that backs it.

![Asking whether couples apps drain the battery: the model calls the MCP tools, answers with quoted reviews, charts the numbers and shows the raw tool call](docs/demo.gif)

**Live demo:** https://app-intelligence-mcp.onrender.com (desktop Chrome or
Edge; the model runs on your GPU, add `?modelo=3B` for a smaller download).
The free host sleeps after 15 idle minutes, so the first request can take a
minute.

## How it works

```mermaid
flowchart LR
  S[App Store + Google Play] --> C[collect.ts<br/>scrape, clean, redact PII]
  C --> E[embed.ts<br/>chunking + embeddings]
  E --> V[(SQLite + sqlite-vec)]
  V --> M[MCP server<br/>4 read-only tools]
  M -->|stdio / Streamable HTTP| CL[Any MCP client]
  M -->|/public/mcp| W[Web chat<br/>Qwen2.5 in the browser]
```

- **RAG:** reviews are chunked, embedded in-process with a multilingual
  MiniLM model (384 dimensions) and searched by exact cosine similarity with
  SQL pre-filters for app, store and rating.
- **MCP tools:** semantic search for *what* users say, SQL for *how many*.
  Counting stays out of the model.
- **Tool calling in the browser:** the web chat is a hand-written MCP client.
  Qwen2.5 runs on WebGPU via WebLLM, picks the tools, and every citation is
  checked against what the tools returned before it is shown.
- **Evaluated:** a 51-question golden set picks the thresholds (precision@k,
  recall, MRR, nDCG, confusion matrix), plus temperature and faithfulness
  tests for the model.

## Tools

| Tool | Answers |
|---|---|
| `search_reviews` | What users say about a topic, filtered by app, store, category and stars |
| `count_reviews_by_topic` | How many reviews of each app talk about a topic, out of the total |
| `get_app_overview` | Review counts, average rating and share of negative reviews per app and store |
| `get_review_by_id` | The full text of a cited review |

## Use it from your MCP client

Public endpoint: `https://app-intelligence-mcp.onrender.com/public/mcp`
(Streamable HTTP, read-only, no token, 40 requests per minute per IP).

| Client | Setup |
|---|---|
| Claude Code | `claude mcp add --transport http app-intelligence https://app-intelligence-mcp.onrender.com/public/mcp` |
| Claude Desktop / claude.ai | Settings > Connectors > Add custom connector, paste the URL |
| Cursor | `~/.cursor/mcp.json`: `{"mcpServers": {"app-intelligence": {"url": "https://app-intelligence-mcp.onrender.com/public/mcp"}}}` |
| VS Code | `.vscode/mcp.json`: `{"servers": {"app-intelligence": {"type": "http", "url": "https://app-intelligence-mcp.onrender.com/public/mcp"}}}` |

Try: *"Os apps de casal gastam muita bateria?"* or *"Which couples app has
the highest share of negative reviews on the App Store?"* The reviews are in
Brazilian Portuguese; questions and answers can be in English.

Also listed in the [MCP Registry](https://registry.modelcontextprotocol.io) as
`io.github.gustavo-em/app-intelligence`.

## Run locally

Node 25+ (runs TypeScript directly, no build step). The repo ships a built
index, so collecting is optional.

```bash
npm install
node src/collect.ts                  # optional: refresh reviews from both stores
node src/embed.ts                    # optional: rebuild the vector index
MCP_TOKEN=your-secret node src/http.ts   # web chat at http://localhost:8787
npm test                             # evaluation rules
```

`.mcp.json` also registers the server over stdio for local MCP clients.

## More

- [docs/DESIGN.md](docs/DESIGN.md): dataset, design decisions, evaluation
  results and web chat internals
- [FLOW.md](FLOW.md): call order of each entry point
- [evals/](evals): golden set and study scripts

Code comments are in Portuguese: the project doubled as a study log of each
RAG and MCP concept.

## License

MIT for the code. The dataset is a sample of public store reviews; reviewer
names are not stored, and emails, phone numbers and @handles are redacted.
