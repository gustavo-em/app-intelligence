/**
 * embed.ts — MODULOS 2 e 3: chunking + embeddings + indexacao.
 *
 * Uso:  node src/embed.ts
 *
 * ===========================================================================
 * ORDEM DE CHAMADAS (rastreie daqui)
 * ===========================================================================
 *   main()
 *     |-- loadReviews()                 -> le data/reviews.json
 *     |-- buildChunks()
 *     |     |-- chunkText()  (por review)   <== o CHUNKING acontece aqui
 *     |-- embedTexts(['sonda'])         -> descobre a DIMENSAO do modelo
 *     |-- db.openDb()
 *     |-- db.initSchema(dimensions, model)
 *     |-- db.loadIndexedKeys()          -> o que ja esta indexado (incremental)
 *     |-- para cada lote de EMBED_BATCH:
 *     |     |-- embedTexts(lote)        -> POST /api/embed
 *     |     |-- vectorNorm()             -> valida a premissa do cosine
 *     |     |-- db.insertChunks()
 *     |-- db.indexStats()
 *     |-- db.closeDb()
 * ===========================================================================
 */

import { readFile } from 'node:fs/promises';
import { embedTexts, vectorNorm } from './embeddings.ts';
import { pathToFileURL } from 'node:url';
import { openDb, closeDb, initSchema, insertChunks, loadIndexedKeys, indexStats } from './db.ts';
import type { ChunkRow } from './db.ts';
import type { CleanReview } from './collect.ts';
import {
  REVIEWS_JSON, EMBED_MODEL, EMBED_BATCH, CHUNK_SIZE, CHUNK_OVERLAP,
} from './config.ts';

// ---------------------------------------------------------------------------
// CHUNKING
// ---------------------------------------------------------------------------

/**
 * Divide um texto em janelas de palavras com sobreposicao.
 *
 * POR QUE CHUNKING EXISTE (pergunta de entrevista):
 *   1. Context window: o LLM tem limite de tokens. Nao cabe o corpus inteiro.
 *   2. Precisao do retrieval: um vetor representa a MEDIA do sentido do texto.
 *      Texto longo com 5 assuntos gera um vetor que nao esta perto de nenhum
 *      dos 5. Chunk menor = vetor mais especifico = retrieval melhor.
 *
 * POR QUE REVIEW É "CHUNK NATURAL":
 *   Um review é uma unidade de sentido completa e curta (media ~10 palavras
 *   no nosso dataset). Cortar isso ao meio nao ganha precisao, so perde
 *   contexto. Por isso quase todo review aqui vira exatamente 1 chunk.
 *
 * A JANELA EXISTE PORQUE reviews longos existem — e porque "por que voce nao
 * chunkou?" é pergunta garantida.
 *
 * POR QUE SOBREPOSICAO (overlapSize):
 *   Sem ela, uma ideia que cai na fronteira entre chunk 1 e 2 fica partida nos
 *   dois e nao é recuperavel por nenhum. O overlapSize repete o fim do anterior no
 *   comeco do seguinte.
 */
export function chunkText(text: string, chunkSize = CHUNK_SIZE, overlapSize = CHUNK_OVERLAP): string[] {
  const words = text.split(' ');
  if (words.length <= chunkSize) return [text];   // caso comum: 1 chunk

  const chunks: string[] = [];
  const step = chunkSize - overlapSize;               // avanco real da janela
  for (let start = 0; start < words.length; start += step) {
    const slice = words.slice(start, start + chunkSize);
    if (slice.length === 0) break;
    chunks.push(slice.join(' '));
    if (start + chunkSize >= words.length) break; // ultima janela ja cobriu o fim
  }
  return chunks;
}

/** Chave estavel de um chunk. Usada pra indexacao incremental. */
function chunkKey(reviewId: string, index: number): string {
  return `${reviewId}#${index}`;
}

/**
 * Transforma reviews em chunks com metadado.
 *
 * Cada chunk carrega reviewId + chunkIndex. É ISSO que permite o RAG citar a
 * fonte: sem a referencia de volta ao review original, a resposta do LLM é
 * inverificavel — e resposta inverificavel é indistinguivel de hallucination.
 *
 * Filtramos isUseful=false AQUI (nao na coleta): o review continua no dataset
 * pra contagem estatistica, mas nao polui o indice semantico com "muito bom".
 */
