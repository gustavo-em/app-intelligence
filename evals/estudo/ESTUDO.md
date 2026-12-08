# Trilha de estudo: evals em projeto de IA

Sete evals pequenos, um conceito cada, rodando em cima deste projeto (busca
semântica de reviews + LLM que responde com elas). Cada um imprime no terminal
o que mede, os números e como ler, e grava o mesmo texto em
[`resultados/`](resultados).

```bash
npm run estudo          # roda os 7 em sequência (~10 s, sem internet)
npm run estudo:01       # ou um de cada vez: estudo:01 ... estudo:07
```

## O que é um eval (e por que não é só um teste)

| | Teste (o que você já faz em RN) | Eval |
|---|---|---|
| Pergunta | "funciona?" | "quão bem funciona?" |
| Resultado | passa ou falha | um número (63%, 0.80) |
| Quando quebra | erro, exceção, tela vermelha | nada quebra: a resposta só fica um pouco pior |
| Precisa de | asserção (`expect(x).toBe(y)`) | **gabarito**: um conjunto de casos com a resposta certa |
| Uso | bloquear merge | comparar duas versões e escolher |

Em app de IA quase nada falha com erro. O modelo sempre responde alguma
coisa. Sem eval você troca um limite, o modelo ou o prompt "no olho" e não sabe
se melhorou. O projeto tem os dois tipos: [`../mcp.test.ts`](../mcp.test.ts) são
testes (`npm test`) e tudo nesta pasta são evals.

O gabarito daqui é [`../perguntas.ts`](../perguntas.ts): 51 perguntas, cada uma
com uma regex escrita à mão do que conta como "review sobre o tema". Abra o
arquivo antes de começar. **O eval é tão bom quanto o gabarito.**

## O mapa

| # | Eval | Pergunta que responde | Olha | Custa |
|---|---|---|---|---|
| 01 | [cosseno](01-cosseno.ts) | o que o número de similaridade quer dizer? | embedding | grátis |
| 02 | [métricas de busca](02-metricas-busca.ts) | a busca traz o review certo, e no topo? | busca | grátis |
| 03 | [limite](03-limite.ts) | onde cortar "a base fala disso"? | busca | grátis |
| 04 | [regressão](04-regressao.ts) | minha mudança piorou o que funcionava? | busca | grátis |
| 05 | [robustez](05-robustez.ts) | e se o usuário escrever diferente? | busca | grátis |
| 06 | [fidelidade](06-fidelidade.ts) | a resposta diz só o que a tool devolveu? | resposta | grátis |
| 07 | [LLM juiz](07-llm-juiz.ts) | um LLM consegue julgar o que a regra não pega? | resposta | 1 chamada de LLM por caso |
| — | [temperatura](../llm-runner.js) | 0, 0.2 ou 0.7? | modelo inteiro | 36 respostas no navegador |

A ordem importa: de 01 a 05 você avalia a **busca** (o "R" do RAG), de 06 a
07 a **resposta** (o "G"). Se a busca traz lixo, nenhum prompt salva a resposta.
Por isso se avalia de baixo pra cima.

---

## 01 — Similaridade do cosseno

**Conceito.** O modelo de embedding vira cada frase num vetor de 384 números.
Cosseno mede o ângulo entre dois vetores: 1 é o mesmo sentido, 0 é nada a ver.
A busca inteira é "ache os reviews de maior cosseno com a pergunta".

**Paralelo RN.** É como um `useMemo` com igualdade aproximada em vez de `===`:
"esses dois objetos são parecidos o bastante?". O limite (0.50) é o "parecido o
bastante".

**O que olhar.** As armadilhas medidas: "consegui reembolso" × "não consegui
reembolso" dá 0.64, porque negação quase não pesa. "Perdeu a final do
campeonato" × "perdi as partidas do jogo" dá 0.77.

**Leve daqui.** O embedding mede *sobre o que* a frase fala, não *o que* ela
afirma.

## 02 — Métricas de busca

**Conceito.** A busca devolve uma fila ordenada. Marque cada item ✓/✗ pelo
gabarito e resuma a fila:

- **precision@k**: dos que vieram, quantos prestam;
- **recall@k**: dos que existem, quantos vieram;
- **MRR**: em que posição está o primeiro ✓;
- **nDCG**: ✓ no topo vale mais que ✓ no fim.

**Paralelo RN.** Uma FlatList de resultados. A precision mede o lixo na lista.
O MRR mede se o usuário acha o que quer sem rolar.

**O que olhar.** O passo a passo da pergunta 9: similaridade 0.88 e ainda assim
✗ ("criar conta" ≠ "entrar na conta"). MRR alto com precision média quer dizer
que o topo é bom e o resto é enchimento.

## 03 — Escolher um limite

**Conceito.** Decisão binária ("a base fala disso?") avaliada com a **matriz de
confusão** (VP, FP, FN, VN), mais precision, recall e F1. É o mesmo raciocínio
de detector de spam, alerta de fraude ou teste médico.

**Paralelo RN.** Um debounce: curto demais dispara à toa (FP), longo demais
perde o evento (FN). Não existe valor certo, existe o erro que custa menos.

