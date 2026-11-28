/**
 * collect.ts — MODULO 1: coleta e preparacao dos dados.
 *
 * Uso:  node src/collect.ts
 *       APP_ID=com.duolingo TARGET=500 node src/collect.ts
 *
 * ===========================================================================
 * ORDEM DE CHAMADAS (rastreie daqui)
 * ===========================================================================
 *   main()
 *     |-- fetchAppSnapshot()        -> gplay.app()      -> grava app-meta.json
 *     |-- loadExistingIds()         -> le reviews.json ja existente (idempotencia)
 *     |-- collectReviews()
 *     |     |-- loop de paginas:
 *     |     |     |-- gplay.reviews({ nextPaginationToken })
 *     |     |     |-- cleanReview()  (por review)
 *     |     |     |     |-- normalizeText()
 *     |     |     |     |-- redactPII()
 *     |     |     |-- sleep()
 *     |-- saveReviews()             -> grava reviews.json
 *     |-- printReport()
 * ===========================================================================
 *
 * O QUE ESTE ARQUIVO NAO FAZ (de proposito):
 * - nao gera embedding (isso é embed.ts)
 * - nao deleta review ruim; apenas MARCA com isUseful=false
 *   Motivo: contagem estatistica precisa de todos; busca semantica filtra depois.
 *   Confundir "resultado relevante" com "amostra representativa" é o erro
 *   classico de quem monta RAG sobre reviews.
 */

import gplay from 'google-play-scraper';
import { writeFile, readFile } from 'node:fs/promises';
import {
  APP_IDS, LANG, COUNTRY, TARGET_REVIEWS, PAGE_SIZE, SLEEP_MS, MAX_PAGES,
  REVIEWS_JSON, APP_META_JSON,
} from './config.ts';

/** Formato final de um review no nosso dataset. Note o que NAO esta aqui:
 *  userName e userImage. Sao PII (dado pessoal identificavel), inuteis pro
 *  caso de uso e geram passivo de privacidade. Alem disso, nome dentro do
 *  texto do embedding vira sinal espurio no vetor. */
export interface CleanReview {
  id: string;
  appId: string;
  text: string;
  score: number;          // 1..5 — ATENCAO: nota NAO é sentimento. Ver nota abaixo.
  date: string;           // ISO
  appVersion: string | null;
  thumbsUp: number;
  hasDeveloperReply: boolean;
  lang: string;
  country: string;
  charCount: number;
  wordCount: number;
  isUseful: boolean;      // false = lixo semantico ("muito bom"), mas preservado
}

// ---------------------------------------------------------------------------
// HELPERS DE LIMPEZA
// ---------------------------------------------------------------------------

/** Colapsa espacos/quebras e tira as pontas. Texto sujo gera vetor sujo. */
function normalizeText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

/**
 * Remove dado pessoal que o USUARIO digitou dentro do texto do review.
 * Nao é paranoia: usuario reclamando de suporte cola email e telefone.
 * Substituimos por marcador em vez de apagar, pra frase continuar fazendo
 * sentido semantico (o embedding depende da estrutura da frase).
 */
function redactPII(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[EMAIL]')
    .replace(/(?:\+?\d{2}\s?)?(?:\(?\d{2}\)?\s?)?\d{4,5}[-\s]?\d{4}/g, '[PHONE]')
    .replace(/(^|\s)@\w{3,}/g, '$1[HANDLE]');
}

/**
 * Converte um review cru da lib no nosso formato.
 * Retorna null se o review nao tem texto algum (so estrela) — esse nao serve
 * nem pra embedding nem pra citacao.
 */
function cleanReview(raw: any, appId: string): CleanReview | null {
  // title quase sempre vem null na Play Store web hoje, mas pode voltar
  // ou existir em outros apps/idiomas. Concatenamos quando existe porque
  // titulo + corpo é UMA unidade de sentido.
  const joined = [raw.title, raw.text].filter(Boolean).join('. ');
  const text = redactPII(normalizeText(joined));
  if (!text) return null;

  const wordCount = text.split(' ').length;

  return {
    id: raw.id,
    appId,
    text,
    score: raw.score,
    date: raw.date,
    appVersion: raw.version ?? null,
    thumbsUp: raw.thumbsUp ?? 0,
    hasDeveloperReply: Boolean(raw.replyText),
    lang: LANG,
    country: COUNTRY,
    charCount: text.length,
    wordCount,
    // Heuristica de utilidade semantica: menos de 4 palavras quase nunca
    // carrega informacao acionavel ("muito bom", "otimo", "ruim").
    // Marcamos, NAO deletamos. Ver cabecalho do arquivo.
    isUseful: wordCount >= 4,
  };
}

