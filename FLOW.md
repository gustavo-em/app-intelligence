# FLOW.md — mapa de execucao do App Intelligence

Documento de rastreio. Serve pra voce abrir qualquer arquivo e saber **de onde
aquela funcao foi chamada** e **o que ela chama depois**.

---

## 1. Os arquivos e a responsabilidade de cada um

| Arquivo | Tem entrypoint? | Responsabilidade |
|---|---|---|
| `src/config.ts` | nao | constantes. Importado por todos, nao importa ninguem |
| `src/collect.ts` | **sim** (`main()`) | Google Play + App Store -> `data/reviews.json` |
| `src/db.ts` | nao | biblioteca do banco vetorial. Usado por embed/rag/mcp |
| `src/embed.ts` | **sim** (`main()`) | chunk + embedding -> `data/vectors.db` |
| `src/rag.ts` | **sim** (`main()`) | pergunta -> resposta fundamentada |
| `src/mcp.ts` | **sim** (top-level) | expoe as tools por JSON-RPC/stdio |

Grafo de dependencia (nenhum ciclo):

```
config.ts  <-- collect.ts
           <-- db.ts   <-- embed.ts
           <-- embed.ts
           <-- rag.ts  --> db.ts
           <-- mcp.ts  --> db.ts

collect.ts --(so o tipo CleanReview)--> embed.ts
```

---

## 2. Fluxo de dados entre processos

```
     Google Play                 App Store
          |                           |
          | gplay.app()               | appStore.app({ ratings })
          | gplay.reviews()           | feed RSS (fetch + retries)
          +-------------+-------------+
                        v
    [ node src/collect.ts ]
              |
              |  grava
              v
    data/reviews.json          data/app-meta.json
              |                        |
              |  le                    | (lido por mcp.ts na tool de overview)
              v                        |
    [ node src/embed.ts ] --POST /api/embed--> Ollama                 |
              |                                                        |
              |  grava chunks + vetores                                |
              v                                                        |
    data/vectors.db  (SQLite + sqlite-vec)                             |
         |        |                                                    |
         |        +-------------------------------+                    |
         | le                                     | le                 |
         v                                        v                    |
  [ node src/rag.ts ]                    [ node src/mcp.ts ] <---------+
         |                                        |
         | POST /api/chat                         | JSON-RPC stdio
         v                                        v
      Ollama (qwen3:4b)                     Claude Code
```

Dois consumidores do mesmo banco, e isso é o ponto de arquitetura: `rag.ts` e
`mcp.ts` sao **clientes** da mesma camada (`db.ts`). Trocar o cliente nao mexe
no retrieval.

---

## 3. `node src/collect.ts` — ordem exata de chamadas

```
main()
 |
 1. loadExistingIds()
 |    |-- readFile(data/reviews.json)   (catch -> Map vazia na 1a execucao)
 |    `-- retorna Map<id, CleanReview>  <- base da IDEMPOTENCIA
 |                                         (review antigo sem `store` vira 'play')
 2. loadSnapshots()
 |    `-- le app-meta.json { appId: { title, play?, ios? } }
 |        (converte o formato antigo; coletar uma loja nao apaga a outra)
 |
 3. para cada appId em APP_IDS, para cada loja em STORES:
 |
 |    [play]
 |      |-- fetchPlaySnapshot()  -> gplay.app()           <- verdade de fora
 |      `-- collectPlayReviews(new Coleta(appId, 'play'))
 |            while (!cheia && pagina < MAX_PAGES):
 |              |-- gplay.reviews({ num, sort: NEWEST, nextPaginationToken })
 |              |-- coleta.addBatch(batch.map(fromPlay))
 |              |-- token = res.nextPaginationToken
 |              `-- sleep(SLEEP_MS)
 |            paradas: token nulo | pagina vazia | meta | teto de paginas
 |
 |    [ios]
 |      |-- IOS_IDS[appId]        (sem id -> pula a loja)
 |      |-- fetchIosSnapshot()   -> appStore.app({ id, ratings: true })
 |      `-- collectIosReviews(new Coleta(appId, 'ios'), iosId)
 |            while (!cheia && pagina < 10):
 |              |-- fetchIosPage(pagina)
 |              |     |-- pagina 1 SEM `page=` na URL (com ele a Apple devolve vazio)
 |              |     `-- ate IOS_RETRIES tentativas com ?cb=aleatorio
 |              |         (o feed alterna entre vazio e cheio na mesma URL)
 |              |-- coleta.addBatch(entries.map(fromIos))
 |              `-- sleep(SLEEP_MS)
 |            paradas: pagina incompleta (<50) | 2 vazias seguidas | meta | 10 paginas
 |
 |    Coleta.addBatch()  (comum as duas lojas, meta POR APP E POR LOJA)
 |      |-- collected.has(id)?  -> pula          (dedup; ids do iOS com prefixo 'ios-')
 |      |-- cleanReview(raw, appId, store)
 |      |     |-- normalizeText()   colapsa espacos
 |      |     |-- redactPII()       email/telefone/@handle -> marcador
 |      |     `-- calcula charCount, wordCount, isUseful
 |      `-- collected.set(id, clean)
 |
 4. curadoria: poda apps fora de APP_IDS (nunca poda por loja)
 5. saveSnapshots()    -> grava app-meta.json
 6. saveReviews()      -> ordena por data desc, grava reviews.json
 7. printReport()      -> por app e loja: amostra vs histograma global
