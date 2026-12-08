/**
 * http.ts — o MESMO MCP server, agora por Streamable HTTP.
 *
 * Uso local:   MCP_TOKEN=segredo node src/http.ts
 * Uso no host: o Render roda isto e injeta PORT no ambiente.
 *
 * ===========================================================================
 * ORDEM DE CHAMADAS (rastreie daqui)
 * ===========================================================================
 *   [carga do modulo]
 *     |-- import de mcp.ts            <== abre o banco (db) e expoe buildMcpServer
 *     |-- createMcpHandler(fabrica)   <== handler web-standard do SDK
 *     |-- warmUp()                    <== carrega o modelo ANTES de escutar
 *     |-- createServer(...).listen(PORT)
 *
 *   [por request]
 *     onRequest(req, res)
 *       |-- rotaDeSaude()      se GET /health  -> responde e para aqui
 *       |-- autorizar()        confere o Bearer token
 *       |-- toWebRequest()     converte req do Node em Request web-standard
 *       |-- handler.fetch()    <== o SDK faz TODO o JSON-RPC aqui dentro
 *       |-- enviarResposta()   escreve a Response web-standard no res do Node
 * ===========================================================================
 *
 * ---------------------------------------------------------------------------
 * STDIO vs STREAMABLE HTTP — a pergunta de entrevista
 * ---------------------------------------------------------------------------
 * stdio: o HOST sobe o server como processo FILHO e conversa por pipes. Uma
 *   instancia por cliente, vida curta, zero rede, zero autenticacao (quem roda
 *   o processo ja tem a maquina). É o transporte de MCP local.
 *
 * Streamable HTTP: o server é um processo INDEPENDENTE num endereco. Um POST
 *   carrega a mensagem JSON-RPC; a resposta vem como JSON unico ou como stream
 *   SSE quando o handler emite mensagens intermediarias (progresso, log). Vale
 *   pra servidor remoto, varios clientes e clientes que nao conseguem fazer
 *   spawn de processo — exatamente o caso do app Android.
 *
 * O QUE MUDA NO PROTOCOLO: nada. O mesmo `initialize`, `tools/list` e
 * `tools/call` do stdio. Transporte é envelope; o protocolo é o conteudo. É por
 * isso que buildMcpServer() é identico nos dois arquivos.
 *
 * O QUE MUDA NA SEGURANCA: tudo. Em stdio nao havia superficie exposta. Aqui
 * qualquer um que descubra a URL chama suas tools, consome sua CPU e seu
 * corpus. Daí o bearer token obrigatorio em producao.
 */

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { buildMcpServer, db } from './mcp.ts';
import { indexStats } from './db.ts';
import { warmUp } from './embeddings.ts';
import { PORT, MCP_TOKEN, EMBED_MODEL, PUBLIC_RATE_LIMIT, PUBLIC_RATE_WINDOW_MS } from './config.ts';

// ---------------------------------------------------------------------------
// HANDLER DO SDK
// ---------------------------------------------------------------------------

/**
 * `createMcpHandler` recebe uma FABRICA, nao um server pronto: em HTTP
 * stateless cada request pode ser servida por uma instancia nova. O custo é
 * baixo porque o caro (banco aberto, modelo carregado) vive fora da fabrica,
 * no escopo do modulo.
 *
 * A face do handler é `fetch(Request) -> Promise<Response>`, o padrao web.
 * Por isso o mesmo codigo roda em Node, em Deno ou num Worker: quem traduz
 * Node para web-standard é o `toWebRequest` logo abaixo, e so ele.
 */
const handler = createMcpHandler(() => buildMcpServer(), {
  onerror: (err) => console.error('[mcp] erro:', err.message),
});

// ---------------------------------------------------------------------------
// AUTENTICACAO
// ---------------------------------------------------------------------------

/**
 * Bearer token simples, comparado com o segredo do ambiente.
 *
 * POR QUE NAO OAUTH: o MCP preve OAuth 2.1 para servidores que agem em nome de
 * um usuario. Aqui o server é read-only sobre dados PUBLICOS (reviews da Play
 * Store); nao existe usuario nem permissao por pessoa. OAuth seria cerimonia
 * sem beneficio. Um token compartilhado responde a pergunta certa: "quem pode
 * gastar minha CPU?".
 *
 * MCP_TOKEN vazio = servidor ABERTO. Deixo isso possivel pra facilitar teste
 * em localhost, e logo um aviso no boot pra nao ir pro ar assim por descuido.
 */
