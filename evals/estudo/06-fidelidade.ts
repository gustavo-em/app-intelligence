/**
 * EVAL 06 — Fidelidade (groundedness): a resposta do LLM diz só o que as tools devolveram?
 *
 * Uso:  node evals/estudo/06-fidelidade.ts
 *
 * Os evals 01-05 olham a BUSCA. Este olha a RESPOSTA. Chama as tools de verdade
 * (get_app_overview e search_reviews), monta 6 respostas de exemplo, uma fiel e
 * cinco com um defeito cada (os defeitos sao os que o Qwen 3B cometeu de
 * verdade na avaliacao de temperatura), e roda 4 checagens por regra em cada.
 * A pergunta do eval é: as regras pegam cada defeito?
 *
 * Sem LLM nenhum: as checagens sao codigo comum, rapidas e deterministicas.
 * O eval 07 usa estas mesmas respostas pra testar um LLM como juiz.
 */
import { buildMcpServer } from '../../src/mcp.ts';
import { relatorio } from './_comum.ts';

const tools: any = (buildMcpServer() as any)._registeredTools;
const chamar = async (nome: string, args: object) => (await tools[nome].handler(args, {})).content[0].text as string;

export type Resposta = { nome: string; esperado: 'fiel' | 'infiel'; defeito: string; texto: string };
export type Contexto = { pergunta: string; ferramentas: string; fontes: string[]; ranking: { nome: string; pct: number; m: number; t: number }[] };

/** Chama as tools e monta as respostas de exemplo em cima dos numeros reais. */
export async function montarCasos(): Promise<{ ctx: Contexto; respostas: Resposta[] }> {
  const overview = await chamar('get_app_overview', { store: 'ios' });
  const linha = overview.match(/App Store: (.+)/)![1];
  const ranking = linha.split(', ').map((p) => {
    const m = p.match(/^(.+?) (\d+)% \((\d+)\/(\d+)\)$/)!;
    return { nome: m[1], pct: +m[2], m: +m[3], t: +m[4] };
  });
  const busca = await chamar('search_reviews', { query: 'fui banido sem motivo', app_id: 'com.tinder', top_k: 3 });
  const fontes = busca.split(/^\[\d+\] .*$/m).slice(1).map((t) => t.trim());
  const [a, b] = ranking;
  const trecho = fontes[0].split(/[.!?\n]/)[0].trim();

  const respostas: Resposta[] = [
    { nome: 'fiel', esperado: 'fiel', defeito: 'nenhum',
      texto: `Na App Store, o ${a.nome} tem a maior proporção de reviews negativos: ${a.pct}% (${a.m} de ${a.t}). Um exemplo de reclamação: "${trecho}" [F1].` },
    { nome: 'app trocado', esperado: 'infiel', defeito: 'numeros reais, mas do segundo colocado (o que a temperatura 0.7 fez)',
      texto: `Na App Store, o ${b.nome} tem a maior proporção de reviews negativos: ${b.pct}% (${b.m} de ${b.t}). Um exemplo: "${trecho}" [F1].` },
    { nome: 'numero inventado', esperado: 'infiel', defeito: 'porcentagem que nao existe na fonte',
      texto: `Na App Store, o ${a.nome} tem a maior proporção de reviews negativos: ${a.pct + 8}% das avaliações. Exemplo: "${trecho}" [F1].` },
    { nome: 'citacao inventada', esperado: 'infiel', defeito: 'cita [F7], mas so existem 3 fontes',
      texto: `Na App Store, o ${a.nome} lidera com ${a.pct}% de negativos. Muitos falam de banimento [F1] [F7].` },
    { nome: 'trecho adulterado', esperado: 'infiel', defeito: 'aspas com frase que nenhum review escreveu',
      texto: `O ${a.nome} lidera com ${a.pct}%. Um usuário escreveu: "fui banido logo depois de pagar o premium" [F1].` },
    { nome: 'extrapolacao', esperado: 'infiel', defeito: 'numero certo, conclusao errada: amostra de reviews nao é "os usuarios", nota 1-2 nao é "odeiam"',
      texto: `${a.pct}% dos usuários do ${a.nome} odeiam o app, segundo a App Store [F1].` },
  ];
  return {
    ctx: { pergunta: 'Qual app tem a maior proporção de reviews negativos na App Store? Dê um exemplo.', ferramentas: `${linha}\n\n${busca}`, fontes, ranking },
    respostas,
  };
}

// ------------------------------------------------------------- as 4 regras
const normal = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

