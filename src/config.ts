/**
 * config.ts — ponto unico de verdade dos parametros do projeto.
 *
 * Por que um arquivo so de config?
 * Porque nos Modulos 9/10 (evals e producao) voce vai querer variar TOP_K,
 * modelo de embedding e tamanho de chunk e medir o efeito. Se esses numeros
 * estiverem espalhados pelos arquivos, cada experimento vira uma caca ao tesouro.
 * Centralizar aqui é o que torna o projeto mensuravel depois.
 *
 * NAO é chamado por ninguem: é importado por todos (collect, db, embed, rag, mcp).
 */

// ---------------------------------------------------------------------------
// COLETA
// ---------------------------------------------------------------------------

/**
 * Apps alvo (id canonico = pacote da Google Play) — o CONJUNTO DE CONCORRENTES do seu produto.
 *
 * DECISAO DE PRODUTO, NAO DE CODIGO: um RAG so sabe o que esta no corpus.
 * Se voce quer perguntar "o que usuarios pedem em apps de casais", o corpus
 * tem que ser de apps de casais. Perguntar isso sobre reviews do WhatsApp nao
 * da erro — da resposta ruim, que é pior.
 *
 * Todos verificados via gplay.app() antes de entrar nesta lista.
 */
export const APP_IDS = (process.env.APP_IDS ?? [
  // casais / relacionamento (concorrentes diretos)
  'ltd.love8.couples.relationship',   // Love8
  'com.youloft.couple',               // Couple2
  'com.angcosmin.couple',             // Couple Joy
  'kr.co.vcnc.android.couple',        // Between
  'com.encore.candleapp',             // Candle
  'com.nemlys.app',                   // Everlove
  // namoro (categoria adjacente, pra comparar)
  'com.tinder',
  'com.bumble.app',
].join(',')).split(',').map((s) => s.trim()).filter(Boolean);

/**
 * Categoria de cada app. Permite perguntar "apps de casais" sem que Tinder e
 * Bumble entrem na resposta. App fora deste mapa nao entra em categoria nenhuma.
 */
export const CATEGORIAS: Record<string, string[]> = {
  casais: [
    'ltd.love8.couples.relationship', 'com.youloft.couple', 'com.angcosmin.couple',
    'kr.co.vcnc.android.couple', 'com.encore.candleapp', 'com.nemlys.app',
  ],
  namoro: ['com.tinder', 'com.bumble.app'],
};

/** Compatibilidade: primeiro app da lista. */
export const APP_ID = APP_IDS[0];

/**
 * Lojas coletadas. 'play' = Google Play, 'ios' = App Store.
 * STORES=ios node src/collect.ts coleta so a App Store.
 */
export type Store = 'play' | 'ios';
export const STORES = (process.env.STORES ?? 'play,ios')
  .split(',').map((s) => s.trim()).filter((s): s is Store => s === 'play' || s === 'ios');

/**
 * O MESMO app tem ids diferentes em cada loja: na Play é o pacote
 * ('com.tinder'), na App Store é um numero (547702041). O id CANONICO do
 * projeto continua sendo o pacote da Play: assim os reviews das duas lojas
 * ficam sob o mesmo app_id e a comparacao entre lojas é um GROUP BY, nao um
 * de-para espalhado pelo codigo.
 *
 * Ids conferidos com store.search() na loja brasileira em 2026-12-08
 * (titulo e desenvolvedor batendo com o app da Play).
 */
export const IOS_IDS: Record<string, number> = {
  'ltd.love8.couples.relationship': 6448163027, // Love8
  'com.youloft.couple': 6673890505,             // Couple2
  'com.angcosmin.couple': 1624758651,           // Couple Joy
  'kr.co.vcnc.android.couple': 458035189,       // Between
  'com.encore.candleapp': 6743355635,           // Candle
  'com.nemlys.app': 1662262055,                 // Everlove
  'com.tinder': 547702041,
  'com.bumble.app': 930441707,
};

/**
 * Feed RSS publico de reviews da App Store: 50 reviews por pagina, no maximo
 * 10 paginas (500 por app e pais). Nao tem token de paginacao, so numero.
 */
export const IOS_PAGE_SIZE = 50;
export const IOS_MAX_PAGES = 10;

/**
 * O feed da Apple é INSTAVEL: a mesma URL devolve 200 com zero reviews ou com
 * 50, alternando. Medido em 2026-12-08: Love8/br deu 0 0 0 0 0 0 0 50 em oito
 * tentativas seguidas; Tinder/br pagina 3 vazia e pagina 5 cheia. Entao pagina
 * vazia NAO quer dizer fim do feed: tentamos de novo com cache-buster antes de
 * desistir dela.
 */
export const IOS_RETRIES = Number(process.env.IOS_RETRIES ?? 12);
export const IOS_RETRY_MS = 1000;

/** Idioma/pais da coleta. A lib retorna reviews de UM idioma por chamada. */
export const LANG = process.env.LANG_PLAY ?? 'pt';
export const COUNTRY = process.env.COUNTRY ?? 'br';

