/**
 * termos.ts — os radicais de palavra de um tema, pra exigir na CONTAGEM.
 *
 * POR QUE: o modelo de embedding (MiniLM) aproxima qualquer reclamacao de
 * qualquer reclamacao. Medido com "o app trava e fecha sozinho": 653 reviews
 * passavam de similaridade 0.50, e na faixa 0.60-0.65 apareciam "ninguem quer
 * interagir comigo" e "limitacoes nas curtidas". Contar so por similaridade
 * inflava o tema com reclamacao generica.
 *
 * CONTAGEM HIBRIDA: o review conta se for parecido (similaridade) E tiver
 * pelo menos um radical das palavras de conteudo do tema ("trava" pega
 * "travando", "travamentos"). Perde sinonimo puro ("bloqueado" pra "banido"),
 * e é de proposito: na contagem, falso positivo custa mais que falso negativo.
 * A busca (search_reviews) continua so semantica, porque la sinonimo importa.
 */

const STOP = new Set((
  'aplicativo aplicativos consigo consegui conseguir minha minhas meus para quando sempre muito ' +
  'ainda porque mais isso esse essa como tudo nada fazer fica ficar usuario usuarios pessoa pessoas ' +
  'coisa coisas outro outra depois antes agora estou esta estava sendo pelo pela voce voces nunca ' +
  'tenho temos todo toda todos todas queria quero gente nosso nossa deles delas aqui onde qual quais ' +
  // "conta" é ambigua aqui: conta do app (banida, excluir) e conta do banco.
  // Medido: "o pix nao caiu na minha conta do banco" contava 51 reviews de banimento.
  'conta contas'
).split(' '));

export const semAcento = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Radicais de 5 letras das palavras de conteudo (4+ letras, fora a lista de vazias).
 * Medido com evals/ (contagem a 0.45): 4 letras = precisao 65%, recall 20%,
 * 11 contados fora do assunto; 5 = 71%, 18%, 6; 6 = 75%, 17%, 6. Ficou 5.
 */
export function radicais(tema: string): string[] {
  return [...new Set(
    semAcento(tema).split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !STOP.has(w)).map((w) => w.slice(0, 5)),
  )];
}

/** Regex que casa algum radical no comeco de uma palavra; null se o tema nao tem palavra de conteudo. */
export function regexDoTema(tema: string): RegExp | null {
  const r = radicais(tema);
  return r.length ? new RegExp(`\\b(${r.join('|')})`) : null;
}
