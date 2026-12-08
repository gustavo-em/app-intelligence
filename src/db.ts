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
 *     (similaridade: vec_distance_cosine() do sqlite-vec, direto no SQL)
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

import { semAcento } from './termos.ts';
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
  similarity: number;   // cosine (0..1), calculado no SQL com vec_distance_cosine()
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

// (Antes a busca usava KNN por L2 e convertia aqui; hoje o SQL calcula o
// cosseno direto com vec_distance_cosine. Ver similaridades().)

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

type Filtros = {
  minSimilarity?: number; minScore?: number; maxScore?: number; appId?: string; store?: Store;
  appIds?: string[];   // categoria: qualquer um destes apps
};

/** WHERE de metadado: roda ANTES do calculo de similaridade (pre-filter). */
function whereDeFiltros(filters: Filtros): { sql: string; params: (string | number)[] } {
  const partes: string[] = [];
  const params: (string | number)[] = [];
  if (filters.appId) { partes.push('m.app_id = ?'); params.push(filters.appId); }
  if (filters.appIds?.length) {
    partes.push(`m.app_id IN (${filters.appIds.map(() => '?').join(',')})`);
    params.push(...filters.appIds);
  }
  if (filters.store) { partes.push('m.store = ?'); params.push(filters.store); }
  if (filters.minScore !== undefined) { partes.push('m.score >= ?'); params.push(filters.minScore); }
  if (filters.maxScore !== undefined) { partes.push('m.score <= ?'); params.push(filters.maxScore); }
  return { sql: partes.length ? `WHERE ${partes.join(' AND ')}` : '', params };
}

/**
 * Busca EXATA: similaridade de cosseno contra cada chunk que passa no filtro.
 *
 * HISTORICO: comecou como KNN do vec0 (`embedding MATCH ?`) com POST-FILTER:
 * buscava topK * fator, filtrava app/loja/nota em JS, cortava em topK. Com
 * filtro apertado sobrava menos que topK (medido: categoria + nota baixa
 * devolvia 1 review onde havia 3), e o fator foi crescendo (5, 15, 25).
 *
 * Com ~15 mil chunks, varrer tudo custa poucos ms (medido: 2 ms com 1,7 mil),
 * entao trocamos o indice aproximado por scan exato com PRE-FILTER: o WHERE
 * de metadado corta os candidatos antes, e nenhum resultado valido se perde.
 * Na casa das centenas de milhares de vetores isso volta a ser problema, e
 * ai o caminho é um banco com pre-filter no indice (pgvector, Qdrant).
 */
function similaridades(db: DatabaseSync, questionVector: number[], filters: Filtros) {
  const { sql, params } = whereDeFiltros(filters);
  return db.prepare(`
    SELECT m.rowid AS rowid, m.review_id, m.chunk_index, m.text, m.score, m.date, m.app_version,
           m.app_id, m.store, 1 - vec_distance_cosine(c.embedding, ?) AS similarity
    FROM meta m
    JOIN chunks c ON c.rowid = m.rowid
    ${sql}
    ORDER BY similarity DESC
  `).all(toFloat32Bytes(questionVector), ...params) as any[];
}

export function searchByVector(
  db: DatabaseSync,
  questionVector: number[],
  topK: number,
  filters: Filtros & { maxPerApp?: number } = {},
): RetrievedChunk[] {
  const porApp = new Map<string, number>();
  const vistos = new Set<string>();
  const out: RetrievedChunk[] = [];
  for (const row of similaridades(db, questionVector, filters)) {
    if (filters.minSimilarity !== undefined && row.similarity < filters.minSimilarity) break; // ordenado
    if (vistos.has(row.review_id)) continue; // dois chunks do mesmo review: fica o melhor
    // Diversidade: sem app_id, um app barulhento (Tinder) nao ocupa o top-K inteiro.
    const n = porApp.get(row.app_id) ?? 0;
    if (filters.maxPerApp && n >= filters.maxPerApp) continue;
    porApp.set(row.app_id, n + 1);
    vistos.add(row.review_id);
    out.push({
      rowid: Number(row.rowid),
      appId: row.app_id,
      store: row.store,
      reviewId: row.review_id,
      chunkIndex: Number(row.chunk_index),
      text: row.text,
      score: Number(row.score),
      date: row.date,
      appVersion: row.app_version,
      distance: 1 - row.similarity,
      similarity: row.similarity,
    });
    if (out.length >= topK) break;
  }
  return out;
}

/**
 * Quantos reviews de CADA app e loja falam do tema: todo review com algum
 * chunk acima do limite de similaridade conta. É o numero que a busca top-K
 * nao da: "Love8 3, Couple2 2" era so o que coube no top-K, nao o tamanho do
 * problema. O denominador é o total de reviews do app naquela loja.
 */
export function countByTopic(
  db: DatabaseSync, questionVector: number[], minSimilarity: number, filters: Filtros = {},
  termos: RegExp | null = null, // contagem hibrida: ver termos.ts
) {
  const achados = new Map<string, Set<string>>(); // "app|loja" -> review_ids
  for (const row of similaridades(db, questionVector, filters)) {
    if (row.similarity < minSimilarity) break;
    if (termos && !termos.test(semAcento(row.text))) continue;
    const chave = `${row.app_id}|${row.store}`;
    if (!achados.has(chave)) achados.set(chave, new Set());
    achados.get(chave)!.add(row.review_id);
  }
  return statsByApp(db)
    .filter((s) => (!filters.store || s.store === filters.store) &&
      (!filters.appId || s.app_id === filters.appId) &&
      (!filters.appIds?.length || filters.appIds.includes(s.app_id)))
    .map((s) => ({
      appId: s.app_id as string,
      store: s.store as Store,
      total: Number(s.reviews),
      matches: achados.get(`${s.app_id}|${s.store}`)?.size ?? 0,
    }));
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