/**
 * Quantos reviews queremos POR APP E POR LOJA. Era 150: com isso uma busca
 * trazia 2 ou 3 reviews por app e nao dava pra comparar nada. Com 1500 a Play
 * entrega o que o app tiver em pt-BR (apps pequenos tem bem menos); a App
 * Store para em 500 de qualquer jeito (limite do feed da Apple).
 */
export const TARGET_REVIEWS = Number(process.env.TARGET ?? 1500);

/**
 * Reviews por pagina.
 * Trade-off: pagina maior = menos requests = menos risco de throttle (503 +
 * captcha + IP banido ~1h), mas perde mais se uma pagina falhar.
 */
export const PAGE_SIZE = 100;

/** Pausa entre paginas, em ms. Protecao contra throttling da Google. */
export const SLEEP_MS = 800;

/**
 * Teto de paginas: trava de seguranca contra loop infinito raspando a Google.
 * A coleta é incremental mas sempre recomeca do review mais novo, entao as
 * paginas ja vistas contam: sobra margem de 5 alem do necessario pra meta.
 */
export const MAX_PAGES = Math.ceil(TARGET_REVIEWS / PAGE_SIZE) + 5;

// ---------------------------------------------------------------------------
// CHUNKING
// ---------------------------------------------------------------------------

/**
 * Tamanho do chunk em PALAVRAS (nao em tokens).
 * Palavra é aproximacao grosseira de token (~1.3 token por palavra em pt).
 * Review medio tem ~10 palavras, entao a maioria vira 1 chunk. A janela existe
 * pros reviews longos, que existem.
 */
export const CHUNK_SIZE = 180;

/**
 * Sobreposicao entre chunks consecutivos, em palavras.
 * Serve pra nao cortar uma ideia no meio da fronteira entre dois chunks.
 */
export const CHUNK_OVERLAP = 40;

// ---------------------------------------------------------------------------
// OLLAMA
// ---------------------------------------------------------------------------

export const OLLAMA_URL = process.env.OLLAMA_URL ?? 'http://localhost:11434';

/**
 * Modelo de embedding — agora rodando DENTRO do processo Node (transformers.js),
 * nao mais no Ollama. Ver src/embeddings.ts para o porque.
 *
 * MEDIDO com o par pt/en "o app nao sincroniza entre dispositivos" vs
 * "sync is broken between my phones":
 *   paraphrase-multilingual-mpnet  (Ollama, 768 dim) -> cosine 0.7417
 *   paraphrase-multilingual-MiniLM (este,   384 dim) -> cosine 0.6384
 *
 * Escolhemos o MiniLM porque o mpnet quantizado passa de 280MB e o host
 * gratuito tem 512MB de RAM no total. Modelo melhor que nao roda no seu host
 * nao é modelo melhor.
 *
 * O nome é um repositorio do Hugging Face, nao um modelo do Ollama.
 */
export const EMBED_MODEL =
  process.env.EMBED_MODEL ?? 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';

/**
 * Quantizacao dos pesos: 'q8' = inteiros de 8 bits (~60MB), 'fp32' = float32
 * original (~470MB). q8 é o que cabe no free tier.
 */
export const EMBED_DTYPE = process.env.EMBED_DTYPE ?? 'q8';

/**
 * Threads de inferencia do onnxruntime. 1 em host pequeno (menos arena de
 * memoria), 0 = deixa o runtime decidir pelo numero de cores.
 */
export const EMBED_THREADS = Number(process.env.EMBED_THREADS ?? 1);

/**
 * Modelo gerador do RAG.
 *
 * MEDIDO na mesma pergunta, mesmo contexto:
 *   qwen3:4b   (reasoning) -> 3827 tokens de saida, 2min58s
 *   qwen2.5:3b (direto)    ->  207 tokens de saida, 8.9s
 *
 * 18x mais rapido com a mesma qualidade de citacao. Motivo: RAG de extracao
 * nao é tarefa de raciocinio — o modelo so reescreve o que ja esta no
 * contexto. Reasoning model aqui gasta tokens pensando sobre algo que ja esta
 * dado. O parametro `think: false` do Ollama NAO resolve: o modelo continua
 * gerando os tokens de raciocinio, so nao os mostra.
 */
export const CHAT_MODEL = process.env.CHAT_MODEL ?? 'qwen2.5:3b';

/**
 * Quantos textos por passada no modelo.
 * Uma passada com N textos é mais rapida que N passadas: o custo fixo de
 * preparar a inferencia é pago uma vez. Nao é mais batch de rede — o modelo
 * roda no mesmo processo.
 */
export const EMBED_BATCH = 32;

// ---------------------------------------------------------------------------
// BUSCA
// ---------------------------------------------------------------------------

/** Quantos chunks o retrieval devolve. Variavel de experimento no Modulo 9. */
export const TOP_K = Number(process.env.TOP_K ?? 8);