```

**Rodar duas vezes nao duplica** porque o passo 2 alimenta o passo 3.

---

## 4. `node src/embed.ts` — ordem exata de chamadas

```
main()                                              embed.ts
 |
 1. loadReviews()                 -> JSON.parse(data/reviews.json)
 |
 2. buildChunks(reviews)
 |    para cada review:
 |      |-- if (!r.isUseful) -> IGNORA              ("muito bom" fora do indice)
 |      `-- chunkText(r.text)                        <== O CHUNKING
 |            |-- se wordCount <= CHUNK_SIZE -> [texto]        (caso comum)
 |            `-- senao: janela deslizante, step = CHUNK_SIZE - CHUNK_OVERLAP
 |    cada chunk sai com reviewId + chunkIndex       <- base da CITACAO
 |
 3. embedTexts(['sonda de dimensao'])
 |    `-- POST /api/embed -> descobre dim em runtime (nunca hardcode)
 |
 4. openDb()                       db.ts  -> DatabaseSync + sqliteVec.load()
 5. initSchema(db, dim, model)     db.ts  -> cria chunks(vec0) + meta + embed_info
 |                                           e RECUSA mistura de modelos
 6. loadIndexedKeys(db)            db.ts  -> Set<"reviewId#chunkIndex">
 |    `-- filtra pending = chunks que ainda nao estao no banco  <- INCREMENTAL
 |
 7. loop de lotes de EMBED_BATCH (32):
 |    |-- embedTexts(lote)         -> POST /api/embed com array (batch)
 |    |-- confere vectors.length === batch.length
 |    `-- insertChunks(db, rows)   db.ts
 |          |-- BEGIN
 |          |-- por linha: insVec.run(rowid, toFloat32Bytes(vec))
 |          |              insMeta.run(rowid, ...metadados)
 |          `-- COMMIT                       (1 fsync em vez de N)
 |
 8. stats(db) -> imprime | closeDb(db)
```

**Trace do rowid:** `insertChunks` le `MAX(rowid)` de `meta` e incrementa. O
**mesmo** rowid vai pras duas tabelas. Se divergirem, o JOIN da busca liga o
vetor de um chunk ao texto de outro — bug silencioso.

---

## 5. `node src/rag.ts "pergunta"` — os 7 passos do RAG

```
main()                                              rag.ts
 |
 1. parseArgs()               -> pergunta + --k / --max-score / --retrieval-only
 |
 2. embedQuery(question)      -> POST /api/embed      (vetor da PERGUNTA)
 |                               mesmo modelo dos chunks, obrigatoriamente
 |
 3. openDb() + searchByVector(db, questionVector, k, { minSimilarity, minScore, maxScore })
 |    db.ts:
 |      |-- toFloat32Bytes(questionVector)                       array JS -> bytes float32
 |      |-- SQL: WITH knn AS (SELECT rowid, distance FROM chunks
 |      |                     WHERE embedding MATCH ? ORDER BY distance LIMIT ?)
 |      |        SELECT ... FROM knn JOIN meta ...
 |      |   (a CTE é obrigatoria: com JOIN direto o vec0 recusa o LIMIT)
 |      |-- l2DistanceToCosine(distance)   cos = 1 - L2²/2   (valido pois norma = 1)
 |      |-- POST-FILTER por nota (over-fetch 5x quando ha filtro)
 |      `-- filtra por MIN_SIMILARITY e corta em k
 |
 4. printRetrieved()               -> mostra similaridade de cada chunk (calibracao)
 |
 |  >>> SE hits.length === 0: responde "sem informacao suficiente" e PARA.
 |      Nenhuma chamada de LLM. Economiza token e mata hallucination na raiz.
 |
 5. buildContext(hits)        -> "[1] (nota 5/5, versao X, data)\n texto..."
 |                               numeracao = rastreabilidade da citacao
 |
 6. buildMessages(q, ctx)     -> system prompt com as 4 defesas:
 |                               grounding | recusa | citacao | anti-injection
 |
 7. callChat(messages)        -> POST /api/chat (stream:false, think:false, temp 0.1)
 |                               limpa <think>...</think> se vier
 |
 8. imprime resposta + lista de review_id usados + contagem de tokens
```

