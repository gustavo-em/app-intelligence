# App Intelligence MCP

An MCP server that turns real Google Play and App Store reviews into market
intelligence for app builders. Connect it to Claude (or any MCP client) and ask
in plain language what users complain about, what they ask for, and how
competitors compare, with every claim backed by a review you can open.

```
You:     What do users complain about regarding subscriptions, on iPhone vs Android?
Claude:  -> search_reviews(query="subscription charges and refunds", store="ios", max_score=2)
         -> search_reviews(query="subscription charges and refunds", store="play", max_score=2)
         -> get_app_overview()
         "On the App Store, Bumble users report paying and still seeing no profiles
          (review ios-14822888277). On Google Play, Tinder users report being asked
          to pay again 3 days into a subscription (review d18a53f9-...)..."
```

## What it does

1. **Collects** the most recent reviews of a set of competing apps from both
   stores, in one language and country (pt-BR by default).
2. **Cleans** them: whitespace normalization, redaction of emails, phone numbers
   and @handles typed by users, and a usefulness flag for one-word reviews.
3. **Indexes** them as vectors in a local SQLite file (`sqlite-vec`), using a
   multilingual embedding model that runs inside the Node process.
4. **Serves** four tools over MCP, both locally (stdio) and remotely
   (Streamable HTTP with a bearer token).
5. **Ships a web chat** where the language model runs in the visitor's browser
   (WebLLM on WebGPU) and calls the same MCP server. No LLM runs on the server,
   so a question costs nothing to host.

**Live:** https://app-intelligence-mcp.onrender.com (free tier: the first
request after 15 idle minutes takes up to a minute to wake the server).

![Web chat answering which complaints Bumble users have on iPhone, each point backed by a quoted App Store review](docs/web-chat-answer.jpg)

## Try it

### In the browser

Open https://app-intelligence-mcp.onrender.com in a desktop Chrome or Edge. The
page checks the computer, loads a model onto its GPU and answers from the MCP
server. Add `?modelo=3B` to the URL for a smaller download (~2.4 GB instead of
~5 GB).

### From your own MCP client

The server is public at `https://app-intelligence-mcp.onrender.com/public/mcp`
(Streamable HTTP, read-only, no token, 40 requests per minute per IP).

| Client | How to add it |
|---|---|
| Claude Code | `claude mcp add --transport http app-intelligence https://app-intelligence-mcp.onrender.com/public/mcp` |
| Claude Desktop / claude.ai | Settings > Connectors > Add custom connector, paste the URL |
| Cursor | `~/.cursor/mcp.json`: `{"mcpServers": {"app-intelligence": {"url": "https://app-intelligence-mcp.onrender.com/public/mcp"}}}` |
| VS Code | `.vscode/mcp.json`: `{"servers": {"app-intelligence": {"type": "http", "url": "https://app-intelligence-mcp.onrender.com/public/mcp"}}}` |

Then ask, for example:

- *Do que os usuários do Bumble mais reclamam no iPhone?*
- *Compare the complaints about subscriptions between Tinder and Bumble.*
- *Which app has the highest share of negative reviews on the App Store?*
- *What features do users ask for in couples apps?*

The reviews are in Brazilian Portuguese and the tool descriptions are written
in Portuguese, but any client model can ask and answer in English.

## Tools

| Tool | What it answers | How |
|---|---|---|
| `search_reviews` | *What* users talk about: complaints, feature requests, bugs | Semantic search with filters for app, store (`play` / `ios`) and star rating, plus a similarity threshold |
| `get_app_overview` | *How much*: review counts, average rating, negative vs positive, per app and per store, next to each store's global rating | Deterministic SQL, no model involved |
| `count_reviews_by_topic` | *How big* a topic is per app and store: how many reviews talk about it, out of how many | Similarity over the whole dataset plus a keyword check, counted in code |
| `get_review_by_id` | The full text of a cited review | Exact lookup, so every citation can be verified |

### `search_reviews` parameters