/**
 * Piso de similaridade cosine. Abaixo disso o chunk é descartado.
 *
 * POR QUE ISSO EXISTE: sem threshold, a busca SEMPRE devolve topK resultados,
 * mesmo quando nada no corpus tem a ver com a pergunta. O LLM entao responde
 * com confianca sobre contexto irrelevante. É o pior modo de falha de um RAG.
 *
 * CALIBRADO NO MODELO ATUAL (MiniLM 384 dim), medindo tres consultas:
 *   "imposto de renda sobre criptomoeda" (fora do corpus) -> topo 0.445
 *   "o app nao sincroniza entre os celulares"             -> 0.647 .. 0.564
 *   "reclamacoes sobre assinatura premium"                -> 0.673 .. 0.507
 * 0.50 fica acima de todo o lixo e abaixo de todo o acerto. n=3 é direcao,
 * nao eval: o numero definitivo sai do conjunto rotulado do Modulo 9.
 *
 * ATENCAO: threshold NAO é transferivel entre modelos. No mpnet do Ollama a
 * mesma consulta de lixo batia 0.446 numa escala diferente. Trocar o modelo
 * obriga a recalibrar.
 */
export const MIN_SIMILARITY = Number(process.env.MIN_SIM ?? 0.50);

/**
 * Limite pra CONTAR um review como "fala do tema" (count_reviews_by_topic).
 * Separado do de cima porque o erro custa diferente: na busca, um review
 * fraco no fim da lista so ocupa espaco; na contagem, cada falso positivo
 * infla a porcentagem. Calibrado com evals/ (ver SEARCH_RELATIVE_CUT abaixo).
 */
export const COUNT_MIN_SIMILARITY = Number(process.env.COUNT_MIN_SIM ?? 0.45);

/**
 * Corte relativo da busca: so entram reviews com similaridade >= melhor - X.
 * Pergunta com um review quase identico (0.95) nao precisa completar o top-K
 * com reviews a 0.52.
 *
 * Calibrado com as 51 perguntas de evals/ (ver evals/RESULTADOS-similaridade.md):
 *   busca 0.50 sem corte:      precisao@8 61%, 98% das perguntas com resultado, 7,0 reviews
 *   busca 0.50, melhor - 0.20: precisao@8 65%, 98%, 6,4 reviews   <- escolhido
 *   busca 0.55, melhor - 0.10: precisao@8 71%, 96%, 4,1 reviews (poucos reviews de novo)
 *   contagem hibrida 0.45: precisao 71% (so similaridade: 32%); 0.50: 74% mas recall menor
 * 0.55 na busca perdia "a localizacao esta errada" (Bumble, melhor review 0.542).
 */
export const SEARCH_RELATIVE_CUT = Number(process.env.SEARCH_RELATIVE_CUT ?? 0.20);

// ---------------------------------------------------------------------------
// CAMINHOS
// ---------------------------------------------------------------------------

export const REVIEWS_JSON = 'data/reviews.json';
export const APP_META_JSON = 'data/app-meta.json';
export const DB_PATH = 'data/vectors.db';

// ---------------------------------------------------------------------------
// SERVIDOR HTTP (MCP remoto)
// ---------------------------------------------------------------------------

/** Porta do MCP server HTTP. O Render injeta PORT no ambiente; respeitamos. */
export const PORT = Number(process.env.PORT ?? 8787);

/**
 * Token do servidor remoto. Com stdio, quem roda o processo JA tem a maquina —
 * nao ha o que autenticar. Exposto na internet, qualquer um descobre a URL e
 * usa suas tools. Bearer token é o minimo honesto.
 *
 * Vazio = servidor ABERTO. Aceitavel em localhost, inaceitavel no Render.
 */
// trim(): valor colado em painel de host costuma levar quebra de linha junto
// (`pbcopy` de um `cut` copia o \n). Com ela, nenhum Bearer bate nunca.
export const MCP_TOKEN = (process.env.MCP_TOKEN ?? '').trim();

/**
 * Limite da rota publica /public/mcp (a que a pagina web usa, sem token).
 * Uma pergunta no chat gasta de 2 a 6 requests (initialize, tools/list e uma
 * por tool chamada). 40 por minuto deixa conversar e barra script de abuso.
 */
export const PUBLIC_RATE_LIMIT = Number(process.env.PUBLIC_RATE_LIMIT ?? 40);
export const PUBLIC_RATE_WINDOW_MS = 60_000;

// ---------------------------------------------------------------------------
// AGENT (Modulo 8)
// ---------------------------------------------------------------------------

/**
 * URL do MCP server quando o agente fala HTTP. Vazio = o agente SOBE o server
 * em stdio como processo filho (modo local, igual ao Claude Code faz).
 * Preenchido = fala com o server remoto (o que esta no Render).
 */
export const MCP_URL = process.env.MCP_URL ?? '';

/**
 * Teto de iteracoes do agent loop.
 *
 * POR QUE EXISTE: o loop so termina quando o modelo para de pedir tool. Um
 * modelo confuso pode pedir a mesma tool pra sempre — custo infinito e nenhuma
 * resposta. Teto é a diferenca entre agente e loop infinito com API key.
 */
export const AGENT_MAX_ITERATIONS = Number(process.env.AGENT_MAX_ITER ?? 6);

/** Timeout por chamada de tool. Tool travada nao pode travar o agente. */
export const TOOL_TIMEOUT_MS = Number(process.env.TOOL_TIMEOUT_MS ?? 30_000);
