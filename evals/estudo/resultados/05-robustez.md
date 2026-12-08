
## Eval 05 — Robustez a variacoes da pergunta

> O QUE É: a mesma intencao escrita de 6 jeitos. Pra cada variacao compara com a original:
> mesmo top  = Jaccard dos ids devolvidos (1 = mesmos reviews)
> precision  = dos devolvidos, quantos o gabarito diz que sao do tema
> melhor sim = similaridade do primeiro review (cai muito = a busca "nao reconhece" o texto)
> Um sistema robusto muda os ids (normal) mas mantem a precision.

### #1 fui banido sem motivo

| variacao | texto | devolvidos | mesmo top | precision | melhor sim |
|---|---|---|---|---|---|
| original | fui banido sem motivo | 8 | 1.00 | 100% | 0.978 |
| erro de digitacao | fui banidu sem motvo | 8 | 0.60 | 100% | 0.936 |
| sem acento/minusculo | fui banido sem motivo nenhum | 8 | 0.78 | 100% | 0.988 |
| sinonimo | bloquearam minha conta sem explicação | 8 | 0.00 | 100% | 0.788 |
| ingles | I was banned for no reason | 8 | 0.45 | 100% | 0.913 |
| jeito de analista | reclamações sobre banimento de contas | 8 | 0.00 | 100% | 0.712 |
| pergunta ao chat | os usuários reclamam de banimento? | 8 | 0.00 | 100% | 0.729 |

### #8 o app trava e fecha sozinho

| variacao | texto | devolvidos | mesmo top | precision | melhor sim |
|---|---|---|---|---|---|
| original | o app trava e fecha sozinho | 8 | 1.00 | 63% | 0.805 |
| erro de digitacao | o app trva e fexa sozinho | 8 | 0.78 | 50% | 0.818 |
| sem acento/minusculo | app travando e fechando sozinho | 8 | 0.78 | 63% | 0.684 |
| sinonimo | fica crashando toda hora | 8 | 0.00 | 13% | 0.659 |
| ingles | the app keeps crashing | 8 | 0.33 | 50% | 0.810 |
| jeito de analista | problemas de estabilidade e crashes | 0 | 0.00 | vazio | 0.000 |
| pergunta ao chat | o app trava muito? | 8 | 0.14 | 25% | 0.694 |

### #13 o preço é muito caro

| variacao | texto | devolvidos | mesmo top | precision | melhor sim |
|---|---|---|---|---|---|
| original | o preço é muito caro | 5 | 1.00 | 100% | 0.863 |
| erro de digitacao | o preso é muito caro | 8 | 0.44 | 100% | 0.639 |
| sem acento/minusculo | o preco e muito caro | 8 | 0.30 | 88% | 0.760 |
| sinonimo | custa um absurdo, valor abusivo | 8 | 0.08 | 75% | 0.699 |
| ingles | it is way too expensive | 8 | 0.63 | 100% | 0.762 |
| jeito de analista | percepção de preço elevado | 8 | 0.18 | 75% | 0.635 |
| pergunta ao chat | os usuários acham caro? | 8 | 0.18 | 88% | 0.719 |

### #19 não consigo excluir minha conta

| variacao | texto | devolvidos | mesmo top | precision | melhor sim |
|---|---|---|---|---|---|
| original | não consigo excluir minha conta | 4 | 1.00 | 100% | 0.986 |
| erro de digitacao | nao consigo exclui minha conta | 8 | 0.50 | 63% | 0.936 |
| sem acento/minusculo | nao consigo excluir minha conta | 7 | 0.57 | 71% | 0.966 |
| sinonimo | quero apagar meu perfil e não tem opção | 8 | 0.09 | 75% | 0.723 |
| ingles | I can not delete my account | 8 | 0.33 | 75% | 0.797 |
| jeito de analista | dificuldade na exclusão de conta | 8 | 0.00 | 38% | 0.647 |
| pergunta ao chat | é difícil excluir a conta? | 8 | 0.00 | 38% | 0.587 |

### #20 tem anúncio e propaganda demais

| variacao | texto | devolvidos | mesmo top | precision | melhor sim |
|---|---|---|---|---|---|
| original | tem anúncio e propaganda demais | 5 | 1.00 | 100% | 0.841 |
| erro de digitacao | tem anuncio e propagada demais | 8 | 0.30 | 38% | 0.723 |
| sem acento/minusculo | tem anuncio e propaganda demais | 4 | 0.80 | 100% | 0.848 |
| sinonimo | toda hora aparece publicidade | 8 | 0.18 | 75% | 0.641 |
| ingles | too many ads | 7 | 0.20 | 86% | 0.618 |
| jeito de analista | excesso de anúncios na experiência | 8 | 0.08 | 75% | 0.730 |
| pergunta ao chat | tem muita propaganda? | 5 | 1.00 | 100% | 0.829 |

### #40 gasta muita bateria

| variacao | texto | devolvidos | mesmo top | precision | melhor sim |
|---|---|---|---|---|---|
| original | gasta muita bateria | 3 | 1.00 | 100% | 0.772 |
| erro de digitacao | gasta muita bateira | 8 | 0.00 | 0% | 0.630 |
| sem acento/minusculo | gasta muita bateria do celular | 4 | 0.17 | 100% | 0.757 |
| sinonimo | meu celular descarrega rápido com esse app | 8 | 0.00 | 13% | 0.806 |
| ingles | it drains my battery | 6 | 0.13 | 67% | 0.702 |
| jeito de analista | consumo de energia do aplicativo | 8 | 0.10 | 38% | 0.590 |
| pergunta ao chat | o app gasta bateria? | 6 | 0.13 | 83% | 0.815 |


## Resumo por tipo de variacao

| variacao | precision media | mesmo top (media) | voltou vazio |
|---|---|---|---|
| original | 94% | 1.00 | 0/6 |
| erro de digitacao | 58% | 0.44 | 0/6 |
| sem acento/minusculo | 87% | 0.57 | 0/6 |
| sinonimo | 58% | 0.06 | 0/6 |
| ingles | 80% | 0.35 | 0/6 |
| jeito de analista | 54% | 0.06 | 1/6 |
| pergunta ao chat | 72% | 0.24 | 0/6 |

> COMO LER (numeros de 2026-12-08; rode de novo e compare):
> - Compare cada linha com "original" (94%). Sinonimo e "jeito de analista" trocaram quase
> todos os reviews (mesmo top 0.06) e a precision caiu pra ~55%. Review é escrito por quem
> sofre o problema, nao por quem analisa. Por isso o sistema nao manda a pergunta do
> usuario direto pra busca: o LLM reescreve como um review ("fui banido sem motivo")
> antes de chamar search_reviews. Este eval é a prova de que essa reescrita precisa existir.
> - Erro de digitacao custou mais do que parece (58%): o modelo é pequeno e "bateira" ou
> "fexa" viram outros pedacos de palavra.
> - Ingles segurou bem (80%) por o modelo ser multilingue, mas devolve outros reviews.
> - "Sem acento/minusculo" ficou perto do original (87%): pouca diferenca de texto, pouca no vetor.
> EXERCICIO: escreva a sua variacao mais "dificil" pra pergunta 19 e veja se a busca aguenta.

