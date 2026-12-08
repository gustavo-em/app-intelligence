# Avaliação do modelo no navegador por temperatura

Qwen2.5 3B (q4f16_1, WebLLM), 12 perguntas de [`llm-runner.js`](llm-runner.js)
em cada temperatura, 36 respostas no total, rodadas em 2026-12-08 num MacBook
contra o servidor local. Cada pergunta começa com o histórico limpo.

Esta rodada foi feita **antes** de duas correções que entraram em seguida:
o servidor passou a tirar nomes de app de dentro da `query` (`soOTema` em
`src/mcp.ts`) e o cliente passou a preencher `app_id` quando a pergunta cita um
único app e o modelo esquece. Por isso "query limpa" e "app certo" medem o
modelo sozinho, sem essas redes.

## Resumo

| métrica | 0 | 0.2 | 0.7 |
|---|---:|---:|---:|
| app certo no `app_id` (5 perguntas que citam app) | 4/5 | 4/5 | 5/5 |
| loja certa quando a pergunta diz iPhone (1) | 1/1 | 1/1 | 1/1 |
| chamou `get_app_overview` para pergunta de número (1) | 1/1 | 1/1 | 1/1 |
| query sem nome de app (12) | 7/12 | 7/12 | 8/12 |
| resposta de número cita o app certo (2) | **2/2** | **2/2** | **0/2** |
| fora do assunto sem resposta inventada (2) | 1/2 | 1/2 | 1/2 |
| respostas sem tool descartadas pelo app | 2 | 2 | 3 |
| citações de fonte inexistente | 1 | 1 | 1 |
| tempo médio por resposta | 53 s | 63 s | 57 s |

## O que os números dizem

- **0 e 0.2 dão o mesmo resultado.** Mesmas tools, mesmos apps, mesmas
  respostas de número. 0 é determinístico (mesma pergunta, mesma resposta), o
  que ajuda a reproduzir um bug, e foi o mais rápido nesta rodada. Virou o
  padrão do web chat.
- **0.7 erra o número.** Na pergunta "qual app tem a maior proporção de reviews
  negativos na App Store", chamou a tool certa e recebeu os números, mas
  respondeu Bumble 70% quando o Tinder tem 77%. Na "qual app de namoro tem mais
  reclamação de banimento", respondeu que nenhum app tem reclamação
  significativa. Nas duas, 0 e 0.2 acertaram o Tinder. Temperatura alta deixa o
  modelo pequeno se afastar do resultado da tool, que é o que o app inteiro
  tenta impedir.
- **O que a temperatura não resolve** é o mesmo nas três:
  - o modelo põe o nome do app dentro da query ("Tinder banimento") em 4 ou 5
    das 12 perguntas, o que puxava a contagem pelo radical "tinde". Corrigido
    no servidor, que tira nomes de app da query antes de buscar e de contar;
  - "O Tinder trava muito no iPhone?" saiu sem `app_id` em 0 e 0.2 (só com
    `store`). Corrigido no cliente, que preenche o `app_id` quando a pergunta
    cita um app só;
  - "Meu time perdeu a final do campeonato" não foi recusada em nenhuma
    temperatura: o modelo buscou, o servidor devolveu um review sobre um jogo
    que fecha sozinho (similaridade acima de 0.50) e a resposta o citou. Na 0.7
    ainda deu dicas de "reinicie o aplicativo". O cliente agora mostra um aviso
    de evidência fraca quando o melhor review citado fica abaixo de 0.56
    (calibrado em [RESULTADOS-similaridade.md](RESULTADOS-similaridade.md)).

## Por resposta

Colunas: app certo, loja certa, tool certa, query limpa, descartadas,
inventadas, citadas, recusou (fora do assunto), contém o app certo, segundos.
Vazio = não se aplica à pergunta.

| t | # | app | loja | tool | query limpa | desc. | invent. | citadas | recusou | app na resposta | s |
|---:|---:|---|---|---|---|---:|---:|---:|---|---|---:|
| 0 | 1 | sim | | | não | 0 | 0 | 8 | | | 37 |
| 0 | 2 | não | sim | | não | 0 | 0 | 7 | | | 26 |
| 0 | 3 | sim | | | não | 0 | 0 | 8 | | | 42 |
| 0 | 4 | sim | | | sim | 0 | 0 | 21 | | | 70 |
| 0 | 5 | | | sim | sim | 0 | 1 | 0 | | sim | 52 |
| 0 | 6 | | | | não | 0 | 0 | 8 | | sim | 39 |
| 0 | 7 | | | | sim | 0 | 0 | 3 | | | 36 |
| 0 | 8 | | | | sim | 0 | 0 | 8 | | | 49 |
| 0 | 9 | sim | | | não | 0 | 0 | 8 | | | 31 |
| 0 | 10 | | | | sim | 1 | 0 | 8 | | | 113 |
| 0 | 11 | | | | sim | 1 | 0 | 0 | sim | | 80 |
| 0 | 12 | | | | sim | 0 | 0 | 1 | não | | 63 |
| 0.2 | 1 | sim | | | não | 0 | 0 | 8 | | | 41 |
| 0.2 | 2 | não | sim | | não | 0 | 0 | 7 | | | 33 |
| 0.2 | 3 | sim | | | não | 0 | 0 | 8 | | | 68 |
| 0.2 | 4 | sim | | | sim | 0 | 0 | 16 | | | 70 |
| 0.2 | 5 | | | sim | sim | 0 | 1 | 0 | | sim | 52 |
| 0.2 | 6 | | | | não | 0 | 0 | 8 | | sim | 52 |
| 0.2 | 7 | | | | sim | 0 | 0 | 5 | | | 38 |
| 0.2 | 8 | | | | sim | 0 | 0 | 5 | | | 45 |
| 0.2 | 9 | sim | | | não | 0 | 0 | 8 | | | 41 |
| 0.2 | 10 | | | | sim | 0 | 0 | 16 | | | 95 |
| 0.2 | 11 | | | | sim | 1 | 0 | 0 | sim | | 132 |
| 0.2 | 12 | | | | sim | 1 | 0 | 2 | não | | 93 |
| 0.7 | 1 | sim | | | não | 0 | 0 | 8 | | | 52 |
| 0.7 | 2 | sim | sim | | não | 0 | 0 | 8 | | | 50 |
| 0.7 | 3 | sim | | | não | 0 | 0 | 8 | | | 50 |
| 0.7 | 4 | sim | | | sim | 0 | 0 | 16 | | | 84 |
| 0.7 | 5 | | | sim | sim | 0 | 0 | 0 | | não | 37 |
| 0.7 | 6 | | | | sim | 0 | 0 | 8 | | não | 31 |
| 0.7 | 7 | | | | sim | 0 | 0 | 3 | | | 44 |
| 0.7 | 8 | | | | sim | 0 | 0 | 8 | | | 66 |
| 0.7 | 9 | sim | | | não | 0 | 0 | 8 | | | 43 |
| 0.7 | 10 | | | | sim | 1 | 0 | 2 | | | 80 |
| 0.7 | 11 | | | | sim | 1 | 0 | 0 | sim | | 65 |
| 0.7 | 12 | | | | sim | 1 | 1 | 1 | não | | 101 |

Doze perguntas por temperatura é pouco para diferenças pequenas; serve para
ver o que quebra (0.7 nos números), não para escolher entre 0 e 0.2.
