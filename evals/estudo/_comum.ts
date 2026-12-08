/**
 * _comum.ts — pecas compartilhadas pelos evals de estudo.
 *
 * Nada aqui é conceito novo: é a mesma busca que o servidor faz (src/mcp.ts),
 * reescrita em poucas linhas pra cada eval poder olhar os numeros por dentro,
 * e um "relatorio" que imprime no terminal E grava um .md em resultados/.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { openDb, searchByVector, type RetrievedChunk } from '../../src/db.ts';
import { embedQuery } from '../../src/embeddings.ts';
import { APP_IDS, CATEGORIAS, MIN_SIMILARITY, SEARCH_RELATIVE_CUT, TOP_K } from '../../src/config.ts';
import type { Caso } from '../perguntas.ts';

export const db = openDb();
export { embedQuery, MIN_SIMILARITY, SEARCH_RELATIVE_CUT, TOP_K };

/** Os vetores saem normalizados (norma 1), entao cosseno = produto escalar. */
export function cosseno(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

export function filtrosDoCaso(caso: Pick<Caso, 'filtros'>) {
  const f = caso.filtros;
  return {
    appId: f.app_id, store: f.store, maxScore: f.max_score, minScore: f.min_score,
    appIds: f.categoria ? CATEGORIAS[f.categoria] : undefined,
  };
}

/** A busca do servidor: limite absoluto, diversidade por app e corte relativo. */
export function buscar(vetor: number[], caso: Pick<Caso, 'filtros'>, opcoes: { limite?: number; corte?: number; k?: number } = {}): RetrievedChunk[] {
  const filtros = filtrosDoCaso(caso);
  const nApps = caso.filtros.app_id ? 1 : (filtros.appIds ?? APP_IDS).length;
  const k = opcoes.k ?? TOP_K;
  const maxPerApp = caso.filtros.app_id ? undefined : Math.max(2, Math.ceil(k / Math.min(nApps, 3)));
  const r = searchByVector(db, vetor, k, { ...filtros, minSimilarity: opcoes.limite ?? MIN_SIMILARITY, maxPerApp });
  const corte = opcoes.corte ?? SEARCH_RELATIVE_CUT;
  return r.filter((c) => c.similarity >= r[0].similarity - corte);
}

/** Todos os reviews no escopo dos filtros, do mais parecido pro menos. */
export function universo(vetor: number[], caso: Pick<Caso, 'filtros'>): RetrievedChunk[] {
  return searchByVector(db, vetor, 1_000_000, { ...filtrosDoCaso(caso), minSimilarity: -1 });
}

export const pct = (x: number) => `${Math.round(100 * x)}%`;
export const num = (x: number, casas = 3) => x.toFixed(casas);

/** Barra de texto: barra(0.62) -> "############--------" */
export function barra(x: number, largura = 20): string {
  const n = Math.max(0, Math.min(largura, Math.round(x * largura)));
  return '#'.repeat(n) + '-'.repeat(largura - n);
}

/**
 * Relatorio: cada eval escreve com r.titulo / r.texto / r.tabela e no fim
 * chama r.salvar(). Sai no terminal e em evals/estudo/resultados/<nome>.md.
 */
export function relatorio(nome: string) {
  const linhas: string[] = [];
  const out = (s = '') => { console.log(s); linhas.push(s); };
  return {
    titulo: (s: string) => { out(`\n## ${s}\n`); },
    texto: (s = '') => out(s),
    /** Caixa "o que isto mede / como ler": a parte didatica de cada eval. */
    explica: (s: string) => { out(s.trim().split('\n').map((l) => `> ${l.trim()}`).join('\n')); out(); },
    tabela: (cabecalho: string[], linhasTabela: (string | number)[][]) => {
      out(`| ${cabecalho.join(' | ')} |`);
      out(`|${cabecalho.map(() => '---').join('|')}|`);
      for (const l of linhasTabela) out(`| ${l.join(' | ')} |`);
      out();
    },
    bloco: (s: string) => { out('```'); out(s); out('```'); out(); },
    salvar: () => {
      const dir = new URL('./resultados/', import.meta.url);
      mkdirSync(dir, { recursive: true });
      writeFileSync(new URL(`${nome}.md`, dir), linhas.join('\n') + '\n');
      console.log(`\n(gravado em evals/estudo/resultados/${nome}.md)`);
    },
  };
}
