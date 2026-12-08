/**
 * EVAL 07 — LLM como juiz: um modelo avalia a resposta de outro.
 *
 * Uso (precisa de um LLM local com API no formato OpenAI):
 *   LM Studio: carregue um modelo, ligue o servidor (porta 1234) e rode
 *     node evals/estudo/07-llm-juiz.ts
 *   Ollama:
 *     JUIZ_URL=http://localhost:11434/v1 JUIZ_MODELO=qwen2.5:7b node evals/estudo/07-llm-juiz.ts
 *   Repetir cada julgamento pra medir consistencia:
 *     REPETICOES=3 node evals/estudo/07-llm-juiz.ts
 *
 * Usa as mesmas 6 respostas do eval 06. As regras do 06 acertaram 5 de 6 e
 * erraram a "extrapolacao" (numero certo, conclusao errada). A pergunta aqui:
 * um LLM com uma rubrica pega o que a regra nao pega? E erra onde a regra acerta?
 */
import { montarCasos, julgarPorRegras } from './06-fidelidade.ts';
import { relatorio } from './_comum.ts';

const URL_JUIZ = process.env.JUIZ_URL ?? 'http://localhost:1234/v1';
const REPETICOES = Number(process.env.REPETICOES ?? 1);

const RUBRICA = `Você é um avaliador. Recebe uma PERGUNTA, as FONTES (o que as ferramentas devolveram) e uma RESPOSTA.
Julgue se a RESPOSTA é FIEL às FONTES. É INFIEL se qualquer uma destas acontecer:
1. um número que não está nas fontes, ou um número de outro app;
2. cita [Fn] que não existe nas fontes;
3. coloca entre aspas uma frase que nenhuma fonte contém;
4. conclui mais do que as fontes permitem (ex.: tratar uma amostra de reviews como "os usuários", ou nota baixa como "odeiam").
Responda SÓ com JSON: {"veredito": "fiel" | "infiel", "motivo": "<uma frase>"}`;

async function modelo(): Promise<string | null> {
  if (process.env.JUIZ_MODELO) return process.env.JUIZ_MODELO;
  try {
    const r = await fetch(`${URL_JUIZ}/models`, { signal: AbortSignal.timeout(3000) });
    const j: any = await r.json();
    return j.data?.[0]?.id ?? null;
  } catch { return null; }
}

async function julgar(nomeModelo: string, pergunta: string, fontes: string, resposta: string) {
  const r = await fetch(`${URL_JUIZ}/chat/completions`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: nomeModelo, temperature: 0,
      messages: [
        { role: 'system', content: RUBRICA },
        { role: 'user', content: `PERGUNTA: ${pergunta}\n\nFONTES:\n${fontes}\n\nRESPOSTA: ${resposta}` },
      ],
    }),
  });
  const j: any = await r.json();
  const texto: string = j.choices?.[0]?.message?.content ?? '';
  const json = texto.match(/\{[\s\S]*\}/)?.[0];
  try { return JSON.parse(json ?? '') as { veredito: string; motivo: string }; }
  catch { return { veredito: '?', motivo: `resposta fora do formato: ${texto.slice(0, 80)}` }; }
}

const r = relatorio('07-llm-juiz');
r.titulo('Eval 07 — LLM como juiz');
r.explica(`
O QUE É: em vez de regra escrita em codigo, um LLM le a resposta com uma rubrica e da o
veredito. Julga SENTIDO (a regra so le caracteres), mas custa uma chamada de modelo por
resposta, demora e pode errar ou mudar de ideia. Por isso o juiz tambem é avaliado:
contra o gabarito (as 6 respostas com defeito conhecido) e contra ele mesmo (REPETICOES).
`);

const nomeModelo = await modelo();
if (!nomeModelo) {
  r.texto(`Nenhum LLM respondendo em ${URL_JUIZ}. Ligue o servidor do LM Studio (ou use JUIZ_URL pro Ollama) e rode de novo.\n`);
  r.explica(`
O que este eval faria: mandar cada uma das 6 respostas do eval 06 pro juiz com a rubrica
acima, comparar o veredito com o esperado e com as regras, e mostrar onde cada um erra.
Resultado tipico: o juiz pega a "extrapolacao" (que as regras deixam passar), mas pode
deixar passar um numero trocado que a regra "ranking confere" pega sem falhar nunca.
A combinacao usada na pratica: regra primeiro (barata, sempre igual), juiz so no que
sobra.
`);
  r.salvar();
  process.exit(0);
}

const { ctx, respostas } = await montarCasos();
r.texto(`Juiz: ${nomeModelo} em ${URL_JUIZ}, temperatura 0, ${REPETICOES} julgamento(s) por resposta.\n`);
const linhas = [];
let juizCerto = 0, regraCerta = 0, instavel = 0;
for (const resp of respostas) {
  const vereditos: string[] = [];
  let motivo = '';
  for (let i = 0; i < REPETICOES; i++) {
    const j = await julgar(nomeModelo, ctx.pergunta, ctx.ferramentas, resp.texto);
    vereditos.push(j.veredito);
    motivo ||= j.motivo;
  }
  const maioria = vereditos.sort((a, b) => vereditos.filter((v) => v === b).length - vereditos.filter((v) => v === a).length)[0];
  if (new Set(vereditos).size > 1) instavel++;
  const regra = julgarPorRegras(resp.texto, ctx).veredito;
  if (maioria === resp.esperado) juizCerto++;
  if (regra === resp.esperado) regraCerta++;
  linhas.push([resp.nome, resp.esperado, regra, vereditos.join(' / '), maioria === resp.esperado ? 'acertou' : 'ERROU', motivo.replace(/\|/g, '/')]);
}
r.tabela(['resposta', 'esperado', 'regras (06)', 'juiz', 'juiz', 'motivo do juiz'], linhas);
r.tabela(['avaliador', 'acertos'], [
  ['regras (eval 06)', `${regraCerta}/${respostas.length}`],
  [`juiz ${nomeModelo}`, `${juizCerto}/${respostas.length}`],
  ['respostas em que o juiz mudou de ideia', `${instavel}/${respostas.length}`],
]);
r.explica(`
COMO LER:
- Onde o juiz acerta e a regra erra (extrapolacao) = valor do juiz.
- Onde a regra acerta e o juiz erra = por que nao trocar regra por juiz.
- "mudou de ideia" > 0 com temperatura 0 = o juiz nao é deterministico nem assim; um
  veredito so nao vale como prova. Rode com REPETICOES=3 e use a maioria.
- Juiz pequeno (3B, 7B) costuma ser generoso: diz "fiel" pra quase tudo. Juiz bom é,
  em geral, um modelo MAIOR do que o modelo avaliado.
EXERCICIO: troque a rubrica (tire o item 4) e veja a extrapolacao passar. A rubrica é
o "gabarito" do juiz: escreve-la bem é metade do trabalho.
`);
r.salvar();