---

## 6. `node src/mcp.ts` — ciclo do protocolo

### Boot (uma vez, quando o host sobe o processo)

```
[top-level do modulo]                               mcp.ts
 |-- openDb()                     banco aberto e mantido aberto
 |-- new McpServer({ name, version })
 |-- registerTool('search_reviews',    { description, inputSchema: z.object }, handler)
 |-- registerTool('get_app_overview',  { ... }, handler)
 |-- registerTool('get_review_by_id',  { ... }, handler)
 |-- console.error(...)           log SEMPRE em stderr: stdout é do protocolo
 `-- server.connect(new StdioServerTransport())
```

### Runtime (por mensagem JSON-RPC)

```
Claude Code                         mcp.ts
   |  initialize (protocolVersion, capabilities)   ->
   |                                               <-  capabilities: { tools }
   |  notifications/initialized                    ->
   |  tools/list                                   ->
   |                                               <-  3 tools + JSON Schemas
   |  tools/call { name, arguments }               ->
   |                                                   handler da tool:
   |                                                     search_reviews
   |                                                       |-- embedQuery()
   |                                                       `-- searchByVector()
   |                                                     get_app_overview
   |                                                       |-- SQL GROUP BY score
   |                                                       `-- le app-meta.json
   |                                                     get_review_by_id
   |                                                       `-- SELECT ... WHERE id
   |                                               <-  { content: [{type:'text'}] }
```

**Quem executa a funcao:** o host/LLM apenas **pede** (`tools/call`). O codigo
que roda é o seu, no seu processo, com os seus limites. O modelo nunca executa
nada — ele emite uma intencao estruturada.

---

## 7. Onde cada conceito do roadmap mora no codigo

| Conceito | Arquivo | O que olhar |
|---|---|---|
| Paginacao de fonte nao oficial | `collect.ts` | `collectPlayReviews()` (token), `collectIosReviews()` (numero + retries) |
| Adaptador por fonte | `collect.ts` | `fromPlay()`, `fromIos()` -> `RawReview` |
| Normalizacao / PII | `collect.ts` | `normalizeText()`, `redactPII()` |
| Amostra vs relevancia | `collect.ts`, `mcp.ts` | `isUseful`, aviso em `get_app_overview` |
| Chunking + overlap | `embed.ts` | `chunkText()` |
| Batch de embeddings | `embed.ts` | `embedTexts()`, `EMBED_BATCH` |
| Indexacao incremental | `embed.ts` + `db.ts` | `loadIndexedKeys()`, `chunkKey()` |
| Versionamento de modelo | `db.ts` | tabela `embed_info` e o throw |
| Cosine vs L2 | `db.ts` | `l2DistanceToCosine()` |
| Bind de vetor | `db.ts` | `toFloat32Bytes()` |
| Top-K | `db.ts` / `config.ts` | `searchByVector`, `TOP_K` |
| Similarity threshold | `config.ts` / `rag.ts` | `MIN_SIMILARITY` |
| Pre-filter vs post-filter | `db.ts` | `overFetch` em `searchByVector()` |
| Context injection | `rag.ts` | `buildContext()` |
| Grounding e recusa | `rag.ts` | `buildMessages()`, regras 1 e 3 |
| Prompt injection | `rag.ts` / `mcp.ts` | regra 4; tools read-only |
| Controle de tokens | `rag.ts` | `TOP_K`, `prompt_eval_count` |
| Insufficient context | `rag.ts` | `if (hits.length === 0)` |
| Tool description como prompt | `mcp.ts` | descricao de `search_reviews` |
| Deterministico vs gerado | `mcp.ts` | `get_app_overview` |
| JSON-RPC / stdio | `mcp.ts` | `StdioServerTransport`, log em stderr |

---

## 8. Como rodar, na ordem

```bash
ollama serve                 # em outro terminal, deixa rodando
node src/collect.ts          # 1. coleta (Play + App Store) -> data/reviews.json
node src/embed.ts            # 2. indexa  -> data/vectors.db
node src/rag.ts "o que os usuarios reclamam?" --retrieval-only   # 3. so busca
node src/rag.ts "o que os usuarios reclamam?"                    # 4. RAG completo
```

