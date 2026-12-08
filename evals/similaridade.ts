/**
 * similaridade.ts — avalia os limites de similaridade com as 51 perguntas.
 *
 * Uso:  node evals/similaridade.ts            (escreve evals/RESULTADOS-similaridade.md)
 *
 * Sem LLM nenhum: so embedding + banco, entao roda em segundos e o resultado
 * é deterministico. Para cada limite testado mede:
 *
 *   BUSCA (search_reviews, top 8, mesma regra de diversidade do servidor)
 *     precisao@8  dos reviews devolvidos, quantos o gabarito diz que sao do tema
 *     cobertura   em quantas perguntas do tema a busca devolveu algo
 *     vazamento   em quantas perguntas FORA do assunto a busca devolveu algo
 *
 *   CONTAGEM (count_reviews_by_topic), so similaridade vs hibrida
 *     precisao    dos reviews contados, quantos sao do tema
 *     recall      dos reviews do tema na base (pelo gabarito), quantos foram contados
 *     F1          media harmonica das duas
 */
import { writeFileSync } from 'node:fs';
import { openDb, searchByVector } from '../src/db.ts';
import { embedQuery } from '../src/embeddings.ts';
import { regexDoTema, semAcento } from '../src/termos.ts';
import { APP_IDS, CATEGORIAS, MIN_SIMILARITY, COUNT_MIN_SIMILARITY, SEARCH_RELATIVE_CUT, TOP_K } from '../src/config.ts';
import { CASOS } from './perguntas.ts';

const LIMITES = [0.35, 0.40, 0.45, 0.50, 0.55, 0.60, 0.65, 0.70];
const db = openDb();

type Linha = { id: string; sim: number; texto: string; app: string };

// Embeddings e universo de cada caso, calculados uma vez.
const preparados = [];
for (const caso of CASOS) {
  const v = await embedQuery(caso.query);
  const f = caso.filtros;
  const filtros = {
    appId: f.app_id, store: f.store, maxScore: f.max_score, minScore: f.min_score,
    appIds: f.categoria ? CATEGORIAS[f.categoria] : undefined,
  };
  // Todos os reviews no escopo dos filtros, ordenados por similaridade.
  const universo: Linha[] = searchByVector(db, v, 1_000_000, { ...filtros, minSimilarity: -1 })
    .map((c) => ({ id: c.reviewId, sim: c.similarity, texto: c.text, app: c.appId }));
  const doTema = new Set(caso.gabarito ? universo.filter((l) => caso.gabarito!.test(l.texto.toLowerCase())).map((l) => l.id) : []);
  const termos = regexDoTema(caso.query);
  const nApps = f.app_id ? 1 : (filtros.appIds ?? APP_IDS).length;
  const maxPerApp = f.app_id ? undefined : Math.max(2, Math.ceil(TOP_K / Math.min(nApps, 3)));
  preparados.push({ caso, v, filtros, universo, doTema, termos, maxPerApp });
}

function porPerguntaEmUso() {
  return preparados.map((p) => {
    const busca = searchByVector(db, p.v, TOP_K, { ...p.filtros, minSimilarity: MIN_SIMILARITY, maxPerApp: p.maxPerApp })
      .filter((c, _, todos) => c.similarity >= todos[0].similarity - SEARCH_RELATIVE_CUT);
    const contados = p.universo.filter((l) => l.sim >= COUNT_MIN_SIMILARITY && p.termos && p.termos.test(semAcento(l.texto)));
    const fora = !p.caso.gabarito;
    const p8 = busca.length && !fora ? pct(busca.filter((c) => p.doTema.has(c.reviewId)).length / busca.length) : '—';
    const pc = contados.length && !fora ? pct(contados.filter((l) => p.doTema.has(l.id)).length / contados.length) : '—';
    return `| ${p.caso.id} | ${p.caso.query} | ${busca.length} | ${p8} | ${contados.length} | ${pc} | ${fora ? 'fora do assunto' : p.doTema.size} |`;
  });
}

const pct = (x: number) => `${Math.round(100 * x)}%`;
const f1 = (p: number, r: number) => (p + r ? (2 * p * r) / (p + r) : 0);

function medir(limite: number) {
  let somaP8 = 0, nP8 = 0, comResultado = 0, nTema = 0, vazou = 0, nFora = 0, contadoFora = 0;
  const cont = { sim: { acerto: 0, contado: 0 }, hib: { acerto: 0, contado: 0 } };
  let relevantes = 0;
  const porCaso = [];
  for (const p of preparados) {
    const busca = searchByVector(db, p.v, TOP_K, { ...p.filtros, minSimilarity: limite, maxPerApp: p.maxPerApp });
    const contadosSim = p.universo.filter((l) => l.sim >= limite);
    const contadosHib = contadosSim.filter((l) => p.termos && p.termos.test(semAcento(l.texto)));
    if (!p.caso.gabarito) {
      nFora++;
      if (busca.length) vazou++;
      contadoFora += contadosHib.length;
      porCaso.push({ id: p.caso.id, busca: busca.length, p8: null, sim: contadosSim.length, hib: contadosHib.length, tema: 0, top1: p.universo[0]?.sim ?? 0 });
      continue;
    }
    nTema++;
    const acertos8 = busca.filter((c) => p.doTema.has(c.reviewId)).length;
    if (busca.length) { comResultado++; somaP8 += acertos8 / busca.length; nP8++; }
    relevantes += p.doTema.size;
    cont.sim.contado += contadosSim.length; cont.sim.acerto += contadosSim.filter((l) => p.doTema.has(l.id)).length;
    cont.hib.contado += contadosHib.length; cont.hib.acerto += contadosHib.filter((l) => p.doTema.has(l.id)).length;
    porCaso.push({ id: p.caso.id, busca: busca.length, p8: busca.length ? acertos8 / busca.length : null, sim: contadosSim.length, hib: contadosHib.length, tema: p.doTema.size, top1: p.universo[0]?.sim ?? 0 });
  }
  const pSim = cont.sim.contado ? cont.sim.acerto / cont.sim.contado : 0;
  const rSim = relevantes ? cont.sim.acerto / relevantes : 0;
  const pHib = cont.hib.contado ? cont.hib.acerto / cont.hib.contado : 0;
  const rHib = relevantes ? cont.hib.acerto / relevantes : 0;
  return {
    limite, p8: nP8 ? somaP8 / nP8 : 0, cobertura: comResultado / nTema, vazamento: vazou / nFora, contadoFora,
    pSim, rSim, fSim: f1(pSim, rSim), pHib, rHib, fHib: f1(pHib, rHib), porCaso,
  };
}

