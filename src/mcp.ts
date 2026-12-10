/**
 * mcp.ts — MODULOS 6 e 7: Function Calling exposto via Model Context Protocol.
 *
 * Uso (manual, pra debug):   node src/mcp.ts
 * Uso real: registrado no Claude Code, que fala JSON-RPC com ele por stdio.
 *
 * ===========================================================================
 * ORDEM DE CHAMADAS (rastreie daqui)
 * ===========================================================================
 *   [carga do modulo]
 *     |-- openDb()                   <== abre o banco UMA vez, fica aberto
 *     |-- new McpServer(...)
 *     |-- registerTool('search_reviews', ...)
 *     |-- registerTool('get_app_overview', ...)
 *     |-- registerTool('get_review_by_id', ...)
 *     |-- registerTool('count_reviews_by_topic', ...)
 *     |-- server.connect(new StdioServerTransport())
 *
 *   [em runtime, quando o cliente chama uma tool]
 *     cliente manda tools/call  -> handler da tool
 *                                   |-- embedQuery()        (se semantica)
 *                                   |-- searchByVector()
 *                                   |-- formata e devolve { content: [...] }
 * ===========================================================================
 *
 * ---------------------------------------------------------------------------
 * O QUE O MCP RESOLVE, E POR QUE NAO É SO FUNCTION CALLING
 * ---------------------------------------------------------------------------
 * Function Calling é um FORMATO: voce descreve funcoes no corpo da request do
 * SEU codigo pro SEU modelo, o modelo pede execucao, o SEU codigo executa.
 * Funciona, mas o acoplamento é total: as tools vivem dentro da sua app, no
 * formato daquele provedor. Outra app nao usa, e trocar de provedor é reescrever.
 *
 * MCP é um PROTOCOLO: as tools viram um servidor independente com descoberta
 * (tools/list) e invocacao (tools/call) padronizadas sobre JSON-RPC 2.0.
 * Qualquer host que fale MCP — Claude Code, Claude Desktop, outro agente —
 * descobre e usa as mesmas tools sem saber nada da sua implementacao.
 *
 * TRES PAPEIS:
 *   HOST   — a aplicacao onde o usuario conversa (Claude Code). Dona do LLM.
 *   CLIENT — o pedaco do host que fala o protocolo, um por servidor conectado.
 *   SERVER — este arquivo. Expoe capacidades. Nao tem LLM nenhum dentro.
 *
 * TRES TIPOS DE CAPACIDADE:
 *   TOOLS     — acoes que o modelo decide chamar (é o que usamos aqui)
 *   RESOURCES — dados que o host le por URI, controlados pela app
 *   PROMPTS   — templates que o usuario invoca
 *
 * CICLO DE VIDA: o cliente manda `initialize` com a versao do protocolo e suas
 * capabilities; o servidor responde com as dele; so entao tools/list e
 * tools/call sao validos. É negociacao, nao suposicao.
 *
 * QUANDO MCP É OVERENGINEERING: um script seu que so voce roda. Ai Function
 * Calling direto é menos codigo e menos processo. MCP paga quando varios hosts
 * ou varias pessoas consomem as mesmas tools.
 *
 * DIRETO vs REST vs MCP:
 *   direto — mais rapido, zero rede, acoplado a uma app
 *   REST   — qualquer linguagem consome, mas VOCE escreve a descoberta, o
 *            schema, a doc, e o LLM nao sabe nada disso sem voce traduzir
 *   MCP    — descoberta e schema fazem parte do protocolo, e o host ja sabe
 *            converter pro formato de tool do modelo dele
 *
 * ---------------------------------------------------------------------------
 * REGRA DE OURO DO TRANSPORTE STDIO
 * ---------------------------------------------------------------------------
 * stdout é o CANAL DO PROTOCOLO. Um unico console.log corrompe o JSON-RPC e o
 * cliente desconecta. TODO log vai em console.error (stderr).
 */