| Parameter | Type | Meaning |
|---|---|---|
| `query` | string, required | What to look for, in natural language. Phrased like a user's review works best ("o app trava quando abro o chat") |
| `app_id` | enum, optional | One app (Google Play package name, used as the id for both stores) |
| `categoria` | `casais` \| `namoro`, optional | Couples apps or dating apps |
| `store` | `play` \| `ios`, optional | One store |
| `max_score` / `min_score` | 1-5, optional | Star filter: `max_score: 2` for complaints, `min_score: 4` for praise |
| `top_k` | 1-30, optional | How many reviews to return (default 8) |

Each result line carries the app, store, similarity, stars, date and
`review_id`, followed by the review text. Results below a similarity of 0.50
are dropped, so an empty result means "the reviews don't talk about this".

`get_app_overview` takes no parameters and returns, per app and per store,
the review count, average rating, negative and positive counts with
percentages, a ranking of negative share per store, and each store's global
rating. `get_review_by_id` takes a `review_id` and returns the full review.

The split between semantic and deterministic tools is the core design choice.
A language model that counts the 8 reviews it retrieved and reports that as a
total is confidently wrong; counting belongs in SQL, and the tool descriptions
tell the model which tool to use for which kind of question.

## Architecture

```mermaid
flowchart LR
  GP[Google Play] -->|google-play-scraper| C[collect.ts]
  AS[App Store RSS feed] -->|fetch + retries| C
  C --> R[(reviews.json<br/>app-meta.json)]
  R --> E[embed.ts<br/>chunking + embeddings]
  E --> V[(vectors.db<br/>SQLite + sqlite-vec)]
  V --> M[mcp.ts<br/>4 tools]
  M -->|stdio| CC[Claude Code, local]
  M --> H[http.ts<br/>Streamable HTTP + bearer token]
  H -->|HTTPS| RC[Remote MCP clients]
  M --> A[agent.ts<br/>hand-written agent loop]
  H -->|/public/mcp, rate limited| W[Web chat<br/>Qwen2.5 in the browser via WebLLM]
```

| File | Role |
|---|---|
| `src/collect.ts` | Scrapes both stores, cleans reviews, records each app's global rating histogram |
| `src/embed.ts` | Chunks reviews and indexes them incrementally |
| `src/embeddings.ts` | Embedding model (`paraphrase-multilingual-MiniLM-L12-v2`, q8, 384 dimensions) via transformers.js |
| `src/db.ts` | Vector store: schema, KNN search, metadata filters, per-app stats |
| `src/mcp.ts` | MCP server and tool definitions (stdio entry point) |
| `src/http.ts` | Same server over Streamable HTTP: `/mcp` (bearer token), `/public/mcp` (rate limited, for the web chat), `/health`, and the static page |
| `web/app.js` | Browser MCP client, WebLLM model loading, and the agent loop with verified citations |
| `src/rag.ts` | Standalone RAG pipeline (retrieve, then answer with a local Ollama model) |
| `src/agent.ts` | Minimal agent loop that discovers the tools over MCP and lets a local model call them |
| `src/config.ts` | Every tunable in one place: apps, stores, top-k, threshold, model |

[`FLOW.md`](FLOW.md) traces the exact call order of each entry point.

## Current dataset

Eight couples and dating apps, Brazilian stores, collected in November and
December 2026:

| App | Google Play | App Store |
|---|---:|---:|
| Bumble | 1,199 | 483 |
| Tinder | 950 | 426 |
| Couple2 | 719 | 51 |
| Love8 | 381 | 49 |
| Between | 199 | 94 |
| Couple Joy | 53 | 33 |
| Everlove | 24 | 3 |
| Candle | 16 | 6 |

