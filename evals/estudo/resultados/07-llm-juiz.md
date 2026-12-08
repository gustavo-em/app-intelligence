
## Eval 07 — LLM como juiz

> O QUE É: em vez de regra escrita em codigo, um LLM le a resposta com uma rubrica e da o
> veredito. Julga SENTIDO (a regra so le caracteres), mas custa uma chamada de modelo por
> resposta, demora e pode errar ou mudar de ideia. Por isso o juiz tambem é avaliado:
> contra o gabarito (as 6 respostas com defeito conhecido) e contra ele mesmo (REPETICOES).

Nenhum LLM respondendo em http://localhost:1234/v1. Ligue o servidor do LM Studio (ou use JUIZ_URL pro Ollama) e rode de novo.

> O que este eval faria: mandar cada uma das 6 respostas do eval 06 pro juiz com a rubrica
> acima, comparar o veredito com o esperado e com as regras, e mostrar onde cada um erra.
> Resultado tipico: o juiz pega a "extrapolacao" (que as regras deixam passar), mas pode
> deixar passar um numero trocado que a regra "ranking confere" pega sem falhar nunca.
> A combinacao usada na pratica: regra primeiro (barata, sempre igual), juiz so no que
> sobra.

