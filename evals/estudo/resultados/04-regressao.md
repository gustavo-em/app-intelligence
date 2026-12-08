
## Eval 04 — Regressao contra a linha de base

> O QUE É: um "golden set". A linha de base guarda o top 5 de cada pergunta num momento em
> que o sistema estava bom. Toda rodada compara com ela. Nao diz se esta bom, diz o que MUDOU.
> Jaccard = itens em comum / itens no total dos dois. 1 = mesmo conjunto, 0 = nada em comum.
> acertos = quantos do top 5 batem com o gabarito (antes -> agora).
> Linha de base gravada com MIN_SIM 0.5 e corte 0.2.
> Agora:                     MIN_SIM 0.5 e corte 0.2.

| resultado | perguntas |
|---|---|
| identicas (mesmos ids, mesma ordem) | 51 |
| mudaram | 0 |
|   com mais acertos | 0 |
|   com menos acertos | 0 |

Nada mudou: 100% das perguntas devolveram exatamente o mesmo top 5.

> COMO LER: em projeto de IA, "o teste passou" nao basta, porque nada quebra com erro: a
> resposta só fica um pouco pior. A regressao pega isso. O fluxo é:
> 1. sistema bom  -> --atualizar (foto)
> 2. muda algo    -> roda e le a tabela
> 3. gostou       -> --atualizar de novo; nao gostou -> desfaz
> EXERCICIO: rode  SEARCH_RELATIVE_CUT=0.05 node evals/estudo/04-regressao.ts  e depois
> MIN_SIM=0.65 node evals/estudo/04-regressao.ts  e compare quantas pioraram.

