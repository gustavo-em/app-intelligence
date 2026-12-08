/**
 * EVAL 03 — Escolher um limite: matriz de confusao, precision, recall, F1.
 *
 * Uso:  node evals/estudo/03-limite.ts
 *
 * Aqui a pergunta é binaria: "a base fala disso ou nao?". A regra do sistema é
 * "fala, se o review mais parecido passar do limite T". Pra cada T conta quatro
 * caixas (a matriz de confusao) e tira as metricas delas. É o mesmo raciocinio
 * de qualquer classificador: detector de spam, alerta de fraude, teste medico.
 */
import { CASOS } from '../perguntas.ts';
import { embedQuery, universo, pct, num, barra, relatorio } from './_comum.ts';

/**
 * As 5 perguntas fora do assunto de perguntas.ts sao poucas pra medir. Estas
 * completam o conjunto. As marcadas "dificil" sao negativos que PARECEM do
 * assunto (bloqueou, travou, conta): é com elas que um limite se prova.
 */
const FORA_EXTRA: { query: string; dificil?: boolean }[] = [
  { query: 'qual a previsão do tempo para amanhã' },
  { query: 'como declarar imposto de renda' },
  { query: 'o ônibus atrasou de novo' },
  { query: 'meu cachorro está com pulgas' },
  { query: 'a pizza chegou fria' },
  { query: 'perdi meu voo no aeroporto' },
  { query: 'a impressora não imprime' },
  { query: 'minha planta está morrendo' },
  { query: 'o professor passou muita lição' },
  { query: 'o banco bloqueou meu cartão', dificil: true },
  { query: 'o jogo do videogame travou na fase 3', dificil: true },
  { query: 'a conta de luz veio muito cara', dificil: true },
  { query: 'o wifi da faculdade não conecta', dificil: true },
  { query: 'meu chefe não responde minhas mensagens', dificil: true },
];

type Item = { query: string; doTema: boolean; melhor: number; dificil?: boolean };
const itens: Item[] = [];
for (const c of CASOS) {
  const u = universo(await embedQuery(c.query), c);
  itens.push({ query: c.query, doTema: Boolean(c.gabarito), melhor: u[0]?.similarity ?? 0 });
}
for (const f of FORA_EXTRA) {
  const u = universo(await embedQuery(f.query), { filtros: {} });
  itens.push({ query: f.query, doTema: false, melhor: u[0]?.similarity ?? 0, dificil: f.dificil });
}

function matriz(T: number) {
  let vp = 0, fp = 0, fn = 0, vn = 0;
  for (const i of itens) {
    const disse = i.melhor >= T;
    if (disse && i.doTema) vp++; else if (disse) fp++; else if (i.doTema) fn++; else vn++;
  }
  const precisao = vp + fp ? vp / (vp + fp) : 0;
  const recall = vp + fn ? vp / (vp + fn) : 0;
  const f1 = precisao + recall ? (2 * precisao * recall) / (precisao + recall) : 0;
  const acuracia = (vp + vn) / itens.length;
  return { T, vp, fp, fn, vn, precisao, recall, f1, acuracia };
}

const r = relatorio('03-limite');
r.titulo('Eval 03 — Escolher um limite');
r.explica(`
O QUE É: ${itens.filter((i) => i.doTema).length} perguntas do tema e ${itens.filter((i) => !i.doTema).length} fora dele. Pra cada limite T, o sistema "diz que fala"
quando o melhor review passa de T. Quatro resultados possiveis:
  VP verdadeiro positivo  do tema e disse que fala        (certo)
  FP falso positivo       fora do tema e disse que fala    (inventa assunto)
  FN falso negativo       do tema e disse que nao fala     (esconde assunto)
  VN verdadeiro negativo  fora do tema e disse que nao     (certo)
precision = VP/(VP+FP)  quando diz "fala", acerta?
recall    = VP/(VP+FN)  dos que falam, quantos achou?
F1        = media harmonica das duas (cai se QUALQUER uma cair)
`);

r.titulo('Distribuicao: similaridade do melhor review');
r.texto('Cada linha é uma pergunta. Quanto mais separados os dois grupos, mais facil achar um limite.\n');
const ord = [...itens].sort((a, b) => b.melhor - a.melhor);
r.bloco(ord.map((i) => `${num(i.melhor)} ${barra(i.melhor, 30)} ${i.doTema ? 'TEMA ' : i.dificil ? 'FORA*' : 'FORA '} ${i.query}`).join('\n') + '\n\n* = negativo dificil');

r.titulo('Varrendo o limite');
const LIMITES = [0.40, 0.45, 0.50, 0.55, 0.60, 0.65, 0.70, 0.75, 0.80];
const ms = LIMITES.map(matriz);
r.tabela(['T', 'VP', 'FP', 'FN', 'VN', 'precision', 'recall', 'F1', 'acuracia'],
  ms.map((m) => [num(m.T, 2), m.vp, m.fp, m.fn, m.vn, pct(m.precisao), pct(m.recall), pct(m.f1), pct(m.acuracia)]));

const melhor = ms.reduce((a, b) => (b.f1 > a.f1 ? b : a));
const emUso = matriz(0.5);
r.titulo('Matriz no limite em uso (0.50) e no de melhor F1');
for (const m of [emUso, melhor]) {
  r.bloco([
    `T = ${num(m.T, 2)}               disse "fala"   disse "nao fala"`,
    `pergunta do tema     VP = ${String(m.vp).padStart(3)}        FN = ${String(m.fn).padStart(3)}`,
    `pergunta fora        FP = ${String(m.fp).padStart(3)}        VN = ${String(m.vn).padStart(3)}`,
  ].join('\n'));
}
const vazaram = itens.filter((i) => !i.doTema && i.melhor >= 0.5);
r.texto(`Fora do tema que passaram de 0.50: ${vazaram.map((i) => `"${i.query}" (${num(i.melhor)})`).join(', ') || 'nenhuma'}\n`);

r.explica(`
COMO LER:
- Acuracia engana quando os grupos tem tamanhos diferentes: com 46 do tema e 19 fora,
  dizer "fala" pra tudo ja da ${pct(46 / 65)} de acuracia sem decidir nada. Olhe precision e recall.
- O limite de melhor F1 nao é automaticamente o certo: depende de qual erro custa mais.
  Aqui um FP vira resposta inventada pro usuario; um FN vira "nao achei". O projeto
  aceitou alguns FP em 0.50 e colocou uma segunda defesa: o aviso de evidencia fraca
  abaixo de 0.56 no chat. Uma regra so raramente resolve; camadas resolvem.
- Repare nos negativos dificeis (*): sao eles que definem onde o limite pode ficar.
  Um eval so com negativos faceis ("receita de bolo") daria um limite otimista demais.
EXERCICIO: adicione 3 negativos dificeis seus em FORA_EXTRA e veja o F1 mudar.
`);
r.salvar();
