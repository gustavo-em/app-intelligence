/**
 * collect.ts — MODULO 1: coleta e preparacao dos dados.
 *
 * Uso:  node src/collect.ts                    (Google Play + App Store)
 *       STORES=ios node src/collect.ts         (so App Store)
 *       APP_IDS=com.tinder TARGET=300 node src/collect.ts
 *
 * ===========================================================================
 * ORDEM DE CHAMADAS (rastreie daqui)
 * ===========================================================================
 *   main()
 *     |-- loadExistingIds()         -> le reviews.json ja existente (idempotencia)
 *     |-- loadSnapshots()           -> le app-meta.json (pra nao perder a outra loja)
 *     |-- para cada app, para cada loja em STORES:
 *     |     |-- play: fetchPlaySnapshot() -> gplay.app()
 *     |     |         collectPlayReviews()
 *     |     |           |-- loop: gplay.reviews({ nextPaginationToken }) -> fromPlay()
 *     |     |-- ios:  fetchIosSnapshot()  -> appStore.app({ ratings: true })
 *     |     |         collectIosReviews()
 *     |     |           |-- loop: fetchIosPage(pagina) (feed RSS) -> fromIos()
 *     |     |-- addBatch()  (dos dois lados)
 *     |     |     |-- cleanReview()  (por review)
 *     |     |     |     |-- normalizeText()
 *     |     |     |     |-- redactPII()
 *     |-- saveSnapshots()           -> grava app-meta.json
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
import appStore from 'app-store-scraper';
import { writeFile, readFile } from 'node:fs/promises';
import {
  APP_IDS, LANG, COUNTRY, TARGET_REVIEWS, PAGE_SIZE, SLEEP_MS, MAX_PAGES,
  REVIEWS_JSON, APP_META_JSON, STORES, IOS_IDS, IOS_PAGE_SIZE, IOS_MAX_PAGES, IOS_RETRIES, IOS_RETRY_MS,
  type Store,
} from './config.ts';

/** Formato final de um review no nosso dataset. Note o que NAO esta aqui:
 *  userName e userImage. Sao PII (dado pessoal identificavel), inuteis pro
 *  caso de uso e geram passivo de privacidade. Alem disso, nome dentro do
 *  texto do embedding vira sinal espurio no vetor. */