function buildChunks(reviews: CleanReview[]) {
  const chunkRows: Omit<ChunkRow, 'embedding'>[] = [];
  let skipped = 0;

  for (const review of reviews) {
    if (!review.isUseful) { skipped++; continue; }
    const parts = chunkText(review.text);
    parts.forEach((text, i) => {
      chunkRows.push({
        reviewId: review.id,
        chunkIndex: i,
        text,
        score: review.score,
        date: review.date,
        appVersion: review.appVersion,
        appId: review.appId,
        store: review.store ?? 'play',
      });
    });
  }
  return { chunks: chunkRows, skipped };
}

// ---------------------------------------------------------------------------
// EMBEDDINGS
// ---------------------------------------------------------------------------



// ---------------------------------------------------------------------------
// ENTRYPOINT
// ---------------------------------------------------------------------------

async function loadReviews(): Promise<CleanReview[]> {
  return JSON.parse(await readFile(REVIEWS_JSON, 'utf8'));
}

async function main() {
  const reviews = await loadReviews();
  const { chunks, skipped } = buildChunks(reviews);
  console.log(`${reviews.length} reviews -> ${chunks.length} chunks (${skipped} skipped por isUseful=false)`);

  // Sonda: descobre a dimensao do modelo em runtime em vez de hardcodar.
  const [probeVector] = await embedTexts(['sonda de dimensao']);
  const dimensions = probeVector.length;
  console.log(`modelo ${EMBED_MODEL} -> dimensions ${dimensions} | norma da sonda ${vectorNorm(probeVector).toFixed(4)}`);

  const db = openDb();
  initSchema(db, dimensions, EMBED_MODEL);

  // INDEXACAO INCREMENTAL: nao reembeda o que ja esta no banco.
  // Embedding custa tempo e (na nuvem) dinheiro. Reprocessar tudo a cada
  // rodada é o erro que faz o custo explodir em producao.
  const indexed = loadIndexedKeys(db);
  const pending = chunks.filter((chunk) => !indexed.has(chunkKey(chunk.reviewId, chunk.chunkIndex)));
  console.log(`${indexed.size} chunks ja indexados | ${pending.length} pendentes`);

  if (pending.length === 0) {
    console.log('nada a fazer');
    console.log(indexStats(db));
    closeDb(db);
    return;
  }

  let done = 0;
  for (let i = 0; i < pending.length; i += EMBED_BATCH) {
    const batch = pending.slice(i, i + EMBED_BATCH);
    const vectors = await embedTexts(batch.map((chunk) => chunk.text));

    if (vectors.length !== batch.length) {
      throw new Error(`lote pediu ${batch.length} vetores, veio ${vectors.length}`);
    }

    const rows: ChunkRow[] = batch.map((chunk, j) => ({ ...chunk, embedding: vectors[j] }));
    insertChunks(db, rows);

    done += rows.length;
    process.stdout.write(`\r  indexados ${done}/${pending.length}`);
  }
  console.log();

  console.log('--- BANCO ---');
  console.log(indexStats(db));
  closeDb(db);
}

/**
 * ENTRYPOINT GUARD.
 *
 * Antes isto era so `main();`, solto no fim do arquivo. Em ESM o corpo do
 * modulo roda no `import` — ou seja, quem importasse `chunkText` daqui
 * disparava o pipeline inteiro de indexacao como efeito colateral.
 *
 * `import.meta.url` é a URL deste modulo. `process.argv[1]` é o arquivo que o
 * Node recebeu na linha de comando. Se os dois sao o mesmo arquivo, este
 * modulo é o programa; se nao, ele é so uma dependencia de outro.
 *
 * `pathToFileURL` existe porque a comparacao tem que ser URL contra URL:
 * argv[1] é caminho de disco ("/Users/.../embed.ts") e import.meta.url é
 * "file:///Users/.../embed.ts". Comparar string crua nunca casa.
 *
 * É o equivalente ESM do `if (require.main === module)` do CommonJS, e do
 * `if __name__ == "__main__":` do Python.
 */
const isEntrypoint =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  await main();
}
