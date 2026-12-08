/**
 * db.ts — MODULO 4 (versao minima): o banco vetorial.
 *
 * Este arquivo NAO tem entrypoint. É uma biblioteca usada por embed.ts,
 * rag.ts e mcp.ts.
 *
 * ===========================================================================
 * QUEM CHAMA O QUE
 * ===========================================================================
 *   embed.ts  -> openDb() -> initSchema() -> insertChunks() -> closeDb()
 *   rag.ts    -> openDb() -> searchByVector() -> closeDb()
 *   mcp.ts    -> openDb() (uma vez, fica aberto) -> searchByVector() por chamada
 *
 *   helpers internos:
 *     toFloat32Bytes()      usado por insertChunks() e searchByVector()
 *     l2DistanceToCosine()  usado por searchByVector()
 * ===========================================================================
 *
 * POR QUE sqlite-vec E NAO pgvector/Qdrant:
 *   - pgvector exige Postgres rodando: servidor, Docker, migrations, operacao.
 *   - Qdrant exige container.
 *   - sqlite-vec é uma EXTENSAO carregada num arquivo .db local, e o modulo
 *     node:sqlite ja vem embutido no Node 25. Zero infraestrutura.
 *   - Mesmo conceito dos outros: tabela de vetores + busca KNN por distancia.
 *   Resposta de entrevista: "escolhi embedded porque o dataset é de milhares,
 *   nao de milhoes; pgvector entra quando eu precisar de concorrencia, replicas
 *   e durabilidade de servidor — nao antes."
 */

import { DatabaseSync } from 'node:sqlite';
import * as sqliteVec from 'sqlite-vec';
import { DB_PATH, type Store } from './config.ts';

export interface ChunkRow {
  reviewId: string;
  chunkIndex: number;
  text: string;
  score: number;
  date: string;
  appVersion: string | null;
  appId: string;
  store: Store;
  embedding: number[];
}

export interface RetrievedChunk {
  rowid: number;
  appId: string;
  store: Store;
  reviewId: string;
  chunkIndex: number;
  text: string;
  score: number;        // nota 1..5 do review
  date: string;
  appVersion: string | null;
  distance: number;     // distancia L2 que o sqlite-vec devolveu
  similarity: number;   // cosine derivado da L2 (0..1) — ver l2DistanceToCosine()
}

// ---------------------------------------------------------------------------
// HELPERS
// ---------------------------------------------------------------------------

/**
 * sqlite-vec nao aceita array de JS: quer BYTES de float32 little-endian.
 * Float32Array cria o buffer; Uint8Array expoe esse mesmo buffer como bytes.
 * Nao ha copia de dados, é a mesma memoria vista de outro jeito.
 */
function toFloat32Bytes(vec: number[]): Uint8Array {
  return new Uint8Array(new Float32Array(vec).buffer);
}

/**
 * Converte distancia L2 em similaridade cosine.
 *
 * A MATEMATICA (pergunta provavel de entrevista):
 *   Para vetores de norma 1:  |a-b|² = |a|² + |b|² - 2·a·b = 2 - 2·cos
 *   Logo:  cos = 1 - L2²/2
 *
 * O Ollama ja devolve vetores normalizados (medimos: norma = 1.0000), entao a
 * identidade vale e o RANKING por L2 é IDENTICO ao ranking por cosine.
 * Resultado: ganhamos busca por cosine sem configurar metrica no indice.
 *
 * Se trocar de modelo de embedding, CONFIRA a norma antes de confiar nisso.
 */
function l2DistanceToCosine(distance: number): number {
  return 1 - (distance * distance) / 2;
}

// ---------------------------------------------------------------------------
// ABERTURA / SCHEMA
// ---------------------------------------------------------------------------

/**
 * Abre o banco e carrega a extensao vetorial.
 * `allowExtension: true` é obrigatorio — sem ele o load() falha.
 */
export function openDb(path: string = DB_PATH): DatabaseSync {
  const db = new DatabaseSync(path, { allowExtension: true });
  sqliteVec.load(db);
  return db;
}

export function closeDb(db: DatabaseSync): void {
  db.close();
}

/**
 * Cria o schema. DUAS tabelas, ligadas por rowid:
 *
 *   chunks (virtual, vec0) -> guarda SO o vetor, com o indice de busca
 *   meta   (tabela normal) -> guarda texto e metadados
 *
 * POR QUE SEPARAR: a virtual table é otimizada pra KNN, nao pra scan de texto.
 * Busca = KNN em chunks, depois JOIN em meta pelo rowid. É o mesmo desenho do
 * pgvector (coluna vetor + colunas normais), so que explicito.
 *
 * A DIMENSAO é parametro, nunca hardcode. Trocar de modelo muda a dimensao e
 * um insert com tamanho errado falha de formas confusas.
 */