MCP: o servidor ja esta em `.mcp.json`. Abra uma sessao do Claude Code nesta
pasta, aprove o servidor, e use `/mcp` pra conferir. Depois peca em linguagem
natural — o Claude escolhe a tool.

Reindexar do zero (trocar modelo de embedding, por exemplo):

```bash
rm data/vectors.db && node src/embed.ts
```

---

# 9. Arquivos novos (deploy + agente)

## src/embeddings.ts — a camada de embedding, agora unica

Substituiu as chamadas ao Ollama. O modelo roda DENTRO do processo Node
(transformers.js + onnxruntime), porque host gratuito nao roda Ollama.

```
embed.ts  -> embedTexts(lote)      (indexacao)
rag.ts    -> embedQuery(pergunta)  (consulta)
mcp.ts    -> embedQuery(query)     (tool)
http.ts   -> warmUp()              (boot, antes de escutar)
```

Modelo: `Xenova/paraphrase-multilingual-MiniLM-L12-v2`, 384 dimensoes, pesos q8.
Trocou o mpnet de 768 dimensoes do Ollama: perdeu qualidade (pt/en 0.7417 ->
0.6384), ganhou caber em 512MB de RAM.

## src/mcp.ts — virou fabrica

Antes: registrava as tools e conectava stdio no nivel do modulo.
Agora: `buildMcpServer()` devolve o server montado, e o stdio so conecta sob
guard de entrypoint. Dois transportes consomem a MESMA fabrica.

## src/http.ts — o mesmo MCP por Streamable HTTP

```
[boot]  createMcpHandler(fabrica) -> warmUp() -> createServer().listen(PORT)

[request]  onRequest()
             |-- rotaDeSaude()     GET /health, fora do protocolo
             |-- autorizar()       Bearer token
             |-- toWebRequest()    IncomingMessage do Node -> Request web
             |-- handler.fetch()   o SDK resolve o JSON-RPC aqui
             |-- enviarResposta()  Response web -> ServerResponse do Node
```

## src/agent.ts — MODULO 8, o agent loop

```
main()
  1. conectar()            StdioMcpClient (default) ou HttpMcpClient (MCP_URL)
       |-- initialize + notifications/initialized
  2. client.listTools()    tools/list              <== DESCOBERTA
  3. paraFormatoOllama()   JSON Schema -> tool do Ollama  <== CONVERSAO
  4. agentLoop()           ate AGENT_MAX_ITERATIONS
       |-- chamarOllama()        POST /api/chat com `tools`
       |-- sem tool_calls   ->   resposta final, SAI
       |-- validarArgumentos()   descarta campo fora do schema
       |-- comTimeout(callTool)  tools/call com teto de tempo
       |-- empilha role:'tool' e volta ao modelo
  5. client.close()
```

Diferenca de rag.ts: o rag.ts é workflow deterministico (passos fixos que EU
decidi); o agent.ts deixa o MODELO escolher quais tools chamar e quantas vezes.

## Como rodar, em ordem

```
node src/collect.ts                      # Google Play + App Store -> data/reviews.json
STORES=ios node src/collect.ts           # so uma loja, sem apagar a outra
node src/embed.ts                        # reviews.json -> data/vectors.db
node src/rag.ts "pergunta"               # RAG deterministico
node src/mcp.ts                          # MCP por stdio (Claude Code local)
MCP_TOKEN=x node src/http.ts             # MCP por HTTP (Render, Android)
node src/agent.ts "pergunta"             # agente, descobrindo tools pelo MCP
```

Reindexar do zero (obrigatorio ao trocar de modelo de embedding):

```
rm data/vectors.db && node src/embed.ts
```

---

# 10. App Store (2026-12-08)

- `store` ('play' | 'ios') em `CleanReview`, em `meta` (coluna nova) e em
  `RetrievedChunk`. O `app_id` continua sendo o pacote da Play nas duas lojas;
  o id numerico da Apple fica em `IOS_IDS` (`config.ts`).
- `initSchema()` faz `ALTER TABLE meta ADD COLUMN store ... DEFAULT 'play'` em
  indice antigo: as linhas que ja existiam eram todas da Play, entao nao precisa
  reindexar.
- `search_reviews` aceita `store`; `get_app_overview` agrupa por app e loja;
  `get_review_by_id` mostra a loja.
- `searchByVector()`: app + loja juntos usam overFetchFactor 25 (1/16 do corpus).