/** Pausa entre requests. Sem isso: 503 com captcha e IP banido por ~1h. */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------------------------------------------------------------------------
// ETAPAS
// ---------------------------------------------------------------------------

/**
 * Snapshot do app: nota media, total de ratings, histograma, versao.
 *
 * POR QUE GUARDAR: é a VERDADE DE FORA. Seu dataset tem 300 reviews; o app tem
 * milhoes de ratings. Comparar a distribuicao dos dois é como voce mede o vies
 * da sua amostra. Sem isso voce nao sabe se seu corpus representa o app.
 */
async function fetchAppSnapshot(appId: string) {
  const app: any = await gplay.app({ appId, lang: LANG, country: COUNTRY });
  const snapshot = {
    appId,
    title: app.title,
    score: app.score,          // nota media global
    ratings: app.ratings,      // quantidade de ESTRELAS dadas
    reviews: app.reviews,      // quantidade de reviews ESCRITOS (menor que ratings)
    histogram: app.histogram,  // { '1': n, ..., '5': n }
    installs: app.installs,
    currentVersion: app.version,
    collectedAt: new Date().toISOString(),
  };
  return snapshot;
}

/**
 * app-meta.json é um MAPA { appId: snapshot }, nao um objeto so.
 * Com varios concorrentes, cada um tem sua nota global e seu histograma — e é
 * comparando esses numeros entre apps que a ferramenta ganha valor de mercado.
 */
async function saveSnapshots(snapshots: Record<string, any>) {
  await writeFile(APP_META_JSON, JSON.stringify(snapshots, null, 2));
}

/** Le o dataset anterior (se existir) pra nao duplicar na segunda execucao. */
async function loadExistingIds(): Promise<Map<string, CleanReview>> {
  try {
    const txt = await readFile(REVIEWS_JSON, 'utf8');
    const arr: CleanReview[] = JSON.parse(txt);
    return new Map(arr.map((r) => [r.id, r]));
  } catch {
    return new Map(); // primeira execucao
  }
}

/**
 * O LOOP DE PAGINACAO — coracao do Modulo 1.
 *
 * Mecanica confirmada empiricamente nesta lib (v10.1.4):
 *   reviews({ num, nextPaginationToken }) devolve { data, nextPaginationToken }
 *   e o token funciona MESMO sem paginate:true, respeitando o `num` que pedimos.
 *   Testamos: zero overlap de ids entre pagina 1 e 2, token novo e diferente.
 *
 * Quatro condicoes de parada, nao uma. A fonte é scraping nao oficial:
 *   1. token nulo
 *   2. pagina vazia (pode vir vazia COM token preenchido)
 *   3. meta atingida
 *   4. teto de paginas (trava anti-loop-infinito)
 */
async function collectReviews(appId: string, known: Map<string, CleanReview>) {
  // Conta apenas os reviews DESTE app: a meta é por app, nao global.
  const doApp = new Map([...known].filter(([, r]) => r.appId === appId));
  const collected = new Map(known);        // comeca do que ja temos (todos os apps)
  let token: string | undefined = undefined;
  let page = 0;
  let newCount = 0;
  let descartados = 0;

  while (doApp.size < TARGET_REVIEWS && page < MAX_PAGES) {
    page++;

    const res: any = await gplay.reviews({
      appId,
      lang: LANG,
      country: COUNTRY,
      sort: gplay.sort.NEWEST,  // retrato do app HOJE. RATING enviesaria pros extremos.
      num: PAGE_SIZE,
      ...(token ? { nextPaginationToken: token } : {}),
    });

    const batch: any[] = res.data ?? [];
    if (batch.length === 0) {                       // parada 2
      console.log(`  pagina ${page}: vazia, parando`);
      break;
    }

    let novosNaPagina = 0;
    for (const raw of batch) {
      if (collected.has(raw.id)) continue;          // dedup por id da fonte
      const clean = cleanReview(raw, appId);
      if (!clean) { descartados++; continue; }      // review sem texto
      collected.set(clean.id, clean);
      doApp.set(clean.id, clean);
      novosNaPagina++;
      newCount++;
      if (doApp.size >= TARGET_REVIEWS) break;      // parada 3
    }

    console.log(
      `  pagina ${page}: ${batch.length} recebidos, ${novosNaPagina} novos, ${doApp.size}/${TARGET_REVIEWS} neste app`,
    );

    token = res.nextPaginationToken ?? undefined;
    if (!token) {                                   // parada 1
      console.log('  sem token, fim do feed');
      break;
    }

    await sleep(SLEEP_MS);
  }

  if (page >= MAX_PAGES) console.log(`  teto de ${MAX_PAGES} paginas atingido`); // parada 4

  return { reviews: [...collected.values()], newCount, descartados, pages: page };
}

