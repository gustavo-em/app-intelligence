/**
 * EVAL 04 — Regressao (golden set): a mudanca de hoje piorou o que funcionava?
 *
 * Uso:
 *   node evals/estudo/04-regressao.ts               compara com a linha de base
 *   node evals/estudo/04-regressao.ts --atualizar   grava a linha de base de novo
 *
 * Os evals 02 e 03 dao uma NOTA. Este da uma DIFERENCA: guarda os 5 primeiros
 * reviews de cada pergunta num arquivo (linha-de-base.json) e, a cada rodada,
 * compara. Trocou o modelo, o limite, o corte, recoletou a base? Ele mostra
 * exatamente quais perguntas mudaram e se a mudanca foi pra melhor ou pior.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { CASOS } from '../perguntas.ts';
import { buscar, embedQuery, pct, relatorio, MIN_SIMILARITY, SEARCH_RELATIVE_CUT } from './_comum.ts';

const ARQUIVO = new URL('./linha-de-base.json', import.meta.url);
const K = 5;

type Foto = { ids: string[]; acertos: number };
const agora: Record<number, Foto> = {};
for (const c of CASOS) {
  const res = buscar(await embedQuery(c.query), c).slice(0, K);
  agora[c.id] = {
    ids: res.map((x) => x.reviewId),
    acertos: c.gabarito ? res.filter((x) => c.gabarito!.test(x.text.toLowerCase())).length : 0,
  };
}

if (process.argv.includes('--atualizar') || !existsSync(ARQUIVO)) {
  writeFileSync(ARQUIVO, JSON.stringify({ config: { MIN_SIMILARITY, SEARCH_RELATIVE_CUT }, fotos: agora }, null, 1));
  console.log(`Linha de base gravada (${CASOS.length} perguntas, top ${K}) em evals/estudo/linha-de-base.json.`);
  console.log('Agora mude algo (ex.: MIN_SIM=0.60 ou SEARCH_RELATIVE_CUT=0.05 na frente do comando) e rode sem --atualizar.');
  process.exit(0);
}

const base = JSON.parse(readFileSync(ARQUIVO, 'utf8'));
const jaccard = (a: string[], b: string[]) => {
  const A = new Set(a), B = new Set(b);
  const uniao = new Set([...A, ...B]).size;
  return uniao ? [...A].filter((x) => B.has(x)).length / uniao : 1;
};

const r = relatorio('04-regressao');
r.titulo('Eval 04 — Regressao contra a linha de base');
r.explica(`
O QUE É: um "golden set". A linha de base guarda o top ${K} de cada pergunta num momento em
que o sistema estava bom. Toda rodada compara com ela. Nao diz se esta bom, diz o que MUDOU.
  Jaccard = itens em comum / itens no total dos dois. 1 = mesmo conjunto, 0 = nada em comum.
  acertos = quantos do top ${K} batem com o gabarito (antes -> agora).
Linha de base gravada com MIN_SIM ${base.config.MIN_SIMILARITY} e corte ${base.config.SEARCH_RELATIVE_CUT}.
Agora:                     MIN_SIM ${MIN_SIMILARITY} e corte ${SEARCH_RELATIVE_CUT}.
`);

let iguais = 0, melhorou = 0, piorou = 0;
const mudancas = [];
for (const c of CASOS) {
  const antes: Foto = base.fotos[c.id];
  const depois = agora[c.id];
  if (!antes) continue;
  const j = jaccard(antes.ids, depois.ids);
  const mesmaOrdem = antes.ids.join() === depois.ids.join();
  if (mesmaOrdem) { iguais++; continue; }
  const delta = depois.acertos - antes.acertos;
  if (delta > 0) melhorou++; else if (delta < 0) piorou++;
  const tipo = !c.gabarito
    ? (depois.ids.length > antes.ids.length ? 'PIOROU (fora do tema voltou mais)' : depois.ids.length < antes.ids.length ? 'melhorou (fora do tema voltou menos)' : 'mudou')
    : delta > 0 ? 'melhorou' : delta < 0 ? 'PIOROU' : j === 1 ? 'so a ordem' : 'trocou, mesmo acerto';
  mudancas.push([c.id, c.query, `${antes.ids.length} -> ${depois.ids.length}`, j.toFixed(2), c.gabarito ? `${antes.acertos} -> ${depois.acertos}` : '—', tipo]);
}

r.tabela(['resultado', 'perguntas'], [
  ['identicas (mesmos ids, mesma ordem)', iguais], ['mudaram', mudancas.length],
  ['  com mais acertos', melhorou], ['  com menos acertos', piorou],
]);
if (mudancas.length) r.tabela(['#', 'query', 'devolvidos', 'Jaccard', 'acertos', 'veredito'], mudancas);
else r.texto(`Nada mudou: ${pct(1)} das perguntas devolveram exatamente o mesmo top ${K}.\n`);

r.explica(`
COMO LER: em projeto de IA, "o teste passou" nao basta, porque nada quebra com erro: a
resposta só fica um pouco pior. A regressao pega isso. O fluxo é:
  1. sistema bom  -> --atualizar (foto)
  2. muda algo    -> roda e le a tabela
  3. gostou       -> --atualizar de novo; nao gostou -> desfaz
EXERCICIO: rode  SEARCH_RELATIVE_CUT=0.05 node evals/estudo/04-regressao.ts  e depois
           MIN_SIM=0.65 node evals/estudo/04-regressao.ts  e compare quantas pioraram.
`);
r.salvar();
