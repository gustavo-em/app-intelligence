
## Eval 02 — Metricas de busca

> O QUE É: a busca devolve uma fila ordenada de reviews. O gabarito (regex escrita a mao
> em evals/perguntas.ts) diz quais sao do tema. Cada metrica responde uma pergunta:
> precision@k  dos que voltaram, quantos prestam?            (lixo na resposta)
> recall@k     dos que existem, quantos vieram?              (coisa boa que ficou de fora)
> MRR          em que posicao aparece o PRIMEIRO acerto?     (1 = logo no topo)
> nDCG@k       acerto no topo vale mais que acerto no fim?   (qualidade da ORDEM)


## Passo a passo: "não consigo entrar na minha conta"

| pos | similaridade | do tema? | review |
|---|---|---|---|
| 1 | 0.883 | ✗ | Não consigo fazer uma conta pra mim. Não consigo fazer uma conta |
| 2 | 0.873 | ✗ | Não consigo criar conta, a ver se corrigem |
| 3 | 0.864 | ✗ | não consigo apagar minha conta, da erro |
| 4 | 0.861 | ✗ | Não estou conseguindo deletar a conta. Horrível |
| 5 | 0.851 | ✗ | não consigo criar a conta de jeito nenhum |
| 6 | 0.811 | ✗ | Não consigo criar uma conta. Péssimo! Não consigo mais criar uma conta |
| 7 | 0.798 | ✗ | não consigo nem criar uma conta, não para de errar meu número |
| 8 | 0.770 | ✗ | Problema no tinder. Não estou conseguindo criar minha conta Qualquer c |

```
reviews do tema na base (gabarito):   281
precision@8  = acertos / devolvidos      = 0/8 = 0%
recall@8     = acertos / min(k, do tema) = 0/8 = 0%
MRR         = 1 / posicao do 1o ✓      = 0.00
nDCG        = soma(✓ / log2(pos+1)) / mesma soma com todos ✓ no topo = 0.00
```

> Esta pergunta é uma das dificeis: "nao consigo entrar na minha conta" puxa "nao consigo
> CRIAR conta" e "nao consigo APAGAR conta". Mesmas palavras, outro problema, similaridade
> 0.88 e mesmo assim ✗. Cosseno alto nao garante resposta certa: por isso existe gabarito.


## Media das 46 perguntas do tema

| metrica | media |
|---|---|
| precision@k | 63% |
| recall@k (alcançavel) | 63% |
| MRR | 0.80 |
| nDCG@k | 0.65 |

Por pergunta (a fila de ✓/✗ é a resposta da busca, na ordem):

