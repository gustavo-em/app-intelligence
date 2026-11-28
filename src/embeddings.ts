/**
 * embeddings.ts — a camada de embedding, UNICA no projeto.
 *
 * Este arquivo NAO tem entrypoint. É importado por embed.ts, rag.ts, mcp.ts e
 * agent.ts.
 *
 * ===========================================================================
 * QUEM CHAMA O QUE
 * ===========================================================================
 *   embed.ts (indexacao)  -> embedTexts(lote de chunks)
 *   rag.ts   (consulta)   -> embedQuery(pergunta)
 *   mcp.ts   (tool)       -> embedQuery(query da tool)
 *   http.ts  (boot)       -> warmUp()   <== carrega o modelo ANTES do trafego
 *
 *   internamente: getExtractor() guarda o modelo num singleton
 * ===========================================================================
 *
 * ---------------------------------------------------------------------------
 * POR QUE SAIMOS DO OLLAMA
 * ---------------------------------------------------------------------------
 * Antes o embedding era `POST http://localhost:11434/api/embed` no Ollama.
 * Funciona na sua maquina e nao funciona em nenhum host gratuito: Ollama é um
 * servidor separado que quer GB de RAM e um processo proprio.
 *
 * transformers.js roda o modelo DENTRO do processo Node, via onnxruntime.
 * Nao ha rede, nao ha segundo servidor, nao ha API key. O mesmo codigo roda
 * na sua maquina e no container do Render.
 *
 * O PRECO DA TROCA (medido, nao presumido):
 *   paraphrase-multilingual-mpnet (Ollama, 768 dim) -> pt/en cosine 0.7417
 *   paraphrase-multilingual-MiniLM (este, 384 dim)  -> pt/en cosine 0.6384
 * Perdemos qualidade de alinhamento entre idiomas. Ganhamos caber em 512MB de
 * RAM com modelo de ~60MB em vez de ~1.1GB. Essa é a decisao de engenharia:
 * o modelo melhor nao serve se nao roda no host que voce tem.
 *
 * CONSEQUENCIA QUE NAO DA PRA IGNORAR: vetor de modelo diferente NAO é
 * comparavel com vetor antigo. Trocar o modelo obriga a reindexar tudo. O
 * db.ts recusa a mistura na cara dura (ver embed_info em initSchema).
 *
 * ---------------------------------------------------------------------------
 * AS TRES DECISOES DENTRO DESTE ARQUIVO
 * ---------------------------------------------------------------------------
 * 1. pooling: 'mean'
 *    O modelo devolve UM vetor por TOKEN. Pra ter um vetor por FRASE alguem
 *    tem que agregar. Mean pooling = media dos vetores de token. É exatamente
 *    o que a biblioteca sentence-transformers faz com este modelo; usar outra
 *    agregacao (ex.: pegar o token CLS) produz vetor de outro espaco e derruba
 *    a qualidade sem dar erro.
 *
 * 2. normalize: true
 *    Divide o vetor pela propria norma, deixando norma = 1. O db.ts converte
 *    distancia L2 em cosine com `cos = 1 - L2²/2`, identidade que SO vale pra
 *    norma 1. Sem isso o numero de similaridade e o threshold passam a mentir.
 *
 * 3. dtype: 'q8'
 *    Quantizacao: os pesos originais sao float32 e essa versao usa inteiros de
 *    8 bits. ~4x menos disco e RAM, inferencia mais rapida, com perda pequena
 *    de precisao. É o que torna viavel rodar modelo dentro de um container
 *    gratuito. Trocavel por 'fp32' via env se um dia houver RAM sobrando.
 */

import { pipeline, type FeatureExtractionPipeline } from '@huggingface/transformers';
import { EMBED_MODEL, EMBED_DTYPE, EMBED_THREADS } from './config.ts';

/**
 * SINGLETON. Carregar o modelo custou 13s medidos na primeira vez (download +
 * inicializacao do onnxruntime) e ~1s depois, com o arquivo em cache no disco.
 * Carregar por chamada seria absurdo: guardamos a PROMISE, nao o resultado,
 * pra que duas chamadas simultaneas no boot nao disparem dois carregamentos.
 */
let extractorPromise: Promise<FeatureExtractionPipeline> | null = null;

function getExtractor(): Promise<FeatureExtractionPipeline> {
  if (!extractorPromise) {
    extractorPromise = pipeline('feature-extraction', EMBED_MODEL, {
      dtype: EMBED_DTYPE as 'q8',
      // UMA thread de inferencia. O onnxruntime por padrao abre uma thread por
      // core e reserva arena de memoria por thread: medimos 392MB de RSS assim,
      // perto demais dos 512MB do free tier. Com 1 thread a inferencia fica um
      // pouco mais lenta e a memoria cai. Trade-off de host pequeno.
      session_options: { intraOpNumThreads: EMBED_THREADS, interOpNumThreads: EMBED_THREADS },
    } as any);
  }
  return extractorPromise;
}

/**
 * Carrega o modelo de proposito, antes de aceitar trafego.
 *
 * POR QUE EXISTE: num servidor HTTP, se o modelo so carregar na primeira
 * request, essa request leva 13 segundos e provavelmente estoura o timeout do
 * cliente. Aquecer no boot troca uma latencia ruim e visivel por uma partida
 * mais lenta e invisivel.
 */
export async function warmUp(): Promise<number> {
  const t0 = Date.now();
  await getExtractor();
  return Date.now() - t0;
}

/**
 * Vetoriza um LOTE de textos. Uma passada no modelo para N textos é bem mais
 * rapida que N passadas (o custo fixo de preparar a inferencia é pago uma vez).
 * Medido: 3 frases em 15ms depois do modelo carregado.
 */
export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const extractor = await getExtractor();
  const output = await extractor(texts, { pooling: 'mean', normalize: true });
  return output.tolist() as number[][];
}

/** Atalho para o caminho de consulta: um texto, um vetor. */
export async function embedQuery(text: string): Promise<number[]> {
  const [vector] = await embedTexts([text]);
  return vector;
}

/** Norma euclidiana. Usada pra CONFERIR a premissa do cosine, nao pra corrigi-la. */
export function vectorNorm(vector: number[]): number {
  return Math.sqrt(vector.reduce((sum, x) => sum + x * x, 0));
}