function autorizar(req: IncomingMessage): boolean {
  if (!MCP_TOKEN) return true;
  const header = req.headers.authorization ?? '';
  const esperado = Buffer.from(`Bearer ${MCP_TOKEN}`);
  const recebido = Buffer.from(header.trim());
  // timingSafeEqual: comparar com === vaza, pelo tempo de resposta, quantos
  // caracteres do token ja bateram. Exige tamanhos iguais, dai o teste antes.
  return recebido.length === esperado.length && timingSafeEqual(recebido, esperado);
}

// ---------------------------------------------------------------------------
// PONTE NODE <-> WEB STANDARD
// ---------------------------------------------------------------------------

/** Le o corpo da request do Node inteiro na memoria. */
async function lerCorpo(req: IncomingMessage): Promise<Buffer> {
  const partes: Buffer[] = [];
  for await (const parte of req) partes.push(parte as Buffer);
  return Buffer.concat(partes);
}

/**
 * Converte o `IncomingMessage` do Node num `Request` web-standard.
 *
 * O `node:http` é anterior ao padrao web de Request/Response, entao os dois
 * mundos nao se falam direto. O SDK fala o padrao web; esta funcao é o unico
 * ponto de traducao do projeto.
 */
async function toWebRequest(req: IncomingMessage): Promise<Request> {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

  const headers = new Headers();
  for (const [nome, valor] of Object.entries(req.headers)) {
    if (valor === undefined) continue;
    for (const v of Array.isArray(valor) ? valor : [valor]) headers.append(nome, v);
  }

  const temCorpo = req.method !== 'GET' && req.method !== 'HEAD';
  const corpo = temCorpo ? await lerCorpo(req) : undefined;

  return new Request(url, {
    method: req.method,
    headers,
    // Uint8Array e nao Buffer: o padrao web nao conhece Buffer do Node.
    body: corpo && corpo.length > 0 ? new Uint8Array(corpo) : undefined,
  });
}

/**
 * Escreve uma `Response` web-standard no `ServerResponse` do Node.
 *
 * O corpo pode ser um stream (quando a resposta vira SSE), entao nao da pra
 * fazer `res.end(texto)`: canalizamos o ReadableStream web pro stream do Node.
 */
async function enviarResposta(response: Response, res: ServerResponse): Promise<void> {
  const headers: Record<string, string> = {};
  response.headers.forEach((valor, nome) => { headers[nome] = valor; });
  res.writeHead(response.status, headers);

  if (!response.body) { res.end(); return; }
  Readable.fromWeb(response.body as any).pipe(res);
}

// ---------------------------------------------------------------------------
// ROTAS
// ---------------------------------------------------------------------------

/**
 * GET /health — fora do protocolo MCP, de proposito.
 *
 * PARA QUE SERVE: o Render usa pra saber se o container subiu, e voce usa pra
 * saber, sem cliente MCP nenhum, se o indice foi junto na imagem e qual modelo
 * esta no ar. Falha de deploy mais comum: o servidor sobe e o banco vem vazio.
 * Esta rota mostra isso em um `curl`.
 */
function rotaDeSaude(res: ServerResponse): void {
  const stats = indexStats(db);
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({
    status: 'ok',
    modelo: EMBED_MODEL,
    autenticado: Boolean(MCP_TOKEN),
    indice: stats,
  }, null, 2));
}

// ---------------------------------------------------------------------------
// INTERFACE WEB (pasta web/)
// ---------------------------------------------------------------------------

/**
 * A pagina é estatica: o modelo de linguagem roda NO NAVEGADOR do visitante
 * (WebLLM + WebGPU), nao aqui. Este servidor so entrega os arquivos e as tools.
 * Por isso o host gratuito de 512MB aguenta: nenhum LLM roda no servidor.
 */
const WEB_DIR = join(process.cwd(), 'web');
const TIPOS: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
};

