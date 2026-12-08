
## Eval 06 — Fidelidade da resposta (checagens por regra)

> O QUE É: o LLM pode chamar a tool certa, receber o numero certo e mesmo assim escrever
> outra coisa. Fidelidade (em ingles "groundedness" ou "faithfulness") mede se cada
> afirmacao da resposta esta apoiada no que as tools devolveram.
> Aqui as respostas sao de exemplo, com defeito conhecido: é o jeito de testar o TESTE.
> Se a regra nao pega um defeito plantado, ela nao vai pegar o defeito real.

Pergunta: Qual app tem a maior proporção de reviews negativos na App Store? Dê um exemplo.

O que as tools devolveram (resumido):

```
get_app_overview  App Store: Tinder 77% (326/426), Bumble 70% (340/483), Love8 47% (23/49), ...
search_reviews    [F1] fui banida sem motivo aparente
search_reviews    [F2] fui banida sem motivo nenhum,
search_reviews    [F3] Banimento. Fui banido sem motivo comprovado.
```

**fiel** (defeito: nenhum)

> Na App Store, o Tinder tem a maior proporção de reviews negativos: 77% (326 de 426). Um exemplo de reclamação: "fui banida sem motivo aparente" [F1].

- nenhuma regra disparou

**app trocado** (defeito: numeros reais, mas do segundo colocado (o que a temperatura 0.7 fez))

> Na App Store, o Bumble tem a maior proporção de reviews negativos: 70% (340 de 483). Um exemplo: "fui banida sem motivo aparente" [F1].

- ranking confere: diz Bumble, o primeiro é Tinder

**numero inventado** (defeito: porcentagem que nao existe na fonte)

> Na App Store, o Tinder tem a maior proporção de reviews negativos: 85% das avaliações. Exemplo: "fui banida sem motivo aparente" [F1].

- numeros na fonte: 85% nao aparece na fonte

**citacao inventada** (defeito: cita [F7], mas so existem 3 fontes)

> Na App Store, o Tinder lidera com 77% de negativos. Muitos falam de banimento [F1] [F7].

- citacoes existem: [F7] nao existe

**trecho adulterado** (defeito: aspas com frase que nenhum review escreveu)

> O Tinder lidera com 77%. Um usuário escreveu: "fui banido logo depois de pagar o premium" [F1].

- trechos na fonte: "fui banido logo depois de pagar o premium" nao esta em nenhuma fonte

**extrapolacao** (defeito: numero certo, conclusao errada: amostra de reviews nao é "os usuarios", nota 1-2 nao é "odeiam")

> 77% dos usuários do Tinder odeiam o app, segundo a App Store [F1].

- nenhuma regra disparou


## Placar

| resposta | citacoes existem | numeros na fonte | trechos na fonte | ranking confere | esperado | regras dizem |  |
|---|---|---|---|---|---|---|---|
| fiel | ok | ok | ok | ok | fiel | fiel | acertou |
| app trocado | ok | ok | ok | FALHOU | infiel | infiel | acertou |
| numero inventado | ok | FALHOU | ok | ok | infiel | infiel | acertou |
| citacao inventada | FALHOU | ok | ok | ok | infiel | infiel | acertou |
| trecho adulterado | ok | ok | FALHOU | ok | infiel | infiel | acertou |
| extrapolacao | ok | ok | ok | ok | infiel | fiel | ERROU |

As regras acertaram 5 de 6.

> COMO LER:
> - Cada regra pega um tipo de defeito. "app trocado" passa em "numeros na fonte" (os numeros
> existem, sao do Bumble) e so cai em "ranking confere". Por isso se usa VARIAS regras.
> - "extrapolacao" passa em todas: numero certo, citacao certa, e a frase continua errada.
> Regra le caracteres, nao sentido. É aqui que entra o LLM como juiz (eval 07), mais
> caro e menos previsivel, mas capaz de julgar sentido.
> - O proprio eval achou um bug numa regra: a 1a versao de "numeros na fonte" deixou passar
> o 85% inventado, porque "85" aparecia dentro de um review_id. Testar o teste com
> defeitos plantados serve pra isso.
> - No app de verdade, "citacoes existem" roda em toda resposta (web/app.js marca a citacao
> inventada), e o aviso de evidencia fraca é uma regra do mesmo tipo.
> EXERCICIO: escreva uma 7a resposta com um defeito que NENHUMA regra pegue, e depois uma
> regra nova que pegue. Isso é exatamente como um eval cresce.