import { McpServer } from '@modelcontextprotocol/server';
import { pathToFileURL } from 'node:url';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod/v4';
import { readFileSync } from 'node:fs';
import { openDb, searchByVector, countByTopic, indexStats, statsByApp } from './db.ts';
import { embedQuery } from './embeddings.ts';
import { regexDoTema } from './termos.ts';
import {
  TOP_K, MIN_SIMILARITY, COUNT_MIN_SIMILARITY, SEARCH_RELATIVE_CUT, APP_META_JSON, APP_IDS, CATEGORIAS,
} from './config.ts';

// Banco aberto uma vez no boot. Reabrir por chamada custaria carregar a
// extensao a cada request.
export const db = openDb();

/**
 * "Bumble" -> com.bumble.app. O modelo recebe so o enum de pacotes e precisa
 * adivinhar qual é qual; modelo pequeno erra e busca sem filtro. Listar o nome
 * junto do id na descricao do parametro resolve pra QUALQUER cliente MCP.
 * Nome curto = titulo da loja ate o primeiro ':', '-' ou '—'.
 */
function nomesDosApps(): string {
  let snaps: Record<string, any> = {};
  try { snaps = JSON.parse(readFileSync(APP_META_JSON, 'utf8')); } catch { /* sem snapshot */ }
  return APP_IDS.map((id) => {
    const titulo: string = snaps[id]?.title ?? snaps[id]?.play?.title ?? '';
    const curto = titulo.split(/\s*[:\-—–]\s*/)[0].trim();
    return curto ? `${curto} = ${id}` : id;
  }).join('; ');
}
const APP_NOMES = nomesDosApps();

/**
 * Tira nome de app da query. Medido na avaliacao com o Qwen2.5 3B: mesmo com
 * a regra "o app vai em app_id", ele mandou query "Banimento no Tinder". Na
 * busca isso puxa qualquer review que cite o Tinder; na contagem hibrida o
 * radical "tinde" casava metade da base. O filtro de app é app_id; a query é
 * so o tema.
 */
const NOMES_NA_QUERY = new RegExp(
  `\\b(${APP_NOMES.split('; ').map((par) => par.split(' = ')[0]).filter(Boolean)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`, 'gi');
function soOTema(query: string): string {
  const limpa = query.replace(NOMES_NA_QUERY, ' ').replace(/\b(no|na|do|da|de|em)\s*$/i, '').replace(/\s+/g, ' ').trim();
  return limpa || query; // query que era so o nome do app: melhor buscar com ela que com nada
}


/**
 * FABRICA DO SERVER.
 *
 * POR QUE ISTO É UMA FUNCAO E NAO CODIGO SOLTO NO MODULO:
 * agora existem DOIS transportes. `node src/mcp.ts` usa stdio (é o que o
 * Claude Code local fala); `node src/http.ts` usa Streamable HTTP (é o que o
 * Render hospeda e o app Android consome). O servidor em si — nome, versao,
 * tools — é identico nos dois casos.
 *
 * Em HTTP cada request pode construir uma instancia nova (stateless), por isso
 * o transporte recebe uma FABRICA e nao um objeto pronto. O banco (`db`) fica
 * fora da fabrica, no modulo, porque abrir SQLite por request seria desperdicio.
 */
