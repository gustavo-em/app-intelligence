
## Eval 03 — Escolher um limite

> O QUE É: 46 perguntas do tema e 19 fora dele. Pra cada limite T, o sistema "diz que fala"
> quando o melhor review passa de T. Quatro resultados possiveis:
> VP verdadeiro positivo  do tema e disse que fala        (certo)
> FP falso positivo       fora do tema e disse que fala    (inventa assunto)
> FN falso negativo       do tema e disse que nao fala     (esconde assunto)
> VN verdadeiro negativo  fora do tema e disse que nao     (certo)
> precision = VP/(VP+FP)  quando diz "fala", acerta?
> recall    = VP/(VP+FN)  dos que falam, quantos achou?
> F1        = media harmonica das duas (cai se QUALQUER uma cair)


## Distribuicao: similaridade do melhor review

Cada linha é uma pergunta. Quanto mais separados os dois grupos, mais facil achar um limite.

```
0.986 ############################## TEMA  não consigo excluir minha conta
0.978 #############################- TEMA  fui banido sem motivo
0.945 ############################-- TEMA  a tradução para português é ruim
0.925 ############################-- TEMA  tudo é pago, tem que pagar para ver quem curtiu
0.883 ##########################---- TEMA  não consigo entrar na minha conta
0.863 ##########################---- TEMA  o preço é muito caro
0.862 ##########################---- TEMA  cancelei a assinatura e continuaram cobrando
0.861 ##########################---- TEMA  conheci meu namorado aqui
0.858 ##########################---- TEMA  pedi reembolso e não devolveram meu dinheiro
0.842 #########################----- TEMA  o código de verificação por sms não chega
0.841 #########################----- TEMA  tem anúncio e propaganda demais
0.826 #########################----- TEMA  parece um app espião que vigia o parceiro
0.822 #########################----- TEMA  muita propaganda e anúncio
0.805 ########################------ TEMA  o app trava e fecha sozinho
0.803 ########################------ TEMA  só aparece gente muito longe de outra cidade
0.793 ########################------ TEMA  depois da atualização ficou pior
0.787 ########################------ TEMA  não aparece ninguém e não consigo nenhum match
0.772 #######################------- TEMA  gasta muita bateria
0.770 #######################------- TEMA  app fácil e simples de usar
0.764 #######################------- TEMA  meus matches somem do nada
0.749 ######################-------- TEMA  as fotos não carregam
0.742 ######################-------- TEMA  disseram que sou menor de idade
0.740 ######################-------- FORA* o banco bloqueou meu cartão
0.717 ######################-------- TEMA  a assinatura é muito cara
0.714 #####################--------- TEMA  a verificação de foto não funciona
0.712 #####################--------- TEMA  adoro o contador de dias de namoro
0.712 #####################--------- TEMA  aproximou eu e meu namorado
0.702 #####################--------- TEMA  amo o bichinho que a gente cuida junto
0.682 ####################---------- FORA  o pix não caiu na minha conta do banco
0.680 ####################---------- TEMA  recebi mensagens ofensivas e assédio
0.677 ####################---------- TEMA  golpista pediu dinheiro e pix
0.676 ####################---------- TEMA  as mensagens e conversas sumiram
0.675 ####################---------- TEMA  só a mulher pode mandar a primeira mensagem
0.665 ####################---------- TEMA  acabaram minhas curtidas, limite de likes por dia
0.663 ####################---------- TEMA  o suporte não responde ninguém ajuda
0.660 ####################---------- TEMA  as notificações não chegam
0.657 ####################---------- TEMA  queria mais perguntas e jogos para o casal
0.657 ####################---------- TEMA  tem muito perfil fake e falso
0.650 ####################---------- FORA  meu cachorro está com pulgas
0.640 ###################----------- TEMA  o widget não atualiza
0.630 ###################----------- TEMA  demora para sincronizar e atualizar
0.627 ###################----------- TEMA  queria uma lista de tarefas do casal
0.623 ###################----------- FORA* meu chefe não responde minhas mensagens
0.621 ###################----------- FORA* o wifi da faculdade não conecta
0.619 ###################----------- TEMA  muito perfil de garota de programa vendendo conteúdo
0.617 ###################----------- TEMA  minhas fotos e memórias sumiram
0.598 ##################------------ TEMA  me sinto inseguro, falta segurança e privacidade
0.589 ##################------------ TEMA  não consigo conectar com meu parceiro
0.588 ##################------------ FORA* o jogo do videogame travou na fase 3
0.587 ##################------------ FORA* a conta de luz veio muito cara
0.562 #################------------- TEMA  a localização do meu parceiro está errada
0.542 ################-------------- TEMA  a localização está errada
0.525 ################-------------- FORA  meu time perdeu a final do campeonato
0.508 ###############--------------- FORA  perdi meu voo no aeroporto
0.483 ##############---------------- FORA  qual a previsão do tempo para amanhã
0.472 ##############---------------- FORA  a entrega do mercado atrasou duas horas
0.470 ##############---------------- FORA  minha planta está morrendo
0.454 ##############---------------- FORA  receita de bolo de chocolate fofinho
0.433 #############----------------- FORA  o professor passou muita lição
0.407 ############------------------ FORA  a impressora não imprime
0.394 ############------------------ FORA  como declarar imposto de renda
0.374 ###########------------------- TEMA  o backup no google drive não funciona
0.372 ###########------------------- FORA  a pizza chegou fria
0.370 ###########------------------- FORA  o ônibus atrasou de novo
0.367 ###########------------------- FORA  o motor do carro está fazendo barulho

* = negativo dificil
```