const resultados = LIMITES.map(medir);

/**
 * Variante da busca: corte RELATIVO ao melhor resultado. Pergunta com um review
 * quase identico (0.95) nao precisa completar o top 8 com reviews a 0.52; corta
 * em melhor - delta, sem descer do limite absoluto.
 */
const DELTAS = [0.10, 0.15, 0.20, 0.25];
function medirRelativo(limite: number, delta: number) {
  let somaP8 = 0, nP8 = 0, comResultado = 0, nTema = 0, somaN = 0;
  for (const p of preparados) {
    if (!p.caso.gabarito) continue;
    nTema++;
    let busca = searchByVector(db, p.v, TOP_K, { ...p.filtros, minSimilarity: limite, maxPerApp: p.maxPerApp });
    if (busca.length) busca = busca.filter((c) => c.similarity >= busca[0].similarity - delta);
    somaN += busca.length;
    if (busca.length) { comResultado++; somaP8 += busca.filter((c) => p.doTema.has(c.reviewId)).length / busca.length; nP8++; }
  }
  return { limite, delta, p8: nP8 ? somaP8 / nP8 : 0, cobertura: comResultado / nTema, media: somaN / nTema };
}
const relativos = [0.50, 0.55].flatMap((l) => DELTAS.map((d) => medirRelativo(l, d)));
const semCorte = [0.50, 0.55].map((l) => ({ ...medirRelativo(l, 1), delta: null }));

const md: string[] = [
  '# Avaliação dos limites de similaridade',
  '',
  `${CASOS.length} perguntas (${CASOS.filter((c) => c.gabarito).length} sobre temas da base, ${CASOS.filter((c) => !c.gabarito).length} fora do assunto), ` +
  `base com ${preparados[0] ? new Set(searchByVector(db, preparados[0].v, 1_000_000, { minSimilarity: -1 }).map((c) => c.reviewId)).size : '?'} reviews. ` +
  `Gerado por \`node evals/similaridade.ts\`. Limites em uso: busca ${MIN_SIMILARITY} com corte em melhor − ${SEARCH_RELATIVE_CUT}, contagem híbrida ${COUNT_MIN_SIMILARITY}.`,
  '',
  '## Busca (search_reviews, top 8)',
  '',
  '| limite | precisão@8 | perguntas do tema com resultado | perguntas fora do assunto com resultado |',
  '|---:|---:|---:|---:|',
  ...resultados.map((r) => `| ${r.limite.toFixed(2)} | ${pct(r.p8)} | ${pct(r.cobertura)} | ${pct(r.vazamento)} |`),
  '',
  '### Corte relativo ao melhor resultado',
  '',
  '| limite | corte | precisão@8 | perguntas do tema com resultado | reviews devolvidos (média) |',
  '|---:|---|---:|---:|---:|',
  ...[...semCorte, ...relativos].map((r) => `| ${r.limite.toFixed(2)} | ${r.delta === null ? 'sem corte' : `melhor − ${r.delta.toFixed(2)}`} | ${pct(r.p8)} | ${pct(r.cobertura)} | ${r.media.toFixed(1)} |`),
  '',
  '## Contagem (count_reviews_by_topic)',
  '',
  '| limite | só similaridade: precisão | recall | F1 | híbrida: precisão | recall | F1 | contados fora do assunto (híbrida) |',
  '|---:|---:|---:|---:|---:|---:|---:|---:|',
  ...resultados.map((r) => `| ${r.limite.toFixed(2)} | ${pct(r.pSim)} | ${pct(r.rSim)} | ${pct(r.fSim)} | ${pct(r.pHib)} | ${pct(r.rHib)} | ${pct(r.fHib)} | ${r.contadoFora} |`),
  '',
  `## Por pergunta, nos limites em uso (busca ${MIN_SIMILARITY} e melhor − ${SEARCH_RELATIVE_CUT}, contagem ${COUNT_MIN_SIMILARITY})`,
  '',
  '| # | query | reviews na busca | precisão@8 | contados (híbrida) | precisão da contagem | do tema no escopo |',
  '|---:|---|---:|---:|---:|---:|---:|',
  ...porPerguntaEmUso(),
  '',
  '## Similaridade do melhor review por pergunta',
  '',
  'Onde fica a fronteira entre "a base fala disso" e "a base não fala disso".',
  '',
  '| # | query | melhor similaridade | reviews do tema no escopo (gabarito) |',
  '|---:|---|---:|---:|',
  ...preparados.map((p) => `| ${p.caso.id} | ${p.caso.query} | ${(p.universo[0]?.sim ?? 0).toFixed(3)} | ${p.caso.gabarito ? p.doTema.size : 'fora do assunto'} |`),
  '',
];
writeFileSync(new URL('./RESULTADOS-similaridade.md', import.meta.url), md.join('\n'));
console.log(md.slice(0, 30).join('\n'));
