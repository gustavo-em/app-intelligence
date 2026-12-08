
## Eval 01 — Similaridade do cosseno

> O QUE É: o modelo de embedding transforma cada frase num vetor de 384 numeros.
> Frases de sentido parecido viram vetores que apontam pra direcoes parecidas.
> O cosseno mede o angulo entre dois vetores: 1 = mesma direcao, 0 = nada a ver.
> COMO LER: compare o numero com a coluna "esperado". A busca do projeto corta em 0.50.

### Parafrase — esperado: alto (mesmo sentido, palavras diferentes)

| frase A | frase B | cosseno |  | limite 0.50 |
|---|---|---|---|---|
| "fui banido sem motivo" | "bloquearam minha conta sem explicação" | 0.565 | `###########---------` | passa |
| "o app trava e fecha sozinho" | "fica crashando toda hora" | 0.371 | `#######-------------` | corta |
| "o preço é muito caro" | "a assinatura custa um absurdo" | 0.453 | `#########-----------` | corta |

### Mesmo tema, outro assunto — esperado: medio (vizinhos, nao iguais)

| frase A | frase B | cosseno |  | limite 0.50 |
|---|---|---|---|---|
| "fui banido sem motivo" | "não consigo excluir minha conta" | 0.416 | `########------------` | corta |
| "o preço é muito caro" | "cancelei e continuaram cobrando" | 0.327 | `#######-------------` | corta |
| "gasta muita bateria" | "o app trava e fecha sozinho" | 0.079 | `##------------------` | corta |

### Sentido oposto — esperado: deveria ser baixo... nao é

| frase A | frase B | cosseno |  | limite 0.50 |
|---|---|---|---|---|
| "o app é muito bom" | "o app é muito ruim" | 0.431 | `#########-----------` | corta |
| "consegui reembolso" | "não consegui reembolso" | 0.638 | `#############-------` | passa |
| "amo esse app" | "odeio esse app" | 0.525 | `###########---------` | passa |

### Outro idioma — esperado: alto (modelo multilingue)

| frase A | frase B | cosseno |  | limite 0.50 |
|---|---|---|---|---|
| "fui banido sem motivo" | "I was banned for no reason" | 0.900 | `##################--` | passa |
| "gasta muita bateria" | "it drains my battery" | 0.723 | `##############------` | passa |

### Nada a ver — esperado: baixo

| frase A | frase B | cosseno |  | limite 0.50 |
|---|---|---|---|---|
| "fui banido sem motivo" | "receita de bolo de chocolate fofinho" | 0.077 | `##------------------` | corta |
| "o preço é muito caro" | "o motor do carro está fazendo barulho" | 0.147 | `###-----------------` | corta |
| "meu time perdeu a final do campeonato" | "perdi todas as partidas do jogo" | 0.765 | `###############-----` | passa |


## O que aprender aqui (numeros medidos em 2026-12-08)

> 1. Negacao quase nao pesa: "consegui reembolso" x "não consegui reembolso" deu 0.64 e
> "amo" x "odeio" deu 0.52, os dois acima do corte. Embedding mede SOBRE O QUE a frase
> fala, nao O QUE ela afirma. Por isso o projeto separa elogio de reclamacao pela nota
> (max_score), nunca pelo vetor.
> 2. Parafrase com giria pode cair: "trava e fecha sozinho" x "fica crashando" deu 0.37.
> O modelo é pequeno (MiniLM) e nao conhece toda giria. Por isso as queries das tools sao
> escritas "como o usuario escreveria o review", com as palavras que aparecem nos reviews.
> 3. "Nada a ver" pode dar alto: "perdeu a final do campeonato" x "perdi as partidas do jogo"
> deu 0.77. Mesmo verbo, mesma situacao. Foi o caso que vazou na avaliacao de temperatura.
> 4. Idioma quase nao atrapalha: pt x en deu 0.90 (modelo multilingue).
> 5. Nao existe numero magico universal: 0.50 neste modelo nao vale 0.50 em outro. O limite é
> calibrado medindo (eval 03), nunca chutado.
> EXERCICIO: adicione um par seu em GRUPOS e escreva o numero que voce espera antes de rodar.

