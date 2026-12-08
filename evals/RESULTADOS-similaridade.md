# Avaliação dos limites de similaridade

51 perguntas (46 sobre temas da base, 5 fora do assunto), base com 4686 reviews. Gerado por `node evals/similaridade.ts`. Limites em uso: busca 0.5 com corte em melhor − 0.2, contagem híbrida 0.45.

## Busca (search_reviews, top 8)

| limite | precisão@8 | perguntas do tema com resultado | perguntas fora do assunto com resultado |
|---:|---:|---:|---:|
| 0.35 | 57% | 100% | 100% |
| 0.40 | 59% | 98% | 80% |
| 0.45 | 61% | 98% | 80% |
| 0.50 | 61% | 98% | 40% |
| 0.55 | 65% | 96% | 20% |
| 0.60 | 64% | 89% | 20% |
| 0.65 | 76% | 78% | 20% |
| 0.70 | 83% | 59% | 0% |

### Corte relativo ao melhor resultado

| limite | corte | precisão@8 | perguntas do tema com resultado | reviews devolvidos (média) |
|---:|---|---:|---:|---:|
| 0.50 | sem corte | 61% | 98% | 7.0 |
| 0.55 | sem corte | 65% | 96% | 6.3 |
| 0.50 | melhor − 0.10 | 68% | 98% | 4.4 |
| 0.50 | melhor − 0.15 | 65% | 98% | 5.8 |
| 0.50 | melhor − 0.20 | 65% | 98% | 6.4 |
| 0.50 | melhor − 0.25 | 63% | 98% | 6.7 |
| 0.55 | melhor − 0.10 | 71% | 96% | 4.1 |
| 0.55 | melhor − 0.15 | 69% | 96% | 5.3 |
| 0.55 | melhor − 0.20 | 68% | 96% | 5.8 |
| 0.55 | melhor − 0.25 | 66% | 96% | 6.2 |

## Contagem (count_reviews_by_topic)

| limite | só similaridade: precisão | recall | F1 | híbrida: precisão | recall | F1 | contados fora do assunto (híbrida) |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 0.35 | 22% | 43% | 29% | 65% | 32% | 43% | 22 |
| 0.40 | 27% | 32% | 29% | 68% | 25% | 36% | 14 |
| 0.45 | 32% | 22% | 26% | 71% | 18% | 29% | 6 |
| 0.50 | 39% | 15% | 22% | 74% | 13% | 22% | 5 |
| 0.55 | 47% | 11% | 17% | 78% | 9% | 16% | 1 |
| 0.60 | 57% | 7% | 12% | 82% | 6% | 11% | 0 |
| 0.65 | 67% | 4% | 8% | 90% | 4% | 7% | 0 |
| 0.70 | 80% | 2% | 5% | 95% | 2% | 4% | 0 |

## Por pergunta, nos limites em uso (busca 0.5 e melhor − 0.2, contagem 0.45)

