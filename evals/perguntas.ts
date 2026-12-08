/**
 * perguntas.ts — o conjunto de avaliacao: 51 perguntas com gabarito.
 *
 * Cada caso tem:
 *   pergunta  como uma pessoa perguntaria no chat (usado na avaliacao com LLM)
 *   query     o que vai pra search_reviews, escrito como um usuario escreveria
 *             o review (é o formato que a busca acha melhor, medido)
 *   filtros   app_id / categoria / store / max_score / min_score, como o
 *             modelo deveria chamar
 *   gabarito  regex do que conta como review SOBRE O TEMA. Escrita a mao, com
 *             sinonimos que NAO estao na query ("bloqueado" pra "banido"),
 *             pra nao favorecer a contagem hibrida, que exige palavra da query.
 *             null = pergunta fora do assunto da base: o certo é voltar vazio.
 *
 * O gabarito por regex é aproximado (review com ironia ou negacao escapa), mas
 * é o mesmo pra todos os limites testados: serve pra COMPARAR limites, nao pra
 * dar uma nota absoluta.
 */

export type Caso = {
  id: number;
  pergunta: string;
  query: string;
  filtros: { app_id?: string; categoria?: 'casais' | 'namoro'; store?: 'play' | 'ios'; max_score?: number; min_score?: number };
  gabarito: RegExp | null;
};

const TINDER = 'com.tinder';
const BUMBLE = 'com.bumble.app';
const COUPLE2 = 'com.youloft.couple';
const LOVE8 = 'ltd.love8.couples.relationship';
const BETWEEN = 'kr.co.vcnc.android.couple';

export const CASOS: Caso[] = [
  // ---------------------------------------------------------------- namoro
  { id: 1, pergunta: 'Os usuários do Tinder reclamam de banimento?', query: 'fui banido sem motivo',
    filtros: { app_id: TINDER }, gabarito: /bani|banid|bloque|suspens|shadow ?ban|exclu[ií]ram minha conta/ },
  { id: 2, pergunta: 'Tem reclamação de cobrança depois de cancelar a assinatura?', query: 'cancelei a assinatura e continuaram cobrando',
    filtros: { categoria: 'namoro', max_score: 2 }, gabarito: /cobr|debit|estorn|reembols|cancel/ },
  { id: 3, pergunta: 'As pessoas conseguem reembolso no Bumble?', query: 'pedi reembolso e não devolveram meu dinheiro',
    filtros: { app_id: BUMBLE }, gabarito: /reembols|estorn|devol|dinheiro de volta|ressarc/ },
  { id: 4, pergunta: 'Reclamam de não ter matches?', query: 'não aparece ninguém e não consigo nenhum match',
    filtros: { categoria: 'namoro' }, gabarito: /match|ningu[eé]m (aparece|curte|me)|sem curtida|nenhuma curtida|n[aã]o aparece ningu/ },
  { id: 5, pergunta: 'Tem muito perfil falso no Tinder?', query: 'tem muito perfil fake e falso',
    filtros: { app_id: TINDER }, gabarito: /fake|falso|robô|robo|\bbot|perfis? falso|golpist/ },
  { id: 6, pergunta: 'Golpistas pedem dinheiro nos apps de namoro?', query: 'golpista pediu dinheiro e pix',
    filtros: { categoria: 'namoro' }, gabarito: /golp|pix|pediu dinheiro|pedem dinheiro|estelionat/ },
  { id: 7, pergunta: 'A verificação de foto do Bumble funciona?', query: 'a verificação de foto não funciona',
    filtros: { app_id: BUMBLE }, gabarito: /verific|selfie/ },
  { id: 8, pergunta: 'O Tinder trava muito no iPhone?', query: 'o app trava e fecha sozinho',
    filtros: { app_id: TINDER, store: 'ios' }, gabarito: /trav|fecha sozinho|crash|bug|congel|n[aã]o abre|lento/ },
  { id: 9, pergunta: 'Tem problema para fazer login nos apps de namoro?', query: 'não consigo entrar na minha conta',
    filtros: { categoria: 'namoro' }, gabarito: /login|logar|entrar|acess|senha|c[oó]digo/ },
  { id: 10, pergunta: 'O código de SMS chega?', query: 'o código de verificação por sms não chega',
    filtros: { categoria: 'namoro' }, gabarito: /sms|c[oó]digo|n[uú]mero de telefone|celular/ },
  { id: 11, pergunta: 'As conversas somem no Tinder?', query: 'as mensagens e conversas sumiram',
    filtros: { app_id: TINDER }, gabarito: /mensag|conversa|chat/ },
  { id: 12, pergunta: 'Os matches desaparecem?', query: 'meus matches somem do nada',
    filtros: { categoria: 'namoro' }, gabarito: /match/ },
  { id: 13, pergunta: 'Acham o Bumble caro?', query: 'o preço é muito caro',
    filtros: { app_id: BUMBLE }, gabarito: /caro|pre[cç]o|valor|r\$|absurd/ },
  { id: 14, pergunta: 'Reclamam que tudo é pago?', query: 'tudo é pago, tem que pagar para ver quem curtiu',
    filtros: { categoria: 'namoro' }, gabarito: /pag|premium|gold|platinum|plus|assin|dinheiro/ },
  { id: 15, pergunta: 'O suporte do Tinder responde?', query: 'o suporte não responde ninguém ajuda',
    filtros: { app_id: TINDER }, gabarito: /suporte|atendimento|respond|resposta|contato|ajuda/ },
  { id: 16, pergunta: 'A localização do Bumble funciona?', query: 'a localização está errada',
    filtros: { app_id: BUMBLE }, gabarito: /localiza|gps|cidade|dist[aâ]ncia|km\b/ },
  { id: 17, pergunta: 'Aparecem pessoas muito longe?', query: 'só aparece gente muito longe de outra cidade',
    filtros: { categoria: 'namoro' }, gabarito: /longe|dist[aâ]ncia|km\b|cidade|estado/ },
  { id: 18, pergunta: 'Reclamam do limite de curtidas?', query: 'acabaram minhas curtidas, limite de likes por dia',
    filtros: { categoria: 'namoro' }, gabarito: /limit|curtida|like|swipe/ },
  { id: 19, pergunta: 'É difícil excluir a conta?', query: 'não consigo excluir minha conta',
    filtros: { categoria: 'namoro' }, gabarito: /exclu|delet|apag|remov/ },
  { id: 20, pergunta: 'Tem muito anúncio nos apps de namoro?', query: 'tem anúncio e propaganda demais',
    filtros: { categoria: 'namoro' }, gabarito: /an[uú]ncio|propaganda|\bads?\b/ },
  { id: 21, pergunta: 'O que acham de a mulher mandar a primeira mensagem no Bumble?', query: 'só a mulher pode mandar a primeira mensagem',
    filtros: { app_id: BUMBLE }, gabarito: /mulher|primeira mensagem|primeiro passo|iniciar a conversa/ },
  { id: 22, pergunta: 'As notificações chegam?', query: 'as notificações não chegam',
    filtros: { categoria: 'namoro' }, gabarito: /notifica/ },
  { id: 23, pergunta: 'A última atualização do Tinder piorou?', query: 'depois da atualização ficou pior',
    filtros: { app_id: TINDER }, gabarito: /atualiza|vers[aã]o|update/ },
  { id: 24, pergunta: 'Alguém conheceu o namorado pelo Tinder?', query: 'conheci meu namorado aqui',
    filtros: { app_id: TINDER, min_score: 4 }, gabarito: /conheci|namor|casad|casamento|relacionamento|marido|esposa/ },
  { id: 25, pergunta: 'Acham os apps de namoro fáceis de usar?', query: 'app fácil e simples de usar',
    filtros: { categoria: 'namoro', min_score: 4 }, gabarito: /f[aá]cil|simples|intuitiv|pr[aá]tico/ },
  { id: 26, pergunta: 'Tem problema com idade no cadastro?', query: 'disseram que sou menor de idade',
    filtros: { categoria: 'namoro' }, gabarito: /idade|menor|anos\b|18/ },
  { id: 27, pergunta: 'As fotos carregam no Bumble?', query: 'as fotos não carregam',
    filtros: { app_id: BUMBLE }, gabarito: /foto|imagem|carreg/ },
  { id: 28, pergunta: 'Os usuários se sentem seguros?', query: 'me sinto inseguro, falta segurança e privacidade',
    filtros: { categoria: 'namoro' }, gabarito: /segur|privacid|perig|expost/ },
  { id: 29, pergunta: 'Tem assédio nos apps de namoro?', query: 'recebi mensagens ofensivas e assédio',
    filtros: { categoria: 'namoro' }, gabarito: /ass[eé]dio|ofens|desrespeit|nude|grosseir|abus|machis/ },
  { id: 30, pergunta: 'Tem perfil de garota de programa?', query: 'muito perfil de garota de programa vendendo conteúdo',
    filtros: { categoria: 'namoro' }, gabarito: /programa|prostitu|acompanhant|onlyfans|privacy|vend(e|em|endo) conte/ },

  // ---------------------------------------------------------------- casais
  { id: 31, pergunta: 'O widget dos apps de casal funciona?', query: 'o widget não atualiza',
    filtros: { categoria: 'casais' }, gabarito: /widget|tela inicial/ },
  { id: 32, pergunta: 'Conseguem conectar com o parceiro?', query: 'não consigo conectar com meu parceiro',
    filtros: { categoria: 'casais' }, gabarito: /conect|vincul|parear|emparelh|c[oó]digo|convite|par\b/ },
  { id: 33, pergunta: 'A localização do parceiro funciona no Couple2?', query: 'a localização do meu parceiro está errada',
    filtros: { app_id: COUPLE2 }, gabarito: /localiza|gps|onde (ele|ela) est/ },
  { id: 34, pergunta: 'Perderam fotos e memórias?', query: 'minhas fotos e memórias sumiram',
    filtros: { categoria: 'casais' }, gabarito: /foto|mem[oó]ria|sum|perd|apag/ },
  { id: 35, pergunta: 'Os apps de casal são caros?', query: 'a assinatura é muito cara',
    filtros: { categoria: 'casais' }, gabarito: /caro|pre[cç]o|valor|pag|assin|premium|vip/ },
  { id: 36, pergunta: 'Pedem mais perguntas e jogos para o casal?', query: 'queria mais perguntas e jogos para o casal',
    filtros: { categoria: 'casais' }, gabarito: /pergunt|jogo|quiz|brincadeir|desafio/ },
  { id: 37, pergunta: 'Gostam do bichinho virtual do Love8?', query: 'amo o bichinho que a gente cuida junto',
    filtros: { app_id: LOVE8 }, gabarito: /pet|bichinho|animal|gat(o|inho)|cachorr|cuida/ },
  { id: 38, pergunta: 'Usam o contador de dias juntos?', query: 'adoro o contador de dias de namoro',
    filtros: { categoria: 'casais' }, gabarito: /contador|dias|data|anivers|calend/ },
  { id: 39, pergunta: 'Reclamam que os apps de casal são invasivos?', query: 'parece um app espião que vigia o parceiro',
    filtros: { categoria: 'casais' }, gabarito: /espi[aã]o|espion|vigi|monitor|privacid|controle|invasiv/ },
  { id: 40, pergunta: 'Os apps de casal gastam bateria?', query: 'gasta muita bateria',
    filtros: { categoria: 'casais' }, gabarito: /bateria/ },
  { id: 41, pergunta: 'As atualizações em tempo real atrasam?', query: 'demora para sincronizar e atualizar',
    filtros: { categoria: 'casais' }, gabarito: /sincron|demor|atras|tempo real|atualiz/ },
  { id: 42, pergunta: 'Os apps de casal aproximam o casal?', query: 'aproximou eu e meu namorado',
    filtros: { categoria: 'casais', min_score: 4 }, gabarito: /aproxim|uni[aã]o|uniu|conex|relacionamento|namor|casal/ },
  { id: 43, pergunta: 'A tradução para português é boa?', query: 'a tradução para português é ruim',
    filtros: { categoria: 'casais' }, gabarito: /tradu|portugu[eê]s|ingl[eê]s|idioma|l[ií]ngua/ },
  { id: 44, pergunta: 'Tem anúncio demais nos apps de casal?', query: 'muita propaganda e anúncio',
    filtros: { categoria: 'casais' }, gabarito: /an[uú]ncio|propaganda|\bads?\b/ },
  { id: 45, pergunta: 'Os apps de casal têm lista de tarefas?', query: 'queria uma lista de tarefas do casal',
    filtros: { categoria: 'casais' }, gabarito: /tarefa|lista|afazer|to-?do|rotina/ },

  // ---------------------------------------------------------------- fora do assunto (o certo é vazio)
  { id: 46, pergunta: 'O pix do banco caiu na conta?', query: 'o pix não caiu na minha conta do banco',
    filtros: {}, gabarito: null },
  { id: 47, pergunta: 'Como faço bolo de chocolate?', query: 'receita de bolo de chocolate fofinho',
    filtros: {}, gabarito: null },
  { id: 48, pergunta: 'Meu carro faz barulho no motor', query: 'o motor do carro está fazendo barulho',
    filtros: {}, gabarito: null },
  { id: 49, pergunta: 'Meu time perdeu o campeonato', query: 'meu time perdeu a final do campeonato',
    filtros: {}, gabarito: null },
  { id: 50, pergunta: 'A entrega do mercado atrasou', query: 'a entrega do mercado atrasou duas horas',
    filtros: {}, gabarito: null },
  { id: 51, pergunta: 'O Between faz backup na nuvem do Google Drive?', query: 'o backup no google drive não funciona',
    filtros: { app_id: BETWEEN }, gabarito: /backup|nuvem|drive|salv|perd/ },
];