## Varrendo o limite

| T | VP | FP | FN | VN | precision | recall | F1 | acuracia |
|---|---|---|---|---|---|---|---|---|
| 0.40 | 45 | 15 | 1 | 4 | 75% | 98% | 85% | 75% |
| 0.45 | 45 | 13 | 1 | 6 | 78% | 98% | 87% | 78% |
| 0.50 | 45 | 9 | 1 | 10 | 83% | 98% | 90% | 85% |
| 0.55 | 44 | 7 | 2 | 12 | 86% | 96% | 91% | 86% |
| 0.60 | 41 | 5 | 5 | 14 | 89% | 89% | 89% | 85% |
| 0.65 | 36 | 3 | 10 | 16 | 92% | 78% | 85% | 80% |
| 0.70 | 27 | 1 | 19 | 18 | 96% | 59% | 73% | 69% |
| 0.75 | 20 | 0 | 26 | 19 | 100% | 43% | 61% | 60% |
| 0.80 | 15 | 0 | 31 | 19 | 100% | 33% | 49% | 52% |


## Matriz no limite em uso (0.50) e no de melhor F1

```
T = 0.50               disse "fala"   disse "nao fala"
pergunta do tema     VP =  45        FN =   1
pergunta fora        FP =   9        VN =  10
```

```
T = 0.55               disse "fala"   disse "nao fala"
pergunta do tema     VP =  44        FN =   2
pergunta fora        FP =   7        VN =  12
```

Fora do tema que passaram de 0.50: "o pix não caiu na minha conta do banco" (0.682), "meu time perdeu a final do campeonato" (0.525), "meu cachorro está com pulgas" (0.650), "perdi meu voo no aeroporto" (0.508), "o banco bloqueou meu cartão" (0.740), "o jogo do videogame travou na fase 3" (0.588), "a conta de luz veio muito cara" (0.587), "o wifi da faculdade não conecta" (0.621), "meu chefe não responde minhas mensagens" (0.623)

> COMO LER:
> - Acuracia engana quando os grupos tem tamanhos diferentes: com 46 do tema e 19 fora,
> dizer "fala" pra tudo ja da 71% de acuracia sem decidir nada. Olhe precision e recall.
> - O limite de melhor F1 nao é automaticamente o certo: depende de qual erro custa mais.
> Aqui um FP vira resposta inventada pro usuario; um FN vira "nao achei". O projeto
> aceitou alguns FP em 0.50 e colocou uma segunda defesa: o aviso de evidencia fraca
> abaixo de 0.56 no chat. Uma regra so raramente resolve; camadas resolvem.
> - Repare nos negativos dificeis (*): sao eles que definem onde o limite pode ficar.
> Um eval so com negativos faceis ("receita de bolo") daria um limite otimista demais.
> EXERCICIO: adicione 3 negativos dificeis seus em FORA_EXTRA e veja o F1 mudar.