export function initSchema(db: DatabaseSync, dimensions: number, model: string): void {
  db.exec(`
    CREATE VIRTUAL TABLE IF NOT EXISTS chunks USING vec0(embedding float[${dimensions}]);

    CREATE TABLE IF NOT EXISTS meta (
      rowid       INTEGER PRIMARY KEY,
      review_id   TEXT    NOT NULL,
      chunk_index INTEGER NOT NULL,
      text        TEXT    NOT NULL,
      score       INTEGER,
      date        TEXT,
      app_version TEXT,
      app_id      TEXT,
      store       TEXT NOT NULL DEFAULT 'play'
    );

    -- Garante idempotencia: o mesmo chunk do mesmo review nao entra duas vezes.
    CREATE UNIQUE INDEX IF NOT EXISTS idx_meta_chunk
      ON meta(review_id, chunk_index);

    -- Registro de qual modelo gerou os vetores que estao aqui.
    -- Sem isso voce mistura vetores de modelos diferentes no mesmo indice,
    -- que é silencioso e destroi a busca (Modulo 10: versionamento de modelo).
    CREATE TABLE IF NOT EXISTS embed_info (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      model TEXT NOT NULL,
      dim   INTEGER NOT NULL
    );
  `);

  // MIGRACAO: indice criado antes da App Store nao tem a coluna `store`.
  // Tudo que existia era da Play, entao o DEFAULT 'play' é o valor verdadeiro
  // pras linhas antigas. Sem isso, teria que reindexar o corpus inteiro.
  const cols = db.prepare('PRAGMA table_info(meta)').all() as any[];
  if (!cols.some((col) => col.name === 'store')) {
    db.exec(`ALTER TABLE meta ADD COLUMN store TEXT NOT NULL DEFAULT 'play'`);
  }

  const existing = db.prepare('SELECT model, dim FROM embed_info WHERE id = 1').get() as any;
  if (!existing) {
    db.prepare('INSERT INTO embed_info (id, model, dim) VALUES (1, ?, ?)').run(model, dimensions);
  } else if (existing.model !== model || existing.dim !== dimensions) {
    throw new Error(
      `Banco foi construido com ${existing.model} (dim ${existing.dim}), ` +
      `mas agora o modelo é ${model} (dim ${dimensions}). ` +
      `Vetores de modelos diferentes NAO sao comparaveis. Apague ${DB_PATH} e reindexe.`,
    );
  }
}

/** Ids de chunks ja indexados — base da indexacao incremental do embed.ts. */
export function loadIndexedKeys(db: DatabaseSync): Set<string> {
  const rows = db.prepare('SELECT review_id, chunk_index FROM meta').all() as any[];
  return new Set(rows.map((row) => `${row.review_id}#${row.chunk_index}`));
}

// ---------------------------------------------------------------------------
// ESCRITA
// ---------------------------------------------------------------------------

/**
 * Insere chunks dentro de UMA transacao.
 *
 * POR QUE TRANSACAO: sem ela, o SQLite faz fsync por insert. 300 inserts
 * viram 300 escritas em disco. Com transacao, uma. Diferenca de ordem de
 * grandeza no tempo.
 *
 * As duas tabelas tem que receber o MESMO rowid, senao o JOIN da busca liga
 * vetor de um chunk ao texto de outro — bug silencioso e devastador.
 */