async function saveReviews(reviews: CleanReview[]) {
  // Ordena por data desc pra o arquivo ser legivel por humano.
  reviews.sort((a, b) => b.date.localeCompare(a.date));
  await writeFile(REVIEWS_JSON, JSON.stringify(reviews, null, 2));
}

/** Relatorio por app + total. Comparar a distribuicao local com a global de
 *  CADA app é o que revela o vies da amostra de cada concorrente. */
function printReport(reviews: CleanReview[], snapshots: Record<string, any>) {
  console.log('\n=== RELATORIO DE COLETA ===');

  const porApp = new Map<string, CleanReview[]>();
  for (const r of reviews) {
    if (!porApp.has(r.appId)) porApp.set(r.appId, []);
    porApp.get(r.appId)!.push(r);
  }

  for (const [appId, lista] of porApp) {
    const snap = snapshots[appId] ?? {};
    const dist: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    let uteis = 0;
    for (const r of lista) { dist[r.score]++; if (r.isUseful) uteis++; }

    // Percentual de 5 estrelas no nosso corpus vs no app inteiro.
    const localCinco = ((dist[5] / lista.length) * 100).toFixed(1);
    const h = snap.histogram ?? {};
    const totalGlobal = Object.values(h).reduce((a: any, b: any) => a + b, 0) as number;
    const globalCinco = totalGlobal ? (((h['5'] ?? 0) / totalGlobal) * 100).toFixed(1) : '?';

    console.log(
      `\n${snap.title ?? appId}  (${appId})\n` +
      `  coletados: ${lista.length} | uteis: ${uteis} | notas ${JSON.stringify(dist)}\n` +
      `  5 estrelas: ${localCinco}% na amostra vs ${globalCinco}% no app inteiro  <- vies\n` +
      `  nota global: ${snap.score?.toFixed?.(2) ?? '?'} | reviews escritos no app: ${snap.reviews ?? '?'}`,
    );
  }

  const uteisTotal = reviews.filter((r) => r.isUseful).length;
  console.log(
    `\n--- TOTAL --- ${reviews.length} reviews de ${porApp.size} apps | ` +
    `${uteisTotal} uteis (${((uteisTotal / reviews.length) * 100).toFixed(1)}%) serao indexados`,
  );
}

// ---------------------------------------------------------------------------
// ENTRYPOINT
// ---------------------------------------------------------------------------

/**
 * Coleta UM app por vez, em serie.
 *
 * POR QUE EM SERIE E NAO EM PARALELO: a fonte é scraping nao oficial com
 * throttling por IP. Oito requests simultaneos é o caminho mais rapido pro
 * 503 com captcha e uma hora de IP banido. Paralelismo aqui nao economiza
 * tempo, compra castigo.
 */
async function main() {
  console.log(`Coletando ${TARGET_REVIEWS} reviews de cada um de ${APP_IDS.length} apps (${LANG}/${COUNTRY})\n`);

  const known = await loadExistingIds();
  if (known.size) console.log(`${known.size} reviews ja no arquivo, nao serao duplicados\n`);

  const snapshots: Record<string, any> = {};
  let todos: CleanReview[] = [...known.values()];

  for (const appId of APP_IDS) {
    try {
      const snap = await fetchAppSnapshot(appId);
      snapshots[appId] = snap;
      console.log(`${snap.title} (${appId})`);

      const mapa = new Map(todos.map((r) => [r.id, r]));
      const { reviews } = await collectReviews(appId, mapa);
      todos = reviews;

      await sleep(SLEEP_MS);
    } catch (err: any) {
      // Um app que falha nao derruba a coleta dos outros. Fonte nao oficial
      // quebra; o pipeline tem que ser resiliente por app.
      console.error(`  FALHOU ${appId}: ${err.message}`);
    }
  }

  // CURADORIA DE CORPUS: tira reviews de apps que nao estao mais na lista de
  // concorrentes. Sem isso, um alvo de teste antigo continua no indice e
  // aparece em resultado de busca sobre outra categoria — contaminacao de
  // corpus, que é dificil de perceber e envenena toda resposta do RAG.
  const antes = todos.length;
  todos = todos.filter((r) => APP_IDS.includes(r.appId));
  if (todos.length !== antes) {
    console.log(`\npodados ${antes - todos.length} reviews de apps fora da lista APP_IDS`);
  }

  await saveSnapshots(snapshots);
  await saveReviews(todos);
  printReport(todos, snapshots);
}

main();