/** Devolve true se serviu um arquivo de web/. */
async function servirEstatico(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  if (req.method !== 'GET') return false;
  const caminho = new URL(req.url ?? '/', 'http://x').pathname;
  const relativo = caminho === '/' ? 'index.html' : caminho.slice(1);
  if (!TIPOS[extname(relativo)]) return false;
  // normalize + checagem de prefixo: impede `/../src/config.ts`.
  const arquivo = normalize(join(WEB_DIR, relativo));
  if (!arquivo.startsWith(WEB_DIR + sep)) return false;
  try {
    const corpo = await readFile(arquivo);
    res.writeHead(200, { 'content-type': TIPOS[extname(relativo)], 'cache-control': 'no-cache' });
    res.end(corpo);
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// ROTA PUBLICA DO MCP (/public/mcp)
// ---------------------------------------------------------------------------

/**
 * A pagina web precisa chamar as tools SEM token: qualquer token posto no
 * navegador vira publico no primeiro "ver codigo-fonte". Entao existem duas
 * portas pro MESMO servidor MCP:
 *   /mcp         com Bearer token, sem limite (Claude Code, agent.ts)
 *   /public/mcp  sem token, com limite de requests por IP (a pagina web)
 *
 * Expor sem token é aceitavel AQUI porque as tools sao read-only e o corpus é
 * de reviews publicos. O que o limite protege é a CPU do host gratuito.
 *
 * Janela fixa em memoria: simples e suficiente pra uma instancia so. Com
 * varias instancias o contador teria que ir pra um Redis.
 */
const contagemPorIp = new Map<string, { inicio: number; n: number }>();

function ipDe(req: IncomingMessage): string {
  // Atras do proxy do Render o IP real vem no x-forwarded-for (o primeiro).
  const fwd = req.headers['x-forwarded-for'];
  const primeiro = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(',')[0]?.trim();
  return primeiro || req.socket.remoteAddress || '?';
}

function dentroDoLimite(req: IncomingMessage): boolean {
  const agora = Date.now();
  const ip = ipDe(req);
  const atual = contagemPorIp.get(ip);
  if (!atual || agora - atual.inicio > PUBLIC_RATE_WINDOW_MS) {
    contagemPorIp.set(ip, { inicio: agora, n: 1 });
    // Limpeza preguicosa pra o Map nao crescer pra sempre.
    if (contagemPorIp.size > 5000) {
      for (const [k, v] of contagemPorIp) if (agora - v.inicio > PUBLIC_RATE_WINDOW_MS) contagemPorIp.delete(k);
    }
    return true;
  }
  atual.n++;
  return atual.n <= PUBLIC_RATE_LIMIT;
}

async function onRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    if (req.method === 'GET' && req.url?.startsWith('/health')) {
      rotaDeSaude(res);
      return;
    }

    if (await servirEstatico(req, res)) return;

    const publica = req.url?.startsWith('/public/mcp') ?? false;
    if (publica && !dentroDoLimite(req)) {
      res.writeHead(429, { 'content-type': 'application/json', 'retry-after': String(PUBLIC_RATE_WINDOW_MS / 1000) });
      res.end(JSON.stringify({ error: 'muitas requisicoes, espere um minuto' }));
      return;
    }

    if (!publica && !autorizar(req)) {
      // WWW-Authenticate é o cabecalho que diz ao cliente COMO se autenticar.
      res.writeHead(401, {
        'content-type': 'application/json',
        'www-authenticate': 'Bearer realm="app-intelligence"',
      });
      res.end(JSON.stringify({ error: 'token invalido ou ausente' }));
      return;
    }

    const request = await toWebRequest(req);
    const response = await handler.fetch(request, {
      // O handler NUNCA le header de autenticacao sozinho: quem autentica é o
      // codigo acima, e o resultado entra aqui. Separacao proposital do SDK.
      authInfo: MCP_TOKEN
        ? { token: MCP_TOKEN, clientId: 'app-intelligence', scopes: [] }
        : undefined,
    });
    await enviarResposta(response, res);
  } catch (err: any) {
    console.error('[http] erro nao tratado:', err?.message ?? err);
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'erro interno' }));
  }
}

// ---------------------------------------------------------------------------
// BOOT
// ---------------------------------------------------------------------------

if (!MCP_TOKEN) {
  console.warn('[http] AVISO: MCP_TOKEN vazio — servidor SEM autenticacao.');
}

// Aquecer antes de escutar: a primeira request nao deve pagar o carregamento
// do modelo. Trocamos uma partida mais lenta por latencia previsivel depois.
const ms = await warmUp();
console.log(`[http] modelo ${EMBED_MODEL} carregado em ${ms}ms`);
console.log(`[http] indice: ${JSON.stringify(indexStats(db))}`);

createServer((req, res) => { void onRequest(req, res); }).listen(PORT, () => {
  console.log(`[http] pagina em http://localhost:${PORT}/  | MCP: /mcp (token), /public/mcp (limite por IP) | saude: /health`);
});
