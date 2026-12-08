/**
 * EVAL 01 — Similaridade do cosseno: o que o numero quer dizer.
 *
 * Uso:  node evals/estudo/01-cosseno.ts
 *
 * Antes de medir uma busca, precisa entender a regua. Este eval nao tem
 * gabarito: pega pares de frases e mostra o cosseno entre elas, agrupados pelo
 * que voce ESPERARIA (parafrase, mesmo tema, oposto, outro idioma, nada a ver).
 * O ponto é ver onde a regua acerta e onde ela engana.
 */
import { cosseno, embedQuery, num, barra, relatorio } from './_comum.ts';

const GRUPOS: { grupo: string; esperado: string; pares: [string, string][] }[] = [
  {
    grupo: 'Parafrase', esperado: 'alto (mesmo sentido, palavras diferentes)',
    pares: [
      ['fui banido sem motivo', 'bloquearam minha conta sem explicação'],
      ['o app trava e fecha sozinho', 'fica crashando toda hora'],
      ['o preço é muito caro', 'a assinatura custa um absurdo'],
    ],
  },
  {
    grupo: 'Mesmo tema, outro assunto', esperado: 'medio (vizinhos, nao iguais)',
    pares: [
      ['fui banido sem motivo', 'não consigo excluir minha conta'],
      ['o preço é muito caro', 'cancelei e continuaram cobrando'],
      ['gasta muita bateria', 'o app trava e fecha sozinho'],
    ],
  },
  {
    grupo: 'Sentido oposto', esperado: 'deveria ser baixo... nao é',
    pares: [
      ['o app é muito bom', 'o app é muito ruim'],
      ['consegui reembolso', 'não consegui reembolso'],
      ['amo esse app', 'odeio esse app'],
    ],
  },
  {
    grupo: 'Outro idioma', esperado: 'alto (modelo multilingue)',
    pares: [
      ['fui banido sem motivo', 'I was banned for no reason'],
      ['gasta muita bateria', 'it drains my battery'],
    ],
  },
  {
    grupo: 'Nada a ver', esperado: 'baixo',
    pares: [
      ['fui banido sem motivo', 'receita de bolo de chocolate fofinho'],
      ['o preço é muito caro', 'o motor do carro está fazendo barulho'],
      ['meu time perdeu a final do campeonato', 'perdi todas as partidas do jogo'],
    ],
  },
];

const r = relatorio('01-cosseno');
r.titulo('Eval 01 — Similaridade do cosseno');
r.explica(`
O QUE É: o modelo de embedding transforma cada frase num vetor de 384 numeros.
Frases de sentido parecido viram vetores que apontam pra direcoes parecidas.
O cosseno mede o angulo entre dois vetores: 1 = mesma direcao, 0 = nada a ver.
COMO LER: compare o numero com a coluna "esperado". A busca do projeto corta em 0.50.
`);

for (const g of GRUPOS) {
  r.texto(`### ${g.grupo} — esperado: ${g.esperado}\n`);
  const linhas = [];
  for (const [a, b] of g.pares) {
    const s = cosseno(await embedQuery(a), await embedQuery(b));
    linhas.push([`"${a}"`, `"${b}"`, num(s), `\`${barra(s)}\``, s >= 0.5 ? 'passa' : 'corta']);
  }
  r.tabela(['frase A', 'frase B', 'cosseno', '', 'limite 0.50'], linhas);
}

r.titulo('O que aprender aqui (numeros medidos em 2026-12-08)');
r.explica(`
1. Negacao quase nao pesa: "consegui reembolso" x "não consegui reembolso" deu 0.64 e
   "amo" x "odeio" deu 0.52, os dois acima do corte. Embedding mede SOBRE O QUE a frase
   fala, nao O QUE ela afirma. Por isso o projeto separa elogio de reclamacao pela nota
   (max_score), nunca pelo vetor.
2. Parafrase com giria pode cair: "trava e fecha sozinho" x "fica crashando" deu 0.37.
   O modelo é pequeno (MiniLM) e nao conhece toda giria. Por isso as queries das tools sao
   escritas "como o usuario escreveria o review", com as palavras que aparecem nos reviews.
3. "Nada a ver" pode dar alto: "perdeu a final do campeonato" x "perdi as partidas do jogo"
   deu 0.77. Mesmo verbo, mesma situacao. Foi o caso que vazou na avaliacao de temperatura.
4. Idioma quase nao atrapalha: pt x en deu 0.90 (modelo multilingue).
5. Nao existe numero magico universal: 0.50 neste modelo nao vale 0.50 em outro. O limite é
   calibrado medindo (eval 03), nunca chutado.
EXERCICIO: adicione um par seu em GRUPOS e escreva o numero que voce espera antes de rodar.
`);
r.salvar();
