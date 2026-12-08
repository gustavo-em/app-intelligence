/**
 * EVAL 05 — Robustez: a mesma pergunta escrita de outro jeito da o mesmo resultado?
 *
 * Uso:  node evals/estudo/05-robustez.ts
 *
 * Usuario real escreve com erro, sem acento, em ingles, ou no jeito de quem
 * analisa ("reclamacoes sobre X") em vez do jeito de quem sofre ("fui banido").
 * Este eval pega 6 perguntas, gera variacoes escritas a mao e mede quanto a
 * resposta muda em relacao a versao original.
 */
import { CASOS } from '../perguntas.ts';
import { buscar, embedQuery, pct, num, relatorio } from './_comum.ts';

const VARIACOES: Record<number, Record<string, string>> = {
  1: {
    'erro de digitacao': 'fui banidu sem motvo',
    'sem acento/minusculo': 'fui banido sem motivo nenhum',
    sinonimo: 'bloquearam minha conta sem explicação',
    ingles: 'I was banned for no reason',
    'jeito de analista': 'reclamações sobre banimento de contas',
    'pergunta ao chat': 'os usuários reclamam de banimento?',
  },
  8: {
    'erro de digitacao': 'o app trva e fexa sozinho',
    'sem acento/minusculo': 'app travando e fechando sozinho',
    sinonimo: 'fica crashando toda hora',
    ingles: 'the app keeps crashing',
    'jeito de analista': 'problemas de estabilidade e crashes',
    'pergunta ao chat': 'o app trava muito?',
  },
  13: {
    'erro de digitacao': 'o preso é muito caro',
    'sem acento/minusculo': 'o preco e muito caro',
    sinonimo: 'custa um absurdo, valor abusivo',
    ingles: 'it is way too expensive',
    'jeito de analista': 'percepção de preço elevado',
    'pergunta ao chat': 'os usuários acham caro?',
  },
  19: {
    'erro de digitacao': 'nao consigo exclui minha conta',
    'sem acento/minusculo': 'nao consigo excluir minha conta',
    sinonimo: 'quero apagar meu perfil e não tem opção',
    ingles: 'I can not delete my account',
    'jeito de analista': 'dificuldade na exclusão de conta',
    'pergunta ao chat': 'é difícil excluir a conta?',
  },
  20: {
    'erro de digitacao': 'tem anuncio e propagada demais',
    'sem acento/minusculo': 'tem anuncio e propaganda demais',
    sinonimo: 'toda hora aparece publicidade',
    ingles: 'too many ads',
    'jeito de analista': 'excesso de anúncios na experiência',
    'pergunta ao chat': 'tem muita propaganda?',
  },
  40: {
    'erro de digitacao': 'gasta muita bateira',
    'sem acento/minusculo': 'gasta muita bateria do celular',
    sinonimo: 'meu celular descarrega rápido com esse app',
    ingles: 'it drains my battery',
    'jeito de analista': 'consumo de energia do aplicativo',
    'pergunta ao chat': 'o app gasta bateria?',
  },
};

const jaccard = (a: string[], b: string[]) => {
  const A = new Set(a), B = new Set(b);
  const uniao = new Set([...A, ...B]).size;
  return uniao ? [...A].filter((x) => B.has(x)).length / uniao : 1;
};

const r = relatorio('05-robustez');
r.titulo('Eval 05 — Robustez a variacoes da pergunta');
r.explica(`
O QUE É: a mesma intencao escrita de 6 jeitos. Pra cada variacao compara com a original:
  mesmo top  = Jaccard dos ids devolvidos (1 = mesmos reviews)
  precision  = dos devolvidos, quantos o gabarito diz que sao do tema
  melhor sim = similaridade do primeiro review (cai muito = a busca "nao reconhece" o texto)
Um sistema robusto muda os ids (normal) mas mantem a precision.
`);

const porTipo = new Map<string, { p: number; j: number; n: number; vazio: number }>();
porTipo.set('original', { p: 0, j: 0, n: 0, vazio: 0 });
for (const [id, vars] of Object.entries(VARIACOES)) {
  const caso = CASOS.find((c) => c.id === Number(id))!;
  const original = buscar(await embedQuery(caso.query), caso);
  const idsOrig = original.map((x) => x.reviewId);
  const prec = (lst: typeof original) => (lst.length ? lst.filter((x) => caso.gabarito!.test(x.text.toLowerCase())).length / lst.length : 0);
  const o = porTipo.get('original')!; o.p += prec(original); o.j += 1; o.n++;
  const linhas: (string | number)[][] = [['original', caso.query, original.length, '1.00', pct(prec(original)), num(original[0]?.similarity ?? 0)]];
  for (const [tipo, texto] of Object.entries(vars)) {
    const res = buscar(await embedQuery(texto), caso);
    const j = jaccard(idsOrig, res.map((x) => x.reviewId));
    const p = prec(res);
    linhas.push([tipo, texto, res.length, j.toFixed(2), res.length ? pct(p) : 'vazio', num(res[0]?.similarity ?? 0)]);
    const acc = porTipo.get(tipo) ?? { p: 0, j: 0, n: 0, vazio: 0 };
    acc.p += p; acc.j += j; acc.n++; if (!res.length) acc.vazio++;
    porTipo.set(tipo, acc);
  }
  r.texto(`### #${caso.id} ${caso.query}\n`);
  r.tabela(['variacao', 'texto', 'devolvidos', 'mesmo top', 'precision', 'melhor sim'], linhas);
}

r.titulo('Resumo por tipo de variacao');
r.tabela(['variacao', 'precision media', 'mesmo top (media)', 'voltou vazio'],
  [...porTipo].map(([t, a]) => [t, pct(a.p / a.n), (a.j / a.n).toFixed(2), `${a.vazio}/${a.n}`]));

r.explica(`
COMO LER (numeros de 2026-12-08; rode de novo e compare):
- Compare cada linha com "original" (94%). Sinonimo e "jeito de analista" trocaram quase
  todos os reviews (mesmo top 0.06) e a precision caiu pra ~55%. Review é escrito por quem
  sofre o problema, nao por quem analisa. Por isso o sistema nao manda a pergunta do
  usuario direto pra busca: o LLM reescreve como um review ("fui banido sem motivo")
  antes de chamar search_reviews. Este eval é a prova de que essa reescrita precisa existir.
- Erro de digitacao custou mais do que parece (58%): o modelo é pequeno e "bateira" ou
  "fexa" viram outros pedacos de palavra.
- Ingles segurou bem (80%) por o modelo ser multilingue, mas devolve outros reviews.
- "Sem acento/minusculo" ficou perto do original (87%): pouca diferenca de texto, pouca no vetor.
EXERCICIO: escreva a sua variacao mais "dificil" pra pergunta 19 e veja se a busca aguenta.
`);
r.salvar();