export function buildMcpServer(): McpServer {
  const server = new McpServer({ name: 'app-intelligence', version: '0.1.0' });

  // ---------------------------------------------------------------------------
  // TOOL 1 — busca semantica
  // ---------------------------------------------------------------------------

  /**
   * A DESCRICAO DA TOOL É PROMPT. O modelo escolhe qual tool chamar lendo este
   * texto. Descricao vaga = tool selection errada. Por isso dizemos
   * explicitamente o que a tool NAO serve pra fazer: é assim que se evita que o
   * modelo use busca semantica pra tentar contar coisas.
   */
  server.registerTool(
    'search_reviews',
    {
      description:
        'Busca semantica em reviews da Google Play e da App Store. Devolve os reviews mais ' +
        'relevantes para uma pergunta em linguagem natural, com loja, nota, data e versao do app. ' +
        'Use para descobrir sobre O QUE os usuarios falam: reclamacoes, pedidos de feature, bugs. ' +
        'NAO use para contagens ou estatisticas do app inteiro: os resultados sao os mais ' +
        'relevantes da busca, nao uma amostra representativa. Para numeros, use get_app_overview.',
      inputSchema: z.object({
        query: z.string().describe(
          // SEM exemplos de tema aqui: medido, o Qwen2.5 7B copiou os exemplos
          // da descricao como se fossem achados dos reviews.
          'O tema da pergunta em linguagem natural, em portugues, SEM o nome do app (o app vai em app_id).'),
        top_k: z.number().int().min(1).max(30).optional().describe(`Quantos reviews devolver (default ${TOP_K})`),
        max_score: z.number().int().min(1).max(5).optional()
          .describe('Apenas reviews com nota menor ou igual a esta. Use 2 para focar em reclamacoes.'),
        min_score: z.number().int().min(1).max(5).optional()
          .describe('Apenas reviews com nota maior ou igual a esta. Use 4 para focar em elogios.'),
        app_id: z.enum(APP_IDS as [string, ...string[]]).optional()
          .describe(`Restringe a busca a UM app. Apps: ${APP_NOMES}. ` +
                    'Para comparar concorrentes, chame a tool uma vez por app.'),
        categoria: z.enum(Object.keys(CATEGORIAS) as [string, ...string[]]).optional()
          .describe('Restringe a uma categoria de apps: casais = apps para casais (Love8, Couple2, ' +
                    'Couple Joy, Between, Candle, Everlove); namoro = apps de encontro (Tinder, Bumble).'),
        store: z.enum(['play', 'ios']).optional()
          .describe('Restringe a UMA loja: play = Google Play (Android), ios = App Store (iPhone/iOS). ' +
                    'Para comparar Android vs iPhone, chame uma vez com cada.'),
      }),
    },
    async ({ query: bruta, top_k, max_score, min_score, app_id, store, categoria }) => {
      const query = soOTema(bruta);
      const questionVector = await embedQuery(query);
      const k = top_k ?? TOP_K;
      const appIds = categoria ? CATEGORIAS[categoria] : undefined;
      // Sem app_id, limite por app: com a base maior, o Tinder sozinho enchia o
      // top-K e uma pergunta comparativa so via um app.
      const nApps = app_id ? 1 : (appIds ?? APP_IDS).length;
      const retrieved = searchByVector(db, questionVector, k, {
        minSimilarity: MIN_SIMILARITY, maxScore: max_score, minScore: min_score, appId: app_id, store, appIds,
        maxPerApp: app_id ? undefined : Math.max(2, Math.ceil(k / Math.min(nApps, 3))),
      }).filter((chunk, _, todos) => chunk.similarity >= todos[0].similarity - SEARCH_RELATIVE_CUT);

      if (retrieved.length === 0) {
        return {
          content: [{
            type: 'text',
            text: `Nenhum review passou da similaridade minima (${MIN_SIMILARITY}) para "${query}". ` +
                  `Nao ha informacao suficiente no dataset sobre esse tema. ` +
                  `Dica: a busca compara a query com o TEXTO dos reviews; frases como um usuario ` +
                  `escreveria (primeira pessoa, concreto) encontram mais do que descricoes de analista.`,
          }],
        };
      }

      const body = retrieved.map((chunk, i) =>
        `[${i + 1}] app ${chunk.appId} | loja ${chunk.store} | similaridade ${chunk.similarity.toFixed(3)} | nota ${chunk.score}/5 | ` +
        `${chunk.date.slice(0, 10)} | review_id ${chunk.reviewId}\n${chunk.text}`,
      ).join('\n\n');

      return {
        content: [{
          type: 'text',
          text: `${retrieved.length} reviews relevantes (ordenados por similaridade semantica):\n\n${body}`,
        }],
      };
    },
  );

  // ---------------------------------------------------------------------------
  // TOOL 2 — numeros deterministicos
  // ---------------------------------------------------------------------------

  /**
   * POR QUE ESTA TOOL EXISTE SEPARADA DA BUSCA:
   * "quantos reviews de 1 estrela existem" é pergunta ARITMETICA. Se voce deixar
   * o LLM contar olhando chunks recuperados, ele conta os 8 que recebeu e
   * apresenta como se fosse o total — erro grave e confiante.
   * Consulta deterministica responde certo, sempre, com zero token de geracao.
   * Esse é o nucleo da sua tese: vetorial para "sobre o que", contagem para
   * "quanto". A escolha é da TOOL LAYER, nao do modelo.
   */
  server.registerTool(
    'get_app_overview',
    {
      description:
        'Numeros exatos e deterministicos QUEBRADOS POR APP E POR LOJA (Google Play e ' +
        'App Store), de todos os apps da base de uma vez: quantos reviews cada app tem, ' +
        'nota media, quantos negativos (1-2 estrelas) e quantos positivos (4-5 estrelas), ' +
        'mais as estatisticas globais de cada app em cada loja (nota, total de ratings, ' +
        'instalacoes so na Play). ' +
        'Sem parametro devolve a tabela de todos os apps juntos; com categoria, so os apps dela. ' +
        'Use SEMPRE que a pergunta envolver quantidade, contagem, media, proporcao ou ' +
        'comparacao numerica entre apps. NUNCA tente contar usando search_reviews.',
      inputSchema: z.object({
        categoria: z.enum(Object.keys(CATEGORIAS) as [string, ...string[]]).optional()
          .describe('Restringe a tabela e o ranking a uma categoria de apps (casais ou namoro).'),
      }),
    },
    async ({ categoria }) => {
      const dbStats = indexStats(db);
      const daCategoria = categoria ? new Set(CATEGORIAS[categoria]) : null;
      const appStats = statsByApp(db).filter((app) => !daCategoria || daCategoria.has(app.app_id));

      let snaps: Record<string, any> = {};
      try { snaps = JSON.parse(readFileSync(APP_META_JSON, 'utf8')); } catch { /* sem snapshot */ }

      const lines = [
        'DATASET LOCAL (indexado para busca semantica)' + (categoria ? ` — so apps da categoria ${categoria}` : ''),
        `  reviews indexados (base toda): ${dbStats.reviews} | chunks: ${dbStats.chunks} | apps${categoria ? ' nesta categoria' : ''}: ${new Set(appStats.map((app) => app.app_id)).size}`,
        `  modelo de embedding: ${dbStats.model} (${dbStats.dimensions} dimensoes)`,
        '',
      ];

      // RANKING PRONTO, antes da tabela. Comparar 16 linhas e achar o maior é
      // trivial em codigo e dificil pra modelo pequeno (medido: o 3B apontava
      // Bumble 66% quando o maior era Tinder 79%). Ordenar é trabalho da tool.
      const nomeCurto = (id: string) =>
        String(snaps[id]?.title ?? snaps[id]?.play?.title ?? id).split(/\s*[:\-—–]\s*/)[0];
      lines.push('RANKING — % de reviews negativos (1-2*) no dataset local, do maior pro menor:');
      for (const loja of ['ios', 'play'] as const) {
        const ordenados = appStats
          .filter((app) => app.store === loja && Number(app.reviews) > 0)
          .map((app) => ({ app, p: Number(app.negative_count) / Number(app.reviews) }))
          .sort((a, b) => b.p - a.p);
        lines.push(`  ${loja === 'ios' ? 'App Store' : 'Google Play'}: ` + ordenados
          .map(({ app, p }) => `${nomeCurto(app.app_id)} ${Math.round(p * 100)}% (${app.negative_count}/${app.reviews})`)
          .join(', '));
      }

      lines.push('', 'POR APP E LOJA — numeros exatos do dataset local vs numeros globais da loja:');

      const lojaNome = { play: 'Google Play', ios: 'App Store' } as const;
      // Porcentagem PRONTA: proporcao é aritmetica, e aritmetica é da tool.
      // Medido: o Qwen2.5 3B recebia so as contagens e apontava o app errado
      // como o de maior proporcao de negativos.
      const pct = (parte: number, total: number) => `${total ? Math.round((100 * Number(parte)) / Number(total)) : 0}%`;
      let ultimoApp = '';
      for (const app of appStats) {
        const entry = snaps[app.app_id] ?? {};
        // Formato antigo de app-meta.json: snapshot da Play direto no appId.
        const snap = (entry.play || entry.ios ? entry[app.store] : app.store === 'play' ? entry : null) ?? {};
        if (app.app_id !== ultimoApp) {
          lines.push(`  ${entry.title ?? snap.title ?? app.app_id} (${app.app_id})`);
          ultimoApp = app.app_id;
        }
        lines.push(
          `    [${lojaNome[app.store as 'play' | 'ios'] ?? app.store}] local: ${app.reviews} reviews | ` +
          `nota media ${app.avg_score} | negativos (1-2*): ${app.negative_count} (${pct(app.negative_count, app.reviews)}) | ` +
          `positivos (4-5*): ${app.positive_count} (${pct(app.positive_count, app.reviews)})`,
          `      global: nota ${snap.score?.toFixed?.(2) ?? '?'} | ${snap.ratings ?? '?'} ratings` +
          (app.store === 'play' ? ` | instalacoes ${snap.installs ?? '?'}` : ''),
        );
      }

      lines.push(
        '',
        'ATENCAO SOBRE INTERPRETACAO: o dataset local tem apenas os reviews MAIS RECENTES ' +
        'em pt-br de cada loja, e so os com texto util foram indexados. Reclamacao esta super-representada ' +
        'em relacao ao app inteiro. Use os numeros locais para comparar temas entre apps, ' +
        'e os numeros globais para falar da reputacao real de cada app. NAO apresente a ' +
        'contagem local como se fosse o total do app.',
      );

      return { content: [{ type: 'text', text: lines.join('\n') }] };
    },
  );

  // ---------------------------------------------------------------------------
  // TOOL 3 — lookup exato
  // ---------------------------------------------------------------------------

  /**
   * Busca por id, nao por similaridade. Serve pro host verificar uma citacao:
   * o modelo cita review_id X, o usuario (ou o proprio modelo) puxa o texto
   * integral. É o que fecha o ciclo de GROUNDING verificavel.
   *
   * Note o tratamento de nao-encontrado: devolvemos texto explicativo em vez de
   * estourar excecao. Tool que lanca erro por input valido-mas-sem-resultado
   * faz o modelo entrar em loop de retry.
   */
  server.registerTool(
    'get_review_by_id',
    {
      description:
        'Devolve o texto completo e os metadados de um review especifico pelo seu review_id. ' +
        'Use para verificar uma citacao feita por search_reviews.',
      inputSchema: z.object({
        review_id: z.string().describe('O review_id retornado por search_reviews'),
      }),
    },
    async ({ review_id }) => {
      const rows = db.prepare(`
        SELECT review_id, chunk_index, text, score, date, app_version, app_id, store
        FROM meta WHERE review_id = ? ORDER BY chunk_index
      `).all(review_id) as any[];

      if (rows.length === 0) {
        return {
          content: [{ type: 'text', text: `Nenhum review indexado com review_id "${review_id}".` }],
        };
      }

      const firstRow = rows[0];
      const fullText = rows.map((row) => row.text).join(" ");
      return {
        content: [{
          type: 'text',
          text: `review_id: ${firstRow.review_id}\napp: ${firstRow.app_id} | loja: ${firstRow.store}\nnota: ${firstRow.score}/5\ndata: ${firstRow.date}\n` +
                `versao do app: ${firstRow.app_version ?? "desconhecida"}\nchunks: ${rows.length}\n\n${fullText}`,
        }],
      };
    },
  );

  // ---------------------------------------------------------------------------
  // TOOL 4 — tamanho do tema por app (semantica + contagem deterministica)
  // ---------------------------------------------------------------------------

  /**
   * A busca devolve os K reviews MAIS PARECIDOS, e K é pequeno de proposito
   * (cabe no contexto do modelo). Medido no chat web: "Love8 3, Couple2 2"
   * aparecia como se fosse o tamanho da reclamacao, quando era so o que coube
   * no top-K. Esta tool varre a base inteira e CONTA, por app e loja, quantos
   * reviews passam do limite de similaridade, com o total ao lado. A contagem é
   * feita em codigo; o modelo so le o ranking pronto.
   */
  server.registerTool(
    'count_reviews_by_topic',
    {
      description:
        'Conta, na base INTEIRA, quantos reviews de cada app e de cada loja falam de um tema, ' +
        'com o total de reviews do app e a porcentagem. Use para comparar o TAMANHO de uma ' +
        'reclamacao ou pedido entre apps ("qual app tem mais reclamacao de X", "X é maior no ' +
        'Tinder ou no Bumble"). Para ver O QUE os usuarios dizem, use search_reviews.',
      inputSchema: z.object({
        query: z.string().describe(
          'O tema, escrito como um usuario escreveria no review, em portugues, sem nome de app.'),
        categoria: z.enum(Object.keys(CATEGORIAS) as [string, ...string[]]).optional()
          .describe('casais = apps para casais; namoro = Tinder e Bumble.'),
        store: z.enum(['play', 'ios']).optional().describe('play = Google Play, ios = App Store.'),
        max_score: z.number().int().min(1).max(5).optional()
          .describe('Conta so reviews com nota menor ou igual a esta. Use 2 para reclamacoes.'),
      }),
    },
    async ({ query: bruta, categoria, store, max_score }) => {
      const query = soOTema(bruta);
      const questionVector = await embedQuery(query);
      const linhas = countByTopic(db, questionVector, COUNT_MIN_SIMILARITY, {
        store, maxScore: max_score, appIds: categoria ? CATEGORIAS[categoria] : undefined,
      }, regexDoTema(query));
      let snaps: Record<string, any> = {};
      try { snaps = JSON.parse(readFileSync(APP_META_JSON, 'utf8')); } catch { /* sem snapshot */ }
      const nome = (id: string) => String(snaps[id]?.title ?? snaps[id]?.play?.title ?? id).split(/\s*[:\-—–]\s*/)[0];
      const loja = (s: string) => (s === 'ios' ? 'App Store' : 'Google Play');
      const pct = (l: { matches: number; total: number }) => (l.total ? (100 * l.matches) / l.total : 0);
      const ordenadas = [...linhas].sort((a, b) => pct(b) - pct(a) || b.matches - a.matches);
      const total = linhas.reduce((soma, l) => soma + l.matches, 0);
      if (!total) {
        return { content: [{ type: 'text', text:
          `Nenhum review passou da similaridade ${COUNT_MIN_SIMILARITY} para "${query}". ` +
          'Reescreva o tema como um usuario escreveria no review.' }] };
      }
      const texto = [
        `TEMA: "${query}" | similaridade minima ${COUNT_MIN_SIMILARITY} e pelo menos uma palavra do tema no texto` +
          (max_score ? ` | so reviews com nota <= ${max_score}` : ''),
        `${total} reviews na base falam disso.`,
        '',
        'RANKING — % dos reviews de cada app/loja que falam do tema (do maior pro menor):',
        ...ordenadas.map((l) =>
          `  ${nome(l.appId)} (${l.appId}) [${loja(l.store)}]: ${l.matches} de ${l.total} reviews (${Math.round(pct(l))}%)`),
        '',
        'O total é TODOS os reviews coletados do app naquela loja (todas as notas). ' +
        'É contagem por similaridade semantica: aproximada, boa para comparar apps entre si.',
      ].join('\n');
      return { content: [{ type: 'text', text: texto }] };
    },
  );

  return server;
}

// ---------------------------------------------------------------------------
// ENTRADA STDIO
// ---------------------------------------------------------------------------

/**
 * Nenhuma tool aqui ESCREVE nada: tudo read-only. Isso é decisao de seguranca,
 * nao preguica. O conteudo dos reviews entra no contexto do modelo e pode
 * conter prompt injection; se o modelo for induzido a chamar uma tool, o pior
 * que ele consegue fazer é uma busca. Principio do menor privilegio aplicado a
 * tool layer.
 *
 * O GUARD de entrypoint existe porque este arquivo agora é TAMBEM importado
 * pelo http.ts. Sem ele, subir o servidor HTTP tentaria falar stdio ao mesmo
 * tempo e corromperia os dois canais.
 */
const isEntrypoint =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  console.error(`[app-intelligence] banco: ${JSON.stringify(indexStats(db))}`);
  await buildMcpServer().connect(new StdioServerTransport());
  console.error('[app-intelligence] MCP server pronto no stdio');
}