export interface CleanReview {
  id: string;             // ios: prefixado com 'ios-' (ids das lojas podem colidir)
  appId: string;          // id CANONICO = pacote da Play, nas duas lojas
  store: Store;           // 'play' | 'ios'
  text: string;
  score: number;          // 1..5 — ATENCAO: nota NAO é sentimento. Ver nota abaixo.
  date: string;           // ISO
  appVersion: string | null;
  thumbsUp: number;
  hasDeveloperReply: boolean | null; // null = a loja nao informa (feed da App Store)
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
 * Review cru das DUAS lojas, ja no mesmo formato. Cada loja tem um adaptador
 * (fromPlay, fromIos) e o resto do pipeline nao sabe de qual loja veio.
 */
interface RawReview {
  id: string;
  title: string | null;
  text: string | null;
  score: number;
  date: string;               // ISO
  version: string | null;
  thumbsUp: number;
  hasDeveloperReply: boolean | null;
}

/** Play Store: formato da google-play-scraper. */
function fromPlay(raw: any): RawReview {
  return {
    id: raw.id,
    // title quase sempre vem null na Play Store web hoje, mas pode voltar.
    title: raw.title ?? null,
    text: raw.text ?? null,
    score: raw.score,
    date: raw.date,
    version: raw.version ?? null,
    thumbsUp: raw.thumbsUp ?? 0,
    hasDeveloperReply: Boolean(raw.replyText),
  };
}

/**
 * App Store: uma `entry` do feed RSS em JSON. Todo campo vem embrulhado em
 * { label }. O feed NAO traz resposta do desenvolvedor, por isso null (e nao
 * false: "nao sei" é diferente de "nao respondeu").
 */
function fromIos(entry: any): RawReview {
  return {
    id: `ios-${entry.id.label}`,
    title: entry.title?.label ?? null,
    text: entry.content?.label ?? null,
    score: Number(entry['im:rating']?.label),
    date: new Date(entry.updated.label).toISOString(),
    version: entry['im:version']?.label ?? null,
    thumbsUp: Number(entry['im:voteSum']?.label ?? 0),
    hasDeveloperReply: null,
  };
}

/**
 * Converte um review cru no nosso formato.
 * Retorna null se o review nao tem texto algum (so estrela) — esse nao serve
 * nem pra embedding nem pra citacao.
 */
function cleanReview(raw: RawReview, appId: string, store: Store): CleanReview | null {
  // Titulo + corpo é UMA unidade de sentido. Na App Store o titulo é
  // obrigatorio e costuma ser o resumo da reclamacao.
  const joined = [raw.title, raw.text].filter(Boolean).join('. ');
  const text = redactPII(normalizeText(joined));
  if (!text) return null;

  const wordCount = text.split(' ').length;

  return {
    id: raw.id,
    appId,
    store,
    text,
    score: raw.score,
    date: raw.date,
    appVersion: raw.version,
    thumbsUp: raw.thumbsUp,
    hasDeveloperReply: raw.hasDeveloperReply,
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
 * Snapshot do app NUMA loja: nota media, total de ratings, histograma, versao.
 *
 * POR QUE GUARDAR: é a VERDADE DE FORA. Seu dataset tem 300 reviews; o app tem
 * milhoes de ratings. Comparar a distribuicao dos dois é como voce mede o vies
 * da sua amostra. Sem isso voce nao sabe se seu corpus representa o app.
 */
async function fetchPlaySnapshot(appId: string) {
  const app: any = await gplay.app({ appId, lang: LANG, country: COUNTRY });
  return {
    title: app.title,
    score: app.score,          // nota media global
    ratings: app.ratings,      // quantidade de ESTRELAS dadas
    reviews: app.reviews,      // quantidade de reviews ESCRITOS (menor que ratings)
    histogram: app.histogram,  // { '1': n, ..., '5': n }
    installs: app.installs,
    currentVersion: app.version,
    collectedAt: new Date().toISOString(),
  };
}

/**
 * App Store nao publica numero de instalacoes. `ratings: true` faz uma
 * request extra so pra pegar o histograma, que é o que mede o vies.
 * ATENCAO: na App Store `reviews` da lib é a contagem de RATINGS do pais.
 */
async function fetchIosSnapshot(iosId: number) {
  const app: any = await appStore.app({ id: iosId, country: COUNTRY, ratings: true });
  return {
    title: app.title,
    iosId,
    score: app.score,
    ratings: app.reviews,
    histogram: app.histogram,
    installs: null,
    currentVersion: app.version,
    collectedAt: new Date().toISOString(),
  };
}

/**
 * app-meta.json é um MAPA { appId: { title, play?, ios? } }.
 * Com varios concorrentes, cada um tem sua nota global e seu histograma POR
 * LOJA — e é comparando esses numeros que a ferramenta ganha valor de mercado.
 */
type Snapshots = Record<string, { title?: string; play?: any; ios?: any }>;

/**
 * Le o arquivo existente pra coletar so uma loja sem apagar a outra.
 * Converte o formato antigo (snapshot da Play direto no appId).
 */
async function loadSnapshots(): Promise<Snapshots> {
  try {
    const raw = JSON.parse(await readFile(APP_META_JSON, 'utf8'));
    const out: Snapshots = {};
    for (const [appId, snap] of Object.entries<any>(raw)) {
      out[appId] = snap.play || snap.ios ? snap : { title: snap.title, play: snap };
    }
    return out;
  } catch {
    return {};
  }
}

async function saveSnapshots(snapshots: Snapshots) {
  await writeFile(APP_META_JSON, JSON.stringify(snapshots, null, 2));
}

/** Le o dataset anterior (se existir) pra nao duplicar na segunda execucao. */
async function loadExistingIds(): Promise<Map<string, CleanReview>> {
  try {
    const txt = await readFile(REVIEWS_JSON, 'utf8');
    const arr: CleanReview[] = JSON.parse(txt);
    // Reviews coletados antes da App Store entrar nao tem `store`: eram da Play.
    return new Map(arr.map((r) => [r.id, { ...r, store: r.store ?? 'play' }]));
  } catch {
    return new Map(); // primeira execucao
  }
}

/**
 * Estado de coleta de UM app numa loja. A meta é por app E por loja: sem isso
 * a Play (que tem mais volume) enche a cota e a App Store nao entra.
 */
class Coleta {
  appId: string;
  store: Store;
  collected: Map<string, CleanReview>;
  doApp: Map<string, CleanReview>;
  novos = 0;
  descartados = 0;

  // Sem `public appId` no construtor: o Node roda .ts so apagando tipos, e
  // parameter property é sintaxe que gera codigo, nao tipo.
  constructor(appId: string, store: Store, collected: Map<string, CleanReview>) {
    this.appId = appId;
    this.store = store;
    this.collected = collected;
    this.doApp = new Map(
      [...collected].filter(([, r]) => r.appId === appId && r.store === store),
    );
  }

  get cheia() { return this.doApp.size >= TARGET_REVIEWS; }

  /** Adiciona uma pagina. Devolve quantos reviews novos entraram. */
  addBatch(batch: RawReview[]): number {
    let novosNaPagina = 0;
    for (const raw of batch) {
      if (this.collected.has(raw.id)) continue;            // dedup por id da fonte
      const clean = cleanReview(raw, this.appId, this.store);
      if (!clean) { this.descartados++; continue; }        // review sem texto
      this.collected.set(clean.id, clean);
      this.doApp.set(clean.id, clean);
      novosNaPagina++;
      this.novos++;
      if (this.cheia) break;                               // meta atingida
    }
    return novosNaPagina;
  }

  log(page: number, recebidos: number, novos: number) {
    console.log(
      `  [${this.store}] pagina ${page}: ${recebidos} recebidos, ${novos} novos, ` +
      `${this.doApp.size}/${TARGET_REVIEWS} neste app`,
    );
  }
}

/**
 * O LOOP DE PAGINACAO DA PLAY — coracao do Modulo 1.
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
async function collectPlayReviews(c: Coleta) {
  let token: string | undefined = undefined;
  let page = 0;

  while (!c.cheia && page < MAX_PAGES) {
    page++;

    const res: any = await gplay.reviews({
      appId: c.appId,
      lang: LANG,
      country: COUNTRY,
      sort: gplay.sort.NEWEST,  // retrato do app HOJE. RATING enviesaria pros extremos.
      num: PAGE_SIZE,
      ...(token ? { nextPaginationToken: token } : {}),
    });

    const batch: any[] = res.data ?? [];
    if (batch.length === 0) {                       // parada 2
      console.log(`  [play] pagina ${page}: vazia, parando`);
      break;
    }

    c.log(page, batch.length, c.addBatch(batch.map(fromPlay)));

    token = res.nextPaginationToken ?? undefined;
    if (!token) {                                   // parada 1
      console.log('  [play] sem token, fim do feed');
      break;
    }

    await sleep(SLEEP_MS);
  }

  if (page >= MAX_PAGES) console.log(`  [play] teto de ${MAX_PAGES} paginas atingido`); // parada 4
}

/**
 * Uma pagina do feed RSS de reviews da App Store.
 *
 * POR QUE NAO USAR store.reviews() DA LIB: a app-store-scraper monta a URL com
 * `page=1` explicito, e hoje a Apple devolve o feed VAZIO para page=1 (as
 * paginas 2..10 funcionam). Medido em 2026-12-08 no Tinder/br:
 *   .../customerreviews/page=1/id=547702041/sortby=mostrecent/json -> 0 reviews
 *   .../customerreviews/id=547702041/sortby=mostrecent/json        -> 50 reviews
 *   .../customerreviews/page=2/id=547702041/sortby=mostrecent/json -> 50 reviews
 *   .../customerreviews/page=11/...                                -> 0 (teto)
 * Por isso a pagina 1 vai SEM o parametro.
 *
 * E o feed é INSTAVEL (ver IOS_RETRIES): a mesma URL alterna entre vazia e
 * cheia. Repetimos com um parametro `cb` aleatorio, que fura o cache do CDN,
 * ate vir conteudo ou acabarem as tentativas. Devolve tambem quantas
 * tentativas gastou, pra o log mostrar o custo da instabilidade.
 */
async function fetchIosPage(iosId: number, page: number): Promise<{ entries: any[]; tries: number }> {
  const pagePart = page === 1 ? '' : `page=${page}/`;
  const base = `https://itunes.apple.com/${COUNTRY}/rss/customerreviews/${pagePart}id=${iosId}/sortby=mostrecent/json`;

  for (let tries = 1; tries <= IOS_RETRIES; tries++) {
    const res = await fetch(`${base}?cb=${Date.now()}${Math.random().toString(36).slice(2, 8)}`);
    if (!res.ok) throw new Error(`App Store respondeu ${res.status} em ${base}`);
    const json: any = await res.json();
    const entry = json.feed?.entry;
    // Com UM review so, o feed manda objeto em vez de array.
    if (entry) return { entries: Array.isArray(entry) ? entry : [entry], tries };
    await sleep(IOS_RETRY_MS);
  }
  return { entries: [], tries: IOS_RETRIES };
}

/**
 * Loop da App Store. Paginacao por numero, sem token. Paradas:
 *   0. pagina com menos de 50 reviews (a ultima de verdade)
 *   1. duas paginas seguidas vazias MESMO depois das tentativas (fim do feed;
 *      uma so pode ser instabilidade da Apple)
 *   2. meta atingida
 *   3. teto de 10 paginas (limite da propria Apple: 500 reviews)
 */
async function collectIosReviews(c: Coleta, iosId: number) {
  let page = 0;
  let vaziasSeguidas = 0;
  while (!c.cheia && page < IOS_MAX_PAGES) {
    page++;
    const { entries, tries } = await fetchIosPage(iosId, page);
    if (entries.length === 0) {
      vaziasSeguidas++;
      console.log(`  [ios] pagina ${page}: vazia depois de ${tries} tentativas`);
      if (vaziasSeguidas >= 2) { console.log('  [ios] fim do feed'); break; }
      continue;
    }
    vaziasSeguidas = 0;
    const novos = c.addBatch(entries.map(fromIos));
    c.log(page, entries.length, novos);
    if (tries > 1) console.log(`         (${tries} tentativas ate vir conteudo)`);
    // Pagina incompleta é o fim de verdade: nao vale gastar tentativas na proxima.
    if (entries.length < IOS_PAGE_SIZE) { console.log('  [ios] pagina incompleta, fim do feed'); break; }
    await sleep(SLEEP_MS);
  }
}

async function saveReviews(reviews: CleanReview[]) {
  // Ordena por data desc pra o arquivo ser legivel por humano.
  reviews.sort((a, b) => b.date.localeCompare(a.date));
  await writeFile(REVIEWS_JSON, JSON.stringify(reviews, null, 2));
}

/** Relatorio por app e loja + total. Comparar a distribuicao local com a
 *  global de CADA app em CADA loja é o que revela o vies da amostra. */
function printReport(reviews: CleanReview[], snapshots: Snapshots) {
  console.log('\n=== RELATORIO DE COLETA ===');

  const grupos = new Map<string, CleanReview[]>();
  for (const r of reviews) {
    const key = `${r.appId}|${r.store}`;
    if (!grupos.has(key)) grupos.set(key, []);
    grupos.get(key)!.push(r);
  }

  for (const [key, lista] of [...grupos].sort(([a], [b]) => a.localeCompare(b))) {
    const [appId, store] = key.split('|') as [string, Store];
    const snap = snapshots[appId]?.[store] ?? {};
    const dist: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    let uteis = 0;
    for (const r of lista) { dist[r.score]++; if (r.isUseful) uteis++; }

    // Percentual de 5 estrelas no nosso corpus vs no app inteiro.
    const localCinco = ((dist[5] / lista.length) * 100).toFixed(1);
    const h = snap.histogram ?? {};
    const totalGlobal = Object.values(h).reduce((a: any, b: any) => a + b, 0) as number;
    const globalCinco = totalGlobal ? (((h['5'] ?? 0) / totalGlobal) * 100).toFixed(1) : '?';

    console.log(
      `\n${snap.title ?? appId}  (${appId}) [${store}]\n` +
      `  coletados: ${lista.length} | uteis: ${uteis} | notas ${JSON.stringify(dist)}\n` +
      `  5 estrelas: ${localCinco}% na amostra vs ${globalCinco}% no app inteiro  <- vies\n` +
      `  nota global: ${snap.score?.toFixed?.(2) ?? '?'} | ratings na loja: ${snap.ratings ?? '?'}`,
    );
  }

  const uteisTotal = reviews.filter((r) => r.isUseful).length;
  const porLoja = (s: Store) => reviews.filter((r) => r.store === s).length;
  console.log(
    `\n--- TOTAL --- ${reviews.length} reviews (play ${porLoja('play')}, ios ${porLoja('ios')}) | ` +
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
  console.log(
    `Coletando ${TARGET_REVIEWS} reviews de cada um de ${APP_IDS.length} apps ` +
    `em [${STORES.join(', ')}] (${LANG}/${COUNTRY})\n`,
  );

  const collected = await loadExistingIds();
  if (collected.size) console.log(`${collected.size} reviews ja no arquivo, nao serao duplicados\n`);

  const snapshots = await loadSnapshots();

  for (const appId of APP_IDS) {
    snapshots[appId] ??= {};

    for (const store of STORES) {
      try {
        if (store === 'play') {
          const snap = await fetchPlaySnapshot(appId);
          snapshots[appId].play = snap;
          snapshots[appId].title ??= snap.title;
          console.log(`${snap.title} (${appId}) [play]`);
          await collectPlayReviews(new Coleta(appId, 'play', collected));
        } else {
          const iosId = IOS_IDS[appId];
          if (!iosId) { console.log(`  [ios] ${appId} sem id da App Store em IOS_IDS, pulando`); continue; }
          const snap = await fetchIosSnapshot(iosId);
          snapshots[appId].ios = snap;
          snapshots[appId].title ??= snap.title;
          console.log(`${snap.title} (${appId} / ${iosId}) [ios]`);
          await collectIosReviews(new Coleta(appId, 'ios', collected), iosId);
        }
        await sleep(SLEEP_MS);
      } catch (err: any) {
        // Um app que falha nao derruba a coleta dos outros. Fonte nao oficial
        // quebra; o pipeline tem que ser resiliente por app e por loja.
        console.error(`  FALHOU ${appId} [${store}]: ${err.message}`);
      }
    }
  }

  // CURADORIA DE CORPUS: tira reviews de apps que nao estao mais na lista de
  // concorrentes. Sem isso, um alvo de teste antigo continua no indice e
  // aparece em resultado de busca sobre outra categoria — contaminacao de
  // corpus, que é dificil de perceber e envenena toda resposta do RAG.
  // NAO poda por loja: STORES=ios nao pode apagar os reviews da Play.
  let todos = [...collected.values()];
  const antes = todos.length;
  todos = todos.filter((r) => APP_IDS.includes(r.appId));
  if (todos.length !== antes) {
    console.log(`\npodados ${antes - todos.length} reviews de apps fora da lista APP_IDS`);
  }
  for (const appId of Object.keys(snapshots)) {
    if (!APP_IDS.includes(appId)) delete snapshots[appId];
  }

  await saveSnapshots(snapshots);
  await saveReviews(todos);
  printReport(todos, snapshots);
}

main();