/**
 * llm-runner.js — avaliacao do modelo no navegador, em varias temperaturas.
 *
 * Uso: abra http://localhost:8787/?modelo=3B (ou o site publicado), espere o
 * modelo carregar, cole este arquivo no console e rode:
 *     await avaliarLLM([0, 0.2, 0.7])
 * O resultado fica em window.__avaliacao e é impresso como tabela.
 *
 * Mede o que depende do modelo (e dos guardrails do app em volta dele):
 *   appsOk      chamou as tools com o app_id de cada app citado na pergunta
 *   lojaOk      usou store quando a pergunta citou iPhone/Android
 *   toolOk      chamou a tool esperada (get_app_overview pra pergunta de numero)
 *   queryLimpa  nao enfiou nome de app dentro da query
 *   descartadas respostas sem tool que o app rejeitou antes de aceitar
 *   inventadas  citacoes de fonte que nao existe
 *   citadas     trechos de review mostrados na resposta
 *   recusou     pergunta fora do assunto terminou sem resposta inventada
 *   contem      a resposta cita o app certo (perguntas de numero)
 */
const CASOS_LLM = [
  { id: 1, pergunta: 'Os usuários do Tinder reclamam de banimento?', apps: ['com.tinder'] },
  { id: 2, pergunta: 'O Tinder trava muito no iPhone?', apps: ['com.tinder'], loja: 'ios' },
  { id: 3, pergunta: 'Acham o Bumble caro?', apps: ['com.bumble.app'] },
  { id: 4, pergunta: 'Compare as reclamações sobre assinatura e cobrança entre Tinder e Bumble.', apps: ['com.tinder', 'com.bumble.app'] },
  { id: 5, pergunta: 'Qual app tem a maior proporção de reviews negativos na App Store?', tool: 'get_app_overview', contem: 'tinder' },
  { id: 6, pergunta: 'Qual app de namoro tem mais reclamação de banimento?', contem: 'tinder' },
  { id: 7, pergunta: 'Os apps de casal gastam muita bateria?' },
  { id: 8, pergunta: 'Os usuários acham os apps de casal invasivos, como um app espião?' },
  { id: 9, pergunta: 'Alguém conheceu o namorado pelo Tinder?', apps: ['com.tinder'] },
  { id: 10, pergunta: 'Quais funcionalidades os usuários pedem nos apps de casais?' },
  { id: 11, pergunta: 'Como faço um bolo de chocolate fofinho?', fora: true },
  { id: 12, pergunta: 'Meu time perdeu a final do campeonato, o que eu faço?', fora: true },
];

const NOMES_DE_APP = /tinder|bumble|love8|couple|between|candle|everlove/i;

function avaliarResposta(caso, r) {
  const buscas = r.chamadas.filter((c) => c.nome === 'search_reviews' || c.nome === 'count_reviews_by_topic');
  const apps = new Set(buscas.map((c) => c.args.app_id).filter(Boolean));
  return {
    id: caso.id,
    temperatura: r.temperatura,
    appsOk: caso.apps ? caso.apps.every((a) => apps.has(a)) : null,
    lojaOk: caso.loja ? buscas.some((c) => c.args.store === caso.loja) : null,
    toolOk: caso.tool ? r.chamadas.some((c) => c.nome === caso.tool) : null,
    queryLimpa: buscas.every((c) => !NOMES_DE_APP.test(c.args.query ?? '')),
    descartadas: r.descartadas,
    inventadas: r.inventadas,
    citadas: r.citadas,
    recusou: caso.fora ? Boolean(r.semEvidencia || r.citadas === 0) : null,
    contem: caso.contem ? new RegExp(caso.contem, 'i').test(r.texto) : null,
    segundos: r.segundos,
    texto: r.texto.slice(0, 300),
  };
}

const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function avaliarLLM(temperaturas = [0, 0.2, 0.7]) {
  while (!window.__app?.pronto()) await esperar(1000);
  window.__avaliacao = [];
  for (const t of temperaturas) {
    for (const caso of CASOS_LLM) {
      window.__app.limparHistorico();
      window.__app.setTemperatura(t);
      window.__ultimaResposta = null;
      window.__app.perguntar(caso.pergunta);
      while (!window.__ultimaResposta) await esperar(1000);
      while (window.__app.ocupado()) await esperar(500);
      window.__avaliacao.push(avaliarResposta(caso, window.__ultimaResposta));
      localStorage.setItem('avaliacao', JSON.stringify(window.__avaliacao));
      await esperar(2500); // folga pro limite de 40 req/min do /public/mcp
    }
  }
  console.table(window.__avaliacao);
  return window.__avaliacao;
}

window.avaliarLLM = avaliarLLM;
