/**
 * EVAL 02 — Metricas de busca (retrieval): precision@k, recall@k, MRR, nDCG.
 *
 * Uso:  node evals/estudo/02-metricas-busca.ts
 *
 * Avalia SO a busca, sem LLM. Pra cada pergunta com gabarito, olha os reviews
 * que a busca devolveu e marca cada um como do tema (✓) ou nao (✗). As quatro
 * metricas resumem essa fila de ✓/✗ de jeitos diferentes. Primeiro faz uma
 * pergunta "na mao", passo a passo; depois a media das 46.
 */
import { CASOS } from '../perguntas.ts';
import { buscar, embedQuery, universo, pct, num, relatorio } from './_comum.ts';

type Fila = boolean[]; // true = review do tema, na ordem da busca

const precisao = (f: Fila) => (f.length ? f.filter(Boolean).length / f.length : 0);
/** Recall@k contra o que CABE no top-k: com 300 reviews do tema e k=8, o maximo seria 8/300. */
const recallAlcancavel = (f: Fila, relevantes: number, k: number) => (relevantes ? f.filter(Boolean).length / Math.min(k, relevantes) : 0);
const rr = (f: Fila) => { const i = f.indexOf(true); return i < 0 ? 0 : 1 / (i + 1); };
function ndcg(f: Fila, relevantes: number, k: number) {
  const dcg = f.reduce((s, ok, i) => s + (ok ? 1 / Math.log2(i + 2) : 0), 0);
  const ideal = Array.from({ length: Math.min(k, relevantes) }, (_, i) => 1 / Math.log2(i + 2)).reduce((a, b) => a + b, 0);
  return ideal ? dcg / ideal : 0;
}

const r = relatorio('02-metricas-busca');
r.titulo('Eval 02 — Metricas de busca');
r.explica(`
O QUE É: a busca devolve uma fila ordenada de reviews. O gabarito (regex escrita a mao
em evals/perguntas.ts) diz quais sao do tema. Cada metrica responde uma pergunta:
  precision@k  dos que voltaram, quantos prestam?            (lixo na resposta)
  recall@k     dos que existem, quantos vieram?              (coisa boa que ficou de fora)
  MRR          em que posicao aparece o PRIMEIRO acerto?     (1 = logo no topo)
  nDCG@k       acerto no topo vale mais que acerto no fim?   (qualidade da ORDEM)
`);

// ---------------------------------------------------------------- na mao
const exemplo = CASOS.find((c) => c.id === 9)!;
const v = await embedQuery(exemplo.query);
const tudo = universo(v, exemplo);
const relevantesEx = tudo.filter((l) => exemplo.gabarito!.test(l.text.toLowerCase())).length;
const res = buscar(v, exemplo);
const filaEx = res.map((c) => exemplo.gabarito!.test(c.text.toLowerCase()));

r.titulo(`Passo a passo: "${exemplo.query}"`);
r.tabela(['pos', 'similaridade', 'do tema?', 'review'], res.map((c, i) => [i + 1, num(c.similarity), filaEx[i] ? '✓' : '✗', c.text.slice(0, 70).replace(/\|/g, '/').replace(/\s+/g, ' ')]));
const acertos = filaEx.filter(Boolean).length;
r.bloco([
  `reviews do tema na base (gabarito):   ${relevantesEx}`,
  `precision@${res.length}  = acertos / devolvidos      = ${acertos}/${res.length} = ${pct(precisao(filaEx))}`,
  `recall@${res.length}     = acertos / min(k, do tema) = ${acertos}/${Math.min(res.length, relevantesEx)} = ${pct(recallAlcancavel(filaEx, relevantesEx, res.length))}`,
  `MRR         = 1 / posicao do 1o ✓      = ${num(rr(filaEx), 2)}`,
  `nDCG        = soma(✓ / log2(pos+1)) / mesma soma com todos ✓ no topo = ${num(ndcg(filaEx, relevantesEx, res.length), 2)}`,
].join('\n'));
r.explica(`
Esta pergunta é uma das dificeis: "nao consigo entrar na minha conta" puxa "nao consigo
CRIAR conta" e "nao consigo APAGAR conta". Mesmas palavras, outro problema, similaridade
0.88 e mesmo assim ✗. Cosseno alto nao garante resposta certa: por isso existe gabarito.
`);

// ---------------------------------------------------------------- media
r.titulo('Media das 46 perguntas do tema');
const linhas = [];
let sP = 0, sR = 0, sM = 0, sN = 0, n = 0;
for (const caso of CASOS.filter((c) => c.gabarito)) {
  const vq = await embedQuery(caso.query);
  const busca = buscar(vq, caso);
  const rel = universo(vq, caso).filter((l) => caso.gabarito!.test(l.text.toLowerCase())).length;
  const fila = busca.map((c) => caso.gabarito!.test(c.text.toLowerCase()));
  const m = { p: precisao(fila), r: recallAlcancavel(fila, rel, busca.length || 8), mrr: rr(fila), ndcg: ndcg(fila, rel, busca.length || 8) };
  sP += m.p; sR += m.r; sM += m.mrr; sN += m.ndcg; n++;
  linhas.push([caso.id, caso.query, busca.length, fila.map((x) => (x ? '✓' : '✗')).join(''), pct(m.p), num(m.mrr, 2), num(m.ndcg, 2)]);
}
r.tabela(['metrica', 'media'], [
  ['precision@k', pct(sP / n)], ['recall@k (alcançavel)', pct(sR / n)], ['MRR', num(sM / n, 2)], ['nDCG@k', num(sN / n, 2)],
]);
r.texto('Por pergunta (a fila de ✓/✗ é a resposta da busca, na ordem):\n');
r.tabela(['#', 'query', 'devolvidos', 'fila', 'precision', 'MRR', 'nDCG'], linhas);
r.explica(`
COMO LER: MRR perto de 1 com precision baixa = o primeiro resultado costuma ser bom, o
resto é enchimento. É o caso aqui: pro LLM isso importa, porque ele cita os primeiros.
Precision e recall sao gangorra: devolver mais reviews sobe recall e derruba precision.
EXERCICIO: rode com MIN_SIM=0.60 node evals/estudo/02-metricas-busca.ts e compare as medias.
`);
r.salvar();
