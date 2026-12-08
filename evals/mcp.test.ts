/**
 * mcp.test.ts — regras que as tools precisam cumprir, com node:test.
 *
 * Uso:  node --test evals/
 *
 * Diferente de similaridade.ts (que MEDE e compara limites), aqui cada teste
 * passa ou falha: filtro de app que vaza outro app, pergunta fora do assunto
 * que devolve review, contagem maior que o total.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMcpServer } from '../src/mcp.ts';
import { SEARCH_RELATIVE_CUT } from '../src/config.ts';

const ferramentas: Record<string, any> = (buildMcpServer() as any)._registeredTools;
async function chamar(nome: string, args: Record<string, unknown>): Promise<string> {
  const tool = ferramentas[nome];
  const fn = tool.handler ?? tool.callback;
  const r = await fn(args, {});
  return r.content[0].text;
}

/** [i] app X | loja Y | similaridade S | nota N/5 | data | review_id ID */
function linhas(texto: string) {
  return [...texto.matchAll(/^\[\d+\] app (\S+) \| loja (\w+) \| similaridade ([\d.]+) \| nota (\d)\/5/gm)]
    .map((m) => ({ app: m[1], loja: m[2], sim: Number(m[3]), nota: Number(m[4]) }));
}

for (const query of ['receita de bolo de chocolate fofinho', 'o motor do carro está fazendo barulho', 'a entrega do mercado atrasou duas horas']) {
  test(`fora do assunto volta vazio: "${query}"`, async () => {
    assert.match(await chamar('search_reviews', { query }), /Nenhum review passou/);
    // A contagem usa limite mais baixo (0.45, calibrado pra recall) e aceita
    // vazamento minimo: medido, "a entrega do mercado atrasou duas horas" conta
    // 1 review (fala de atraso). Mais que 2 é regressao.
    const contagem = await chamar('count_reviews_by_topic', { query });
    const total = Number(contagem.match(/(\d+) reviews na base/)?.[1] ?? 0);
    assert.ok(total <= 2, contagem.slice(0, 300));
  });
}

test('app_id devolve so aquele app', async () => {
  const r = linhas(await chamar('search_reviews', { query: 'o app trava e fecha sozinho', app_id: 'com.bumble.app' }));
  assert.ok(r.length > 0);
  assert.ok(r.every((l) => l.app === 'com.bumble.app'));
});

test('store devolve so aquela loja', async () => {
  const r = linhas(await chamar('search_reviews', { query: 'o app trava e fecha sozinho', store: 'ios' }));
  assert.ok(r.length > 0);
  assert.ok(r.every((l) => l.loja === 'ios'));
});

test('categoria casais nao traz app de namoro', async () => {
  const r = linhas(await chamar('search_reviews', { query: 'o widget não atualiza', categoria: 'casais' }));
  assert.ok(r.length > 0);
  assert.ok(r.every((l) => l.app !== 'com.tinder' && l.app !== 'com.bumble.app'));
});

test('max_score 2 so traz review de 1 e 2 estrelas', async () => {
  const r = linhas(await chamar('search_reviews', { query: 'tudo é pago', max_score: 2 }));
  assert.ok(r.length > 0);
  assert.ok(r.every((l) => l.nota <= 2));
});

test('sem app_id, nenhum app ocupa o top 8 sozinho', async () => {
  const r = linhas(await chamar('search_reviews', { query: 'fui banido sem motivo' }));
  const porApp = new Map<string, number>();
  for (const l of r) porApp.set(l.app, (porApp.get(l.app) ?? 0) + 1);
  assert.ok(Math.max(...porApp.values()) <= 3, JSON.stringify([...porApp]));
});

test('corte relativo: nada abaixo de melhor - corte', async () => {
  const r = linhas(await chamar('search_reviews', { query: 'não consigo excluir minha conta' }));
  assert.ok(r.every((l) => l.sim >= r[0].sim - SEARCH_RELATIVE_CUT - 1e-3));
});

test('contagem nunca passa do total e vem ordenada por porcentagem', async () => {
  const texto = await chamar('count_reviews_by_topic', { query: 'fui banido sem motivo', categoria: 'namoro' });
  const r = [...texto.matchAll(/: (\d+) de (\d+) reviews \((\d+)%\)/g)].map((m) => ({ m: +m[1], t: +m[2], p: +m[3] }));
  assert.ok(r.length > 0);
  assert.ok(r.every((l) => l.m <= l.t));
  assert.deepEqual([...r].sort((a, b) => b.p - a.p).map((l) => l.p), r.map((l) => l.p));
});

test('review citado pode ser aberto pelo id', async () => {
  const busca = await chamar('search_reviews', { query: 'fui banido sem motivo' });
  const id = busca.match(/review_id (\S+)/)![1];
  assert.match(await chamar('get_review_by_id', { review_id: id }), new RegExp(`review_id: ${id}`));
});