| # | query | reviews na busca | precisão@8 | contados (híbrida) | precisão da contagem | do tema no escopo |
|---:|---|---:|---:|---:|---:|---:|
| 1 | fui banido sem motivo | 8 | 100% | 83 | 98% | 179 |
| 2 | cancelei a assinatura e continuaram cobrando | 8 | 88% | 118 | 42% | 133 |
| 3 | pedi reembolso e não devolveram meu dinheiro | 6 | 67% | 18 | 72% | 33 |
| 4 | não aparece ninguém e não consigo nenhum match | 8 | 38% | 50 | 58% | 309 |
| 5 | tem muito perfil fake e falso | 8 | 63% | 39 | 36% | 33 |
| 6 | golpista pediu dinheiro e pix | 8 | 0% | 17 | 12% | 64 |
| 7 | a verificação de foto não funciona | 8 | 50% | 37 | 43% | 62 |
| 8 | o app trava e fecha sozinho | 8 | 63% | 10 | 80% | 47 |
| 9 | não consigo entrar na minha conta | 8 | 0% | 34 | 85% | 281 |
| 10 | o código de verificação por sms não chega | 6 | 100% | 82 | 87% | 133 |
| 11 | as mensagens e conversas sumiram | 8 | 88% | 25 | 100% | 132 |
| 12 | meus matches somem do nada | 8 | 88% | 46 | 100% | 287 |
| 13 | o preço é muito caro | 5 | 100% | 28 | 100% | 131 |
| 14 | tudo é pago, tem que pagar para ver quem curtiu | 8 | 100% | 221 | 93% | 993 |
| 15 | o suporte não responde ninguém ajuda | 6 | 100% | 9 | 89% | 120 |
| 16 | a localização está errada | 1 | 0% | 0 | — | 46 |
| 17 | só aparece gente muito longe de outra cidade | 6 | 83% | 20 | 95% | 109 |
| 18 | acabaram minhas curtidas, limite de likes por dia | 8 | 63% | 47 | 74% | 448 |
| 19 | não consigo excluir minha conta | 4 | 100% | 24 | 100% | 149 |
| 20 | tem anúncio e propaganda demais | 5 | 100% | 24 | 79% | 42 |
| 21 | só a mulher pode mandar a primeira mensagem | 8 | 88% | 36 | 94% | 100 |
| 22 | as notificações não chegam | 8 | 50% | 29 | 52% | 31 |
| 23 | depois da atualização ficou pior | 8 | 88% | 37 | 73% | 88 |
| 24 | conheci meu namorado aqui | 2 | 100% | 17 | 47% | 40 |
| 25 | app fácil e simples de usar | 8 | 25% | 15 | 53% | 30 |
| 26 | disseram que sou menor de idade | 8 | 100% | 13 | 100% | 346 |
| 27 | as fotos não carregam | 8 | 100% | 19 | 100% | 111 |
| 28 | me sinto inseguro, falta segurança e privacidade | 3 | 33% | 2 | 100% | 41 |
| 29 | recebi mensagens ofensivas e assédio | 8 | 25% | 20 | 25% | 29 |
| 30 | muito perfil de garota de programa vendendo conteúdo | 7 | 0% | 13 | 8% | 28 |
| 31 | o widget não atualiza | 5 | 60% | 9 | 67% | 16 |
| 32 | não consigo conectar com meu parceiro | 3 | 33% | 4 | 50% | 42 |
| 33 | a localização do meu parceiro está errada | 1 | 100% | 2 | 100% | 25 |
| 34 | minhas fotos e memórias sumiram | 7 | 57% | 11 | 82% | 59 |
| 35 | a assinatura é muito cara | 8 | 75% | 7 | 43% | 265 |
| 36 | queria mais perguntas e jogos para o casal | 8 | 50% | 38 | 47% | 213 |
| 37 | amo o bichinho que a gente cuida junto | 8 | 38% | 4 | 75% | 35 |
| 38 | adoro o contador de dias de namoro | 8 | 0% | 86 | 10% | 54 |
| 39 | parece um app espião que vigia o parceiro | 6 | 33% | 41 | 20% | 15 |
| 40 | gasta muita bateria | 3 | 100% | 13 | 100% | 26 |
| 41 | demora para sincronizar e atualizar | 8 | 63% | 13 | 100% | 80 |
| 42 | aproximou eu e meu namorado | 8 | 88% | 47 | 100% | 216 |
| 43 | a tradução para português é ruim | 6 | 100% | 42 | 100% | 58 |
| 44 | muita propaganda e anúncio | 3 | 100% | 24 | 100% | 71 |
| 45 | queria uma lista de tarefas do casal | 8 | 13% | 16 | 31% | 57 |
| 46 | o pix não caiu na minha conta do banco | 8 | — | 4 | — | fora do assunto |
| 47 | receita de bolo de chocolate fofinho | 0 | — | 0 | — | fora do assunto |
| 48 | o motor do carro está fazendo barulho | 0 | — | 0 | — | fora do assunto |
| 49 | meu time perdeu a final do campeonato | 3 | — | 1 | — | fora do assunto |
| 50 | a entrega do mercado atrasou duas horas | 0 | — | 1 | — | fora do assunto |
| 51 | o backup no google drive não funciona | 0 | — | 0 | — | 3 |

## Similaridade do melhor review por pergunta