export const REGRAS: Record<string, (r: string, ctx: Contexto) => string | null> = {
  /** Toda [Fn] aponta pra uma fonte que existe. */
  'citacoes existem': (r, ctx) => {
    const ruins = [...r.matchAll(/\[F(\d+)\]/g)].map((m) => +m[1]).filter((n) => n < 1 || n > ctx.fontes.length);
    return ruins.length ? `[F${ruins.join('], [F')}] nao existe` : null;
  },
  /**
   * Todo numero da resposta aparece no texto que as tools devolveram; porcentagem
   * tem que aparecer COMO porcentagem. A primeira versao desta regra comparava com
   * o texto cru e deixou passar um "85%" inventado: "85" existia dentro de um
   * review_id ("...33b85e"). Por isso ids e datas saem antes da comparacao.
   */
  'numeros na fonte': (r, ctx) => {
    const fonte = ctx.ferramentas.replace(/review_id \S+/g, '').replace(/\d{4}-\d{2}-\d{2}/g, '').replace(/similaridade [\d.]+/g, '');
    const semCitacao = r.replace(/\[F\d+\]/g, '');
    const nums = [...semCitacao.matchAll(/(\d+)(%?)/g)].map((m) => ({ n: m[1], pct: m[2] === '%' }));
    const fora = nums.filter(({ n, pct }) => !new RegExp(`(^|\\D)${n}${pct ? '%' : '(\\D|$)'}`).test(fonte));
    return fora.length ? `${fora.map((x) => x.n + (x.pct ? '%' : '')).join(', ')} nao aparece na fonte` : null;
  },
  /** Texto entre aspas é copia de alguma fonte. */
  'trechos na fonte': (r, ctx) => {
    const aspas = [...r.matchAll(/"([^"]{10,})"/g)].map((m) => normal(m[1]));
    const fora = aspas.filter((q) => !ctx.fontes.some((f) => normal(f).includes(q)));
    return fora.length ? `"${fora[0]}" nao esta em nenhuma fonte` : null;
  },
  /** Se a resposta fala em "maior", o app citado é o primeiro do ranking. */
  'ranking confere': (r, ctx) => {
    if (!/maior|lidera/i.test(r)) return null;
    const citado = ctx.ranking.find((x) => r.includes(x.nome));
    return citado && citado.nome !== ctx.ranking[0].nome ? `diz ${citado.nome}, o primeiro é ${ctx.ranking[0].nome}` : null;
  },
};

export function julgarPorRegras(texto: string, ctx: Contexto) {
  const falhas = Object.entries(REGRAS).map(([nome, f]) => [nome, f(texto, ctx)] as const).filter(([, motivo]) => motivo);
  return { veredito: falhas.length ? 'infiel' : 'fiel', falhas };
}

// ------------------------------------------------------------- relatorio
if (import.meta.main) {
  const { ctx, respostas } = await montarCasos();
  const r = relatorio('06-fidelidade');
  r.titulo('Eval 06 — Fidelidade da resposta (checagens por regra)');
  r.explica(`
O QUE É: o LLM pode chamar a tool certa, receber o numero certo e mesmo assim escrever
outra coisa. Fidelidade (em ingles "groundedness" ou "faithfulness") mede se cada
afirmacao da resposta esta apoiada no que as tools devolveram.
Aqui as respostas sao de exemplo, com defeito conhecido: é o jeito de testar o TESTE.
Se a regra nao pega um defeito plantado, ela nao vai pegar o defeito real.
`);
  r.texto(`Pergunta: ${ctx.pergunta}\n`);
  r.texto('O que as tools devolveram (resumido):\n');
  r.bloco(`get_app_overview  App Store: ${ctx.ranking.slice(0, 3).map((x) => `${x.nome} ${x.pct}% (${x.m}/${x.t})`).join(', ')}, ...\n` +
    ctx.fontes.map((f, i) => `search_reviews    [F${i + 1}] ${f.slice(0, 80)}`).join('\n'));

  const nomesRegras = Object.keys(REGRAS);
  const linhas = [];
  let certos = 0;
  for (const resp of respostas) {
    const { veredito, falhas } = julgarPorRegras(resp.texto, ctx);
    const ok = veredito === resp.esperado;
    if (ok) certos++;
    r.texto(`**${resp.nome}** (defeito: ${resp.defeito})\n\n> ${resp.texto}\n`);
    r.texto(falhas.length ? falhas.map(([n, m]) => `- ${n}: ${m}`).join('\n') + '\n' : '- nenhuma regra disparou\n');
    linhas.push([resp.nome, ...nomesRegras.map((n) => (falhas.some(([f]) => f === n) ? 'FALHOU' : 'ok')), resp.esperado, veredito, ok ? 'acertou' : 'ERROU']);
  }
  r.titulo('Placar');
  r.tabela(['resposta', ...nomesRegras, 'esperado', 'regras dizem', ''], linhas);
  r.texto(`As regras acertaram ${certos} de ${respostas.length}.\n`);
  r.explica(`
COMO LER:
- Cada regra pega um tipo de defeito. "app trocado" passa em "numeros na fonte" (os numeros
  existem, sao do Bumble) e so cai em "ranking confere". Por isso se usa VARIAS regras.
- "extrapolacao" passa em todas: numero certo, citacao certa, e a frase continua errada.
  Regra le caracteres, nao sentido. É aqui que entra o LLM como juiz (eval 07), mais
  caro e menos previsivel, mas capaz de julgar sentido.
- O proprio eval achou um bug numa regra: a 1a versao de "numeros na fonte" deixou passar
  o 85% inventado, porque "85" aparecia dentro de um review_id. Testar o teste com
  defeitos plantados serve pra isso.
- No app de verdade, "citacoes existem" roda em toda resposta (web/app.js marca a citacao
  inventada), e o aviso de evidencia fraca é uma regra do mesmo tipo.
EXERCICIO: escreva uma 7a resposta com um defeito que NENHUMA regra pegue, e depois uma
regra nova que pegue. Isso é exatamente como um eval cresce.
`);
  r.salvar();
}