export function insertChunks(db: DatabaseSync, rows: ChunkRow[]): number {
  const insertVector = db.prepare('INSERT INTO chunks(rowid, embedding) VALUES (?, ?)');
  const insertMetaRow = db.prepare(`
    INSERT INTO meta (rowid, review_id, chunk_index, text, score, date, app_version, app_id, store)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const nextRowId = db.prepare('SELECT COALESCE(MAX(rowid), 0) AS m FROM meta').get() as any;

  let rowid = Number(nextRowId.m);
  let inserted = 0;

  db.exec('BEGIN');
  try {
    for (const row of rows) {
      rowid++;
      insertVector.run(BigInt(rowid), toFloat32Bytes(row.embedding));
      insertMetaRow.run(
        BigInt(rowid), row.reviewId, row.chunkIndex, row.text,
        row.score, row.date, row.appVersion, row.appId, row.store,
      );
      inserted++;
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return inserted;
}

// ---------------------------------------------------------------------------
// BUSCA
// ---------------------------------------------------------------------------

/**
 * Busca KNN: os topK chunks mais proximos do vetor da pergunta.
 *
 * `embedding MATCH ?` é a sintaxe do sqlite-vec que dispara o indice vetorial.
 * `ORDER BY distance LIMIT ?` define o top-K.
 *
 * SOBRE FILTRO DE METADADO (pre-filter vs post-filter):
 *   O caminho honesto num indice vetorial é PRE-FILTRAR (reduzir o candidato
 *   antes do KNN), mas vec0 nao aceita WHERE arbitrario de tabela externa.
 *   Entao aqui fazemos POST-FILTER: buscamos topK * overFetchFactor, filtramos em JS,
 *   cortamos em topK.
 *   Custo: se o filtro é muito restritivo, pode sobrar menos de topK resultado.
 *   É o trade-off classico, e é exatamente o motivo pelo qual pgvector/Qdrant
 *   existem — eles fazem pre-filter de verdade.
 */
export function searchByVector(
  db: DatabaseSync,
  questionVector: number[],
  topK: number,
  filters: {
    minSimilarity?: number; minScore?: number; maxScore?: number; appId?: string; store?: Store;
    appIds?: string[];   // categoria: qualquer um destes apps
  } = {},
): RetrievedChunk[] {
  // Quanto mais restritivo o filtro, mais candidatos precisamos buscar antes
  // de filtrar. Filtrar por UM app entre 8 exige buscar bem mais fundo.
  // Filtrar por UM app entre 8, nas duas lojas, ja exige buscar fundo; app E
  // loja juntos cortam pra 1/16 do corpus.
  const hasMetadataFilter =
    filters.minScore || filters.maxScore || filters.appId || filters.store || filters.appIds;
  // Categoria + nota baixa corta muito: os apps de casais tem poucos reviews
  // negativos. Medido: fator 5 devolvia 1 review onde havia 3 validos.
  const overFetchFactor =
    filters.appId && filters.store ? 25 : filters.appId || filters.appIds ? 15 : hasMetadataFilter ? 5 : 1;

  // GOTCHA REAL do sqlite-vec: o LIMIT precisa estar na MESMA consulta do
  // `MATCH`, sem JOIN no meio. Com JOIN direto o motor nao reconhece o limite
  // e devolve: "A LIMIT or 'k = ?' constraint is required on vec0 knn queries."
  // Solucao: KNN isolado numa CTE, JOIN depois. A CTE é o retrieval; o JOIN é
  // so hidratacao de metadado.
  const rows = db.prepare(`
    WITH knn AS (
      SELECT rowid, distance
      FROM chunks
      WHERE embedding MATCH ?
      ORDER BY distance
      LIMIT ?
    )
    SELECT knn.rowid AS rowid, knn.distance AS distance,
           m.review_id, m.chunk_index, m.text, m.score, m.date, m.app_version, m.app_id, m.store
    FROM knn
    JOIN meta m ON m.rowid = knn.rowid
    ORDER BY knn.distance
  `).all(toFloat32Bytes(questionVector), BigInt(topK * overFetchFactor)) as any[];

  let retrieved: RetrievedChunk[] = rows.map((row) => ({
    rowid: Number(row.rowid),
    appId: row.app_id,
    store: row.store,
    reviewId: row.review_id,
    chunkIndex: Number(row.chunk_index),
    text: row.text,
    score: Number(row.score),
    date: row.date,
    appVersion: row.app_version,
    distance: row.distance,
    similarity: l2DistanceToCosine(row.distance),
  }));

  if (filters.appId) retrieved = retrieved.filter((chunk) => chunk.appId === filters.appId);
  if (filters.store) retrieved = retrieved.filter((chunk) => chunk.store === filters.store);
  if (filters.appIds) retrieved = retrieved.filter((chunk) => filters.appIds!.includes(chunk.appId));
  if (filters.minScore !== undefined) retrieved = retrieved.filter((chunk) => chunk.score >= filters.minScore!);
  if (filters.maxScore !== undefined) retrieved = retrieved.filter((chunk) => chunk.score <= filters.maxScore!);
  if (filters.minSimilarity !== undefined) {
    retrieved = retrieved.filter((chunk) => chunk.similarity >= filters.minSimilarity!);
  }

  return retrieved.slice(0, topK);
}

/** Contagem de reviews e notas POR APP E POR LOJA — base das perguntas comparativas. */
export function statsByApp(db: DatabaseSync) {
  return db.prepare(`
    SELECT app_id, store,
           COUNT(DISTINCT review_id) AS reviews,
           ROUND(AVG(score), 2)      AS avg_score,
           SUM(score <= 2)           AS negative_count,
           SUM(score >= 4)           AS positive_count
    FROM (SELECT DISTINCT review_id, app_id, store, score FROM meta)
    GROUP BY app_id, store
    ORDER BY app_id, store
  `).all() as any[];
}

/** Contagens pro log e pra tool de overview do MCP. */
export function indexStats(db: DatabaseSync) {
  const chunks = db.prepare('SELECT COUNT(*) AS n FROM meta').get() as any;
  const reviews = db.prepare('SELECT COUNT(DISTINCT review_id) AS n FROM meta').get() as any;
  const info = db.prepare('SELECT model, dim FROM embed_info WHERE id = 1').get() as any;
  return {
    chunks: Number(chunks.n),
    reviews: Number(reviews.n),
    model: info?.model ?? null,
    dimensions: info?.dim ?? null,
  };
}
