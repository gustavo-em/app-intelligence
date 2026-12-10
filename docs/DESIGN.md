# Design notes

The decisions behind App Intelligence MCP, with the measurements that drove them. Back to the [README](../README.md).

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

[`evals/`](../evals) holds 51 test questions with an answer key, and three ways to
use them:

```bash
npm test                 # rules that must hold (filters, off-topic, counts), node:test
npm run eval             # similarity thresholds, writes evals/RESULTADOS-similaridade.md
```

and [`evals/llm-runner.js`](../evals/llm-runner.js), pasted into the web chat's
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
[`evals/RESULTADOS-similaridade.md`](../evals/RESULTADOS-similaridade.md).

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

Per answer: [`evals/RESULTADOS-llm.md`](../evals/RESULTADOS-llm.md).

### Study track

[`evals/estudo/`](../evals/estudo/ESTUDO.md) has seven small evals, one concept each,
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
![Charts under an answer: where the topic appeared per store, and the share of negative reviews in the dataset](web-chat-charts.jpg)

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