Onde fica a fronteira entre "a base fala disso" e "a base não fala disso".

| # | query | melhor similaridade | reviews do tema no escopo (gabarito) |
|---:|---|---:|---:|
| 1 | fui banido sem motivo | 0.978 | 179 |
| 2 | cancelei a assinatura e continuaram cobrando | 0.862 | 133 |
| 3 | pedi reembolso e não devolveram meu dinheiro | 0.858 | 33 |
| 4 | não aparece ninguém e não consigo nenhum match | 0.787 | 309 |
| 5 | tem muito perfil fake e falso | 0.657 | 33 |
| 6 | golpista pediu dinheiro e pix | 0.677 | 64 |
| 7 | a verificação de foto não funciona | 0.714 | 62 |
| 8 | o app trava e fecha sozinho | 0.805 | 47 |
| 9 | não consigo entrar na minha conta | 0.883 | 281 |
| 10 | o código de verificação por sms não chega | 0.842 | 133 |
| 11 | as mensagens e conversas sumiram | 0.676 | 132 |
| 12 | meus matches somem do nada | 0.764 | 287 |
| 13 | o preço é muito caro | 0.863 | 131 |
| 14 | tudo é pago, tem que pagar para ver quem curtiu | 0.925 | 993 |
| 15 | o suporte não responde ninguém ajuda | 0.663 | 120 |
| 16 | a localização está errada | 0.542 | 46 |
| 17 | só aparece gente muito longe de outra cidade | 0.803 | 109 |
| 18 | acabaram minhas curtidas, limite de likes por dia | 0.665 | 448 |
| 19 | não consigo excluir minha conta | 0.986 | 149 |
| 20 | tem anúncio e propaganda demais | 0.841 | 42 |
| 21 | só a mulher pode mandar a primeira mensagem | 0.675 | 100 |
| 22 | as notificações não chegam | 0.660 | 31 |
| 23 | depois da atualização ficou pior | 0.793 | 88 |
| 24 | conheci meu namorado aqui | 0.861 | 40 |
| 25 | app fácil e simples de usar | 0.770 | 30 |
| 26 | disseram que sou menor de idade | 0.742 | 346 |
| 27 | as fotos não carregam | 0.749 | 111 |
| 28 | me sinto inseguro, falta segurança e privacidade | 0.598 | 41 |
| 29 | recebi mensagens ofensivas e assédio | 0.680 | 29 |
| 30 | muito perfil de garota de programa vendendo conteúdo | 0.619 | 28 |
| 31 | o widget não atualiza | 0.640 | 16 |
| 32 | não consigo conectar com meu parceiro | 0.589 | 42 |
| 33 | a localização do meu parceiro está errada | 0.562 | 25 |
| 34 | minhas fotos e memórias sumiram | 0.617 | 59 |
| 35 | a assinatura é muito cara | 0.717 | 265 |
| 36 | queria mais perguntas e jogos para o casal | 0.657 | 213 |
| 37 | amo o bichinho que a gente cuida junto | 0.702 | 35 |
| 38 | adoro o contador de dias de namoro | 0.712 | 54 |
| 39 | parece um app espião que vigia o parceiro | 0.826 | 15 |
| 40 | gasta muita bateria | 0.772 | 26 |
| 41 | demora para sincronizar e atualizar | 0.630 | 80 |
| 42 | aproximou eu e meu namorado | 0.712 | 216 |
| 43 | a tradução para português é ruim | 0.945 | 58 |
| 44 | muita propaganda e anúncio | 0.822 | 71 |
| 45 | queria uma lista de tarefas do casal | 0.627 | 57 |
| 46 | o pix não caiu na minha conta do banco | 0.682 | fora do assunto |
| 47 | receita de bolo de chocolate fofinho | 0.454 | fora do assunto |
| 48 | o motor do carro está fazendo barulho | 0.367 | fora do assunto |
| 49 | meu time perdeu a final do campeonato | 0.525 | fora do assunto |
| 50 | a entrega do mercado atrasou duas horas | 0.472 | fora do assunto |
| 51 | o backup no google drive não funciona | 0.374 | 3 |