**O que olhar.** A lista ordenada por similaridade. "Meu cachorro está com
pulgas" (0.65) e "o banco bloqueou meu cartão" (0.74) passam de reclamações
reais. Esses **negativos difíceis** é que definem o limite. Acurácia engana
quando os grupos têm tamanhos diferentes.

## 04 — Regressão (golden set)

**Conceito.** Foto do top 5 de cada pergunta num momento bom
(`linha-de-base.json`). A cada mudança o eval compara com a foto e diz o que
mudou, pra melhor ou pra pior.

**Paralelo RN.** É o snapshot test do Jest. `--atualizar` é o `jest -u`.

**Faça.**

```bash
MIN_SIM=0.65 npm run estudo:04
```

Lê a tabela: 22 perguntas pioram. Depois rode de novo sem a variável pra
voltar ao normal.

## 05 — Robustez

**Conceito.** A mesma intenção escrita de 6 jeitos: erro de digitação, sem
acento, sinônimo, inglês, "jeito de analista", pergunta ao chat. Mede quanto a
resposta muda em relação à original.

**Paralelo RN.** Testar a tela com fonte grande, RTL e teclado diferente: o
mesmo conteúdo em condições reais.

**O que olhar.** "Jeito de analista" ("reclamações sobre banimento") troca
quase todos os reviews. Review é escrito por quem sofre o problema. É a prova
de por que o LLM reescreve a pergunta antes de chamar a busca.

## 06 — Fidelidade (groundedness)

**Conceito.** Chama as tools de verdade, monta 6 respostas (1 fiel e 5 com
defeito plantado, os mesmos que o Qwen 3B cometeu) e roda 4 regras:

- as citações existem;
- os números estão na fonte;
- os trechos estão na fonte;
- o ranking confere.

**Testar o teste**: se a regra não pega o defeito plantado, também não vai
pegar o real.

**Paralelo RN.** Um teste de contrato de API: a tela mostra só campos que o
backend mandou?

**O que olhar.** O eval achou um bug na própria regra. A primeira versão
aceitava um "85%" inventado porque "85" aparecia dentro de um review_id. A
"extrapolação" ("77% dos usuários odeiam o app") passa em todas as regras:
regra lê caracteres, não sentido.

## 07 — LLM como juiz

**Conceito.** Um LLM com uma **rubrica** julga a resposta. Ele pega o que regra
não pega (sentido), mas custa caro, demora e muda de ideia. Por isso o juiz
também é avaliado: contra o gabarito e contra ele mesmo (`REPETICOES=3`).

**Como rodar.** Precisa de um LLM local. Hoje o LM Studio está sem modelo
baixado.

1. Baixe um modelo de 7B ou mais no LM Studio (~5 GB, veja o espaço em disco).
2. Ligue o servidor (porta 1234).
3. Rode:

   ```bash
   npm run estudo:07
   ```

Sem servidor, o eval explica o que faria e sai.

**Paralelo RN.** Code review por outra pessoa: pega o que o lint não pega, mas
cada revisor julga um pouco diferente.

**Leve daqui.** Na prática: regra primeiro (barata e sempre igual), juiz só no
que sobra.

## Temperatura (já rodado, no navegador)

[`../llm-runner.js`](../llm-runner.js) roda 12 perguntas no modelo do navegador
em 3 temperaturas. O resultado está em
[`../RESULTADOS-llm.md`](../RESULTADOS-llm.md): 0 e 0.2 empatam, e com 0.7 o
modelo trocou o app nas perguntas de número. É o eval mais caro (≈ 1 min por
resposta) e o único que mede o sistema inteiro de ponta a ponta.

---

## Vocabulário de bolso

| termo | em uma linha |
|---|---|
| gabarito / golden set | casos com a resposta certa, escritos à mão; a base de qualquer eval |
| embedding | frase → vetor; frases parecidas viram vetores próximos |
| cosseno | ângulo entre dois vetores; 1 = igual, 0 = nada a ver |
| precision | do que eu devolvi, quanto presta |
| recall | do que existia, quanto eu achei |
| F1 | média harmônica das duas; cai se qualquer uma cair |
| MRR | 1 / posição do primeiro acerto |
| nDCG | qualidade da ordem: acerto no topo vale mais |
| VP / FP / FN / VN | as quatro caixas da matriz de confusão |
| negativo difícil | caso fora do tema que parece do tema; é o que testa o limite |
| regressão | comparar com uma foto do sistema bom |
| robustez | mesma intenção, escrita diferente, mesmo resultado? |
| fidelidade / groundedness | a resposta só afirma o que as fontes dizem |
| LLM como juiz | um modelo avalia outro com uma rubrica |
| temperatura | aleatoriedade da geração; 0 = sempre a mesma resposta |

## Exercícios, em ordem

1. **01:** adicione um par de frases seu. Escreva o número que você espera antes de rodar.
2. **03:** adicione 3 negativos difíceis em `FORA_EXTRA` e veja o F1 mudar.
3. **04:** rode `SEARCH_RELATIVE_CUT=0.05 npm run estudo:04`. Explique em uma frase por que as perguntas mudaram.
4. **05:** escreva a variação mais difícil que você conseguir para a pergunta 19.
5. **06:** escreva uma 7ª resposta com um defeito que nenhuma regra pegue. Depois, a regra que pega.
6. **Projeto seu:** escolha 10 perguntas de um app que você conhece, escreva o gabarito e rode o 02 nelas.