| # | query | devolvidos | fila | precision | MRR | nDCG |
|---|---|---|---|---|---|---|
| 1 | fui banido sem motivo | 8 | ✓✓✓✓✓✓✓✓ | 100% | 1.00 | 1.00 |
| 2 | cancelei a assinatura e continuaram cobrando | 8 | ✓✓✓✓✗✓✓✓ | 88% | 1.00 | 0.90 |
| 3 | pedi reembolso e não devolveram meu dinheiro | 6 | ✗✓✓✗✓✓ | 67% | 0.50 | 0.57 |
| 4 | não aparece ninguém e não consigo nenhum match | 8 | ✓✓✓✗✗✗✗✗ | 38% | 1.00 | 0.54 |
| 5 | tem muito perfil fake e falso | 8 | ✓✗✓✗✓✓✓✗ | 63% | 1.00 | 0.65 |
| 6 | golpista pediu dinheiro e pix | 8 | ✗✗✗✗✗✗✗✗ | 0% | 0.00 | 0.00 |
| 7 | a verificação de foto não funciona | 8 | ✓✓✗✗✓✗✗✓ | 50% | 1.00 | 0.59 |
| 8 | o app trava e fecha sozinho | 8 | ✓✓✗✓✗✓✗✓ | 63% | 1.00 | 0.69 |
| 9 | não consigo entrar na minha conta | 8 | ✗✗✗✗✗✗✗✗ | 0% | 0.00 | 0.00 |
| 10 | o código de verificação por sms não chega | 6 | ✓✓✓✓✓✓ | 100% | 1.00 | 1.00 |
| 11 | as mensagens e conversas sumiram | 8 | ✓✓✓✓✗✓✓✓ | 88% | 1.00 | 0.90 |
| 12 | meus matches somem do nada | 8 | ✓✓✓✓✓✓✗✓ | 88% | 1.00 | 0.92 |
| 13 | o preço é muito caro | 5 | ✓✓✓✓✓ | 100% | 1.00 | 1.00 |
| 14 | tudo é pago, tem que pagar para ver quem curtiu | 8 | ✓✓✓✓✓✓✓✓ | 100% | 1.00 | 1.00 |
| 15 | o suporte não responde ninguém ajuda | 6 | ✓✓✓✓✓✓ | 100% | 1.00 | 1.00 |
| 16 | a localização está errada | 1 | ✗ | 0% | 0.00 | 0.00 |
| 17 | só aparece gente muito longe de outra cidade | 6 | ✓✗✓✓✓✓ | 83% | 1.00 | 0.81 |
| 18 | acabaram minhas curtidas, limite de likes por dia | 8 | ✓✓✗✗✓✗✓✓ | 63% | 1.00 | 0.67 |
| 19 | não consigo excluir minha conta | 4 | ✓✓✓✓ | 100% | 1.00 | 1.00 |
| 20 | tem anúncio e propaganda demais | 5 | ✓✓✓✓✓ | 100% | 1.00 | 1.00 |
| 21 | só a mulher pode mandar a primeira mensagem | 8 | ✓✓✓✓✓✗✓✓ | 88% | 1.00 | 0.91 |
| 22 | as notificações não chegam | 8 | ✗✗✗✓✓✓✓✗ | 50% | 0.25 | 0.38 |
| 23 | depois da atualização ficou pior | 8 | ✓✓✓✓✓✓✗✓ | 88% | 1.00 | 0.92 |
| 24 | conheci meu namorado aqui | 2 | ✓✓ | 100% | 1.00 | 1.00 |
| 25 | app fácil e simples de usar | 8 | ✗✗✓✗✗✗✗✓ | 25% | 0.33 | 0.21 |
| 26 | disseram que sou menor de idade | 8 | ✓✓✓✓✓✓✓✓ | 100% | 1.00 | 1.00 |
| 27 | as fotos não carregam | 8 | ✓✓✓✓✓✓✓✓ | 100% | 1.00 | 1.00 |
| 28 | me sinto inseguro, falta segurança e privacidade | 3 | ✓✗✗ | 33% | 1.00 | 0.47 |
| 29 | recebi mensagens ofensivas e assédio | 8 | ✓✗✗✗✗✗✓✗ | 25% | 1.00 | 0.34 |
| 30 | muito perfil de garota de programa vendendo conteúdo | 7 | ✗✗✗✗✗✗✗ | 0% | 0.00 | 0.00 |
| 31 | o widget não atualiza | 5 | ✓✓✓✗✗ | 60% | 1.00 | 0.72 |
| 32 | não consigo conectar com meu parceiro | 3 | ✗✓✗ | 33% | 0.50 | 0.30 |
| 33 | a localização do meu parceiro está errada | 1 | ✓ | 100% | 1.00 | 1.00 |
| 34 | minhas fotos e memórias sumiram | 7 | ✗✓✓✓✓✗✗ | 57% | 0.50 | 0.54 |
| 35 | a assinatura é muito cara | 8 | ✓✗✗✓✓✓✓✓ | 75% | 1.00 | 0.71 |
| 36 | queria mais perguntas e jogos para o casal | 8 | ✓✓✗✗✓✓✗✗ | 50% | 1.00 | 0.60 |
| 37 | amo o bichinho que a gente cuida junto | 8 | ✓✗✓✗✓✗✗✗ | 38% | 1.00 | 0.48 |
| 38 | adoro o contador de dias de namoro | 8 | ✗✗✗✗✗✗✗✗ | 0% | 0.00 | 0.00 |
| 39 | parece um app espião que vigia o parceiro | 6 | ✓✓✗✗✗✗ | 33% | 1.00 | 0.49 |
| 40 | gasta muita bateria | 3 | ✓✓✓ | 100% | 1.00 | 1.00 |
| 41 | demora para sincronizar e atualizar | 8 | ✓✗✓✓✓✗✗✓ | 63% | 1.00 | 0.67 |
| 42 | aproximou eu e meu namorado | 8 | ✓✓✓✗✓✓✓✓ | 88% | 1.00 | 0.89 |
| 43 | a tradução para português é ruim | 6 | ✓✓✓✓✓✓ | 100% | 1.00 | 1.00 |
| 44 | muita propaganda e anúncio | 3 | ✓✓✓ | 100% | 1.00 | 1.00 |
| 45 | queria uma lista de tarefas do casal | 8 | ✗✓✗✗✗✗✗✗ | 13% | 0.50 | 0.16 |
| 51 | o backup no google drive não funciona | 0 |  | 0% | 0.00 | 0.00 |

> COMO LER: MRR perto de 1 com precision baixa = o primeiro resultado costuma ser bom, o
> resto é enchimento. É o caso aqui: pro LLM isso importa, porque ele cita os primeiros.
> Precision e recall sao gangorra: devolver mais reviews sobe recall e derruba precision.
> EXERCICIO: rode com MIN_SIM=0.60 node evals/estudo/02-metricas-busca.ts e compare as medias.