4,686 reviews indexed out of 6,632 collected (reviews with fewer than 4 words
are dropped). The first version stopped at 150 per app and store, and a search
returned 2 or 3 reviews per app, too few to compare anything. The collector now
asks for 1,500: Google Play delivers whatever the app has in Portuguese, and the
App Store stops at 500 (the cap of Apple's feed). Small apps simply have few
Portuguese reviews, and the numbers show it rather than hide it.

The sample is skewed on purpose and the server says so: recent reviews lean
negative. Bumble holds 4.70 stars on the App Store, while the recent reviews in
the index average 2.04. `get_app_overview` returns both numbers and tells the
model not to present the local sample as the app's reputation.

## Design decisions

- **Embeddings in-process instead of an embedding API or Ollama.** The free
  hosting tier has 512 MB of RAM. The quantized MiniLM model (~60 MB) fits; the
  better mpnet model (cosine 0.74 vs 0.64 on a pt/en paraphrase pair) does not.
- **SQLite + `sqlite-vec` instead of pgvector or Qdrant.** Thousands of vectors,
  one reader, zero infrastructure. The index ships with the repo (9 MB).
- **Exact search with pre-filtering instead of the approximate index.** The
  first version used `sqlite-vec`'s KNN and filtered app, store and stars
  afterwards, which returned fewer results than asked when the filter was
  tight (measured: 1 review where 3 matched). With about 5,000 vectors, scoring
  every row that passes the filter takes a few milliseconds, so the filter runs
  first and nothing valid is lost. At hundreds of thousands of vectors this
  goes back to a database with filtered ANN (pgvector, Qdrant).
- **Thresholds chosen by an evaluation, not by feel.** Search keeps reviews
  with cosine similarity of at least 0.50 and within 0.20 of the best hit; topic
  counting uses 0.45 plus a keyword check. See [Evaluation](#evaluation).
- **Counting is hybrid.** The multilingual MiniLM model puts any complaint close
  to any other complaint: "o app trava e fecha sozinho" ("the app freezes and
  closes") had 653 reviews above 0.50, including "nobody wants to talk to me".
  A review only counts toward a topic if it is similar *and* shares a word stem
  with the topic. Precision went from 32% to 71% on the evaluation set.
- **Search diversity.** Without an app filter, no app takes more than a third
  of the results, so a comparison doesn't come back as eight Tinder reviews.
- **Read-only tools.** Review text is untrusted input that lands in the model's
  context. If a review contains a prompt injection, the worst it can trigger is
  another search.
- **One canonical app id across stores.** The App Store uses numeric ids, Google
  Play uses package names. Reviews from both are stored under the Play package
  name with a `store` column, so comparing stores is a `GROUP BY`.
- **Workarounds for the App Store feed, measured, not guessed.** Apple's public
  reviews RSS returns an empty feed when `page=1` is in the URL (pages 2 to 10
  work), which breaks `app-store-scraper`'s `reviews()`. The feed is also flaky:
  the same URL alternates between 0 and 50 reviews. The collector requests page
  1 without the parameter and retries each page with a cache-busting query
  string before treating it as empty.
- **Model version guard.** The index records which embedding model built it and
  refuses to mix vectors from a different model.

## Evaluation

[`evals/`](evals) holds 51 test questions with an answer key, and three ways to
use them:

```bash
npm test                 # rules that must hold (filters, off-topic, counts), node:test
npm run eval             # similarity thresholds, writes evals/RESULTADOS-similaridade.md
```

and [`evals/llm-runner.js`](evals/llm-runner.js), pasted into the web chat's
console, runs 12 of the questions through the in-browser model at several
temperatures.

Each question carries the query a user would type, the filters the model should
use, and a regex of what counts as a review *about the topic*. The regex is
hand-written with synonyms the query doesn't contain ("bloqueado" for
"banido"), so it doesn't favor the keyword half of the hybrid count. Five
questions are off-topic (a cake recipe, a car engine) and the right answer is
nothing.

Search, top 8, over the 46 on-topic and 5 off-topic questions:

| Threshold | Precision@8 | On-topic questions with results | Off-topic questions with results |
|---:|---:|---:|---:|
| 0.40 | 59% | 98% | 80% |
| 0.50 | 61% | 98% | 40% |
| 0.50, within 0.20 of best | 65% | 98% | 40% |
| 0.55 | 65% | 96% | 20% |
| 0.70 | 83% | 59% | 0% |

Topic counting, precision of what was counted:

| Threshold | Similarity only | Hybrid (similarity + word stem) |
|---:|---:|---:|
| 0.40 | 27% | 68% |
| 0.45 | 32% | 71% |
| 0.50 | 39% | 74% |
| 0.60 | 57% | 82% |

What the numbers say:

- No single threshold separates on-topic from off-topic. "Meu time perdeu a
  final do campeonato" (a football final) scores 0.525 against a review about
  losing matches; "a localização está errada" (a real Bumble complaint) scores
  0.542. 0.50 keeps the second and lets the first through; the evidence check
  in the client catches what slips.
- Some topics are hard for this embedding model whatever the threshold:
  "golpista pediu dinheiro" (scam asking for money) and "contador de dias de
  namoro" (days-together counter) return reviews about paying and about dating
  in general. A larger multilingual model would help; it doesn't fit the 512 MB
  free tier.
- The answer key is a regex, so recall is underestimated for broad topics. The
  tables are for comparing thresholds with each other, not as absolute scores.

The full per-question breakdown is in
[`evals/RESULTADOS-similaridade.md`](evals/RESULTADOS-similaridade.md).

### Temperature

The same 12 questions through Qwen2.5 3B in the browser at temperature 0, 0.2
and 0.7 (36 answers):

| | 0 | 0.2 | 0.7 |
|---|---:|---:|---:|
| Right `app_id` when the question names an app | 4/5 | 4/5 | 5/5 |
| Number questions answered with the right app | 2/2 | 2/2 | 0/2 |
| Query free of app names | 7/12 | 7/12 | 8/12 |
| Off-topic question not answered from reviews | 1/2 | 1/2 | 1/2 |
| Average seconds per answer | 53 | 63 | 57 |

- 0 and 0.2 behave the same. The web chat uses 0, so the same question gives
  the same answer.
- 0.7 drifts from the tool result: asked which app has the most negative App
  Store reviews, it got the numbers and answered Bumble 70% when Tinder has
  77%.
- What temperature doesn't fix is fixed around the model: the server strips
  app names from the query (the model wrote "Tinder banimento" in a third of
  the searches), the client fills `app_id` when the question names one app,
  and the client warns when the best cited review is below 0.56 similarity
  (the "lost the championship final" question found a review about a game
  crashing).

Per answer: [`evals/RESULTADOS-llm.md`](evals/RESULTADOS-llm.md).

### Study track

[`evals/estudo/`](evals/estudo/ESTUDO.md) has seven small evals, one concept each,
written to learn from (in Portuguese): cosine similarity, retrieval metrics
(precision@k, recall, MRR, nDCG), threshold choice with a confusion matrix, golden-set
regression, robustness to rephrasing, answer faithfulness with planted defects, and an
LLM-as-judge. `npm run estudo` runs them all in about 10 seconds.

## Web chat

The page in `web/` is a second MCP client, written by hand so the protocol is
visible: `initialize`, `tools/list`, then `tools/call` for each step the model
takes. Each answer ends with a one-line summary of the calls it made, which
expands into plain-language steps and, one click further, the raw JSON-RPC
call and result.

- **Model in the browser.** Qwen2.5 (1.5B, 3B or 7B, quantized) runs on the
  visitor's GPU through WebLLM. The page loads the 7B on open; if it doesn't
  fit, it falls back to the 3B, then the 1.5B. It also estimates whether the
  computer is strong enough (WebGPU limits, `shader-f16`, RAM, cores) and
  warns before the download. First visit downloads the weights once; later
  visits load from cache. A computer that looks modest starts on the 3B
  instead. `?modelo=3B` picks a smaller model. While the model writes, the
  text shows as a dimmed draft; citations turn into review quotes only after
  the answer is verified. Needs a desktop Chrome or Edge with WebGPU.
- **Tool calling without native support.** WebLLM only exposes native tools for
  8B Hermes models, so the page writes Qwen2.5's own `<tool_call>` format into
  the prompt and parses it.
- **Small model, deterministic guardrails.** Measured failures of the 3B model
  turned into code, not prompt tweaks: app and store are detected from the
  question text and enforced on the call; arguments are validated against the
  schema the server publishes; percentages and the ranking are computed by
  `get_app_overview` instead of left to the model.
- **Answers only from what the tools returned.** Reviews reach the model as
  numbered sources (`[F1]`, `[F2]`), and it must cite one per point. Citations
  are checked against what the tools actually returned: real ones are replaced
  by the quoted review itself (store, app, stars; click opens the full text),
  anything else is shown struck through as invented.
![Charts under an answer: where the topic appeared per store, and the share of negative reviews in the dataset](docs/web-chat-charts.jpg)

- **Charts from tool data, not from the model.** After the first search that
  finds something, the page itself calls `count_reviews_by_topic` with the same
  query and filters. The model gets that ranking next to the reviews, and
  Chart.js draws it below the answer (share of each app's reviews that talk
  about the topic, per store) next to each app's share of 1-2 star reviews from
  `get_app_overview`. A first answer with no tool call is rejected; if a
  question ends with no source at all, the model's text is discarded and the
  page says the reviews don't cover it.
- **Queries that sound like reviews.** Measured: "o app não funciona direito"
  returns 6 reviews (similarity up to 0.94); "reclamações sobre o app de casal"
  returns none. Empty searches tell the model to rewrite the query in the
  user's voice, and `search_reviews` takes a `categoria` filter (`casais`,
  `namoro`) so a question about couples apps doesn't pull in Tinder.
- **No token in the browser.** The page uses `/public/mcp`, which has no token
  but allows 40 requests per minute per IP. The tools are read-only and the
  corpus is public reviews, so the limit protects the free host's CPU.

## Running locally

Requires Node 25+ (runs TypeScript directly through type stripping, no build
step).

```bash
npm install
node src/collect.ts        # both stores -> data/reviews.json, data/app-meta.json
node src/embed.ts          # data/reviews.json -> data/vectors.db (incremental)
```

The repo already includes a built index, so you can skip straight to the
server. Useful collection options:

```bash
STORES=ios node src/collect.ts                 # one store only, keeps the other
APP_IDS=com.tinder TARGET=300 node src/collect.ts
```

To track other apps, edit `APP_IDS` (Google Play package names) and `IOS_IDS`
(App Store numeric ids) in `src/config.ts`.

### Use it from Claude Code (stdio)

`.mcp.json` registers the server for this folder over stdio. Open Claude Code
here, approve the `app-intelligence` server, and ask a question. No network
needed: the index and the embedding model are local.

### Run it over HTTP (and the web chat)

```bash
MCP_TOKEN=your-secret node src/http.ts       # page at http://localhost:8787
curl localhost:8787/health
claude mcp add --transport http app-intelligence http://localhost:8787/mcp \
  --header "Authorization: Bearer your-secret"
```

## Deploying

- **Render:** `render.yaml` is a blueprint for a free web service. It installs
  production dependencies, downloads the embedding model at build time, and asks
  for `MCP_TOKEN` on creation. The free tier sleeps after 15 minutes without
  traffic; a request to `/health` wakes it.
- **Anywhere else:** the `Dockerfile` bakes the index and the model into the
  image (Fly.io, Cloud Run, Koyeb, a VPS).

Never expose the HTTP server without `MCP_TOKEN`: anyone who finds the URL could
call the tools.

## Limitations

- Scraping relies on unofficial endpoints that can change or throttle without
  notice. Collection runs offline; the server never scrapes.
- The App Store feed caps at 500 reviews per app and country.
- The corpus is a recent-reviews sample in one language and country, not a
  representative sample of each app's users.

## MCP Registry

`server.json` describes the public remote endpoint for the official
[MCP Registry](https://registry.modelcontextprotocol.io) under the name
`io.github.gustavo-em/app-intelligence`. To publish a new version, bump
`version` and run:

```bash
mcp-publisher login github
mcp-publisher publish
```

## Notes

Code comments are in Portuguese: the project doubled as a study log of each
RAG and MCP concept, and the comments record the measurements behind each
decision.

## License

MIT for the code. The dataset is a sample of public store reviews collected
for analysis; reviewer names are not stored, and emails, phone numbers and
@handles in review text are redacted.
