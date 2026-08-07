import { config } from '../config.js';
import { db, unwrap } from '../lib/db.js';
import { UserFacingError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { fetchIpv4WithRetry } from '../lib/http.js';
import { metrics } from '../observability/metrics.js';

/**
 * Cliente OpenRouter.
 *
 * OpenRouter fala o dialeto da API de chat da OpenAI, então trocar de modelo
 * é mudar uma string em `AI_MODEL` — não mexe em código. Toda chamada é
 * registrada em `ai_generations` com prompt, resposta, custo e latência.
 */

export interface ChatContentPart {
  type: 'text' | 'image_url';
  text?: string;
  image_url?: { url: string; detail?: 'low' | 'high' | 'auto' };
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | readonly ChatContentPart[];
}

export interface ChatImage {
  /** URL pública, data URL base64 ou caminho assinado do Storage. */
  url: string;
  detail?: 'low' | 'high' | 'auto';
}

/**
 * Monta o `content` de uma mensagem de usuário com texto + imagens.
 *
 * OpenRouter fala o dialeto da OpenAI, então basta mandar as partes em array.
 * `detail: 'low'` reduz tokens por imagem (recomendado para avaliação corporal,
 * onde o enquadramento importa mais que a resolução).
 */
export function contentWithImages(text: string, images: readonly ChatImage[]): readonly ChatContentPart[] {
  const parts: ChatContentPart[] = [
    { type: 'text', text },
    ...images.map((image) => ({ type: 'image_url' as const, image_url: { url: image.url, detail: image.detail ?? 'low' } })),
  ];
  return parts;
}

export interface CompletionResult {
  text: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  costUsdMicros: number;
  latencyMs: number;
  raw: unknown;
}

/**
 * Preço por milhão de tokens (USD) usado só para cotar antes da chamada.
 * Sincronizar com `docs/newfeatures.md` (anexo de custos). Modelos fora da
 * tabela cotam como `gpt-4o-mini` — pecar para o cuidado, não para o gasto.
 */
export const ESTIMATE_MODEL_PRICES: Readonly<Record<string, { inputPerMtok: number; outputPerMtok: number }>> = {
  // Tier econômico padrão de texto (cache.md).
  'deepseek/deepseek-v4-flash': { inputPerMtok: 0.084, outputPerMtok: 0.168 },
  // Tier de qualidade econômica: visão e structured output crítico (cache.md).
  'openai/gpt-5.6-luna': { inputPerMtok: 0.2, outputPerMtok: 1.2 },
  'openai/gpt-4o-mini': { inputPerMtok: 0.15, outputPerMtok: 0.6 },
  'openai/gpt-4o': { inputPerMtok: 2.5, outputPerMtok: 10 },
  'google/gemini-2.0-flash': { inputPerMtok: 0.1, outputPerMtok: 0.4 },
  'google/gemini-2.5-flash': { inputPerMtok: 0.3, outputPerMtok: 2.5 },
  'anthropic/claude-sonnet-4.6': { inputPerMtok: 3, outputPerMtok: 15 },
  'anthropic/claude-haiku-3.5': { inputPerMtok: 0.8, outputPerMtok: 4 },
  'openai/o4-mini': { inputPerMtok: 1.1, outputPerMtok: 4.4 },
};

const FALLBACK_ESTIMATE = ESTIMATE_MODEL_PRICES['openai/gpt-4o-mini']!;

/** Estima o custo em micros de dólar de uma geração antes de chamar o modelo. */
export function estimateCostUsdMicros(input: {
  model?: string;
  promptTokens: number;
  completionTokens: number;
}): number {
  if (input.promptTokens < 0 || input.completionTokens < 0) {
    throw new RangeError('token counts must be nonnegative');
  }
  const price = ESTIMATE_MODEL_PRICES[input.model ?? config.AI_MODEL] ?? FALLBACK_ESTIMATE;
  const costUsd =
    (input.promptTokens / 1_000_000) * price.inputPerMtok +
    (input.completionTokens / 1_000_000) * price.outputPerMtok;
  return Math.round(costUsd * 1_000_000);
}

/** Whisper Large V3 Turbo (Groq) cobra por hora de áudio, não por token. */
const WHISPER_COST_PER_HOUR_USD = 0.111;

/** Estima o custo em micros de dólar de uma transcrição a partir da duração. */
export function estimateWhisperCostUsdMicros(durationSeconds: number): number {
  if (durationSeconds < 0) throw new RangeError('duration must be nonnegative');
  const costUsd = (durationSeconds / 3600) * WHISPER_COST_PER_HOUR_USD;
  return Math.round(costUsd * 1_000_000);
}

/**
 * Estende UserFacingError (não Error puro) — sua mensagem já é escrita pra
 * aparecer no chat ("limite diário atingido", "IA sobrecarregada" etc.).
 * Sem isso, toUserMessage() não reconhece a classe e troca a mensagem
 * específica pela genérica "Tive um problema aqui do meu lado", mesmo em
 * catch blocks que já tratam AiUnavailableError explicitamente.
 */
export class AiUnavailableError extends UserFacingError {
  constructor(message: string, readonly retryable = false) {
    super(message);
    this.name = 'AiUnavailableError';
  }
}

async function requestCompletion(
  messages: ChatMessage[],
  opts: { model?: string; temperature?: number; jsonMode?: boolean; maxTokens?: number; operationId?: string } = {},
): Promise<CompletionResult> {
  if (!config.OPENROUTER_API_KEY) {
    throw new AiUnavailableError('IA não configurada (OPENROUTER_API_KEY ausente).');
  }
  if (config.AI_KILL_SWITCH) {
    metrics.increment('ai_requests_blocked_total', { reason: 'kill_switch' });
    throw new AiUnavailableError('IA temporariamente desativada.');
  }

  const model = opts.model ?? config.AI_MODEL;
  const startedAt = Date.now();
  metrics.increment('ai_requests_total', { model });

  // Cada modelo pode ter sua própria cadeia de provider preferida: o texto
  // (DeepSeek V4 Flash) tenta primeiro `deepseek` (prompt caching mais barato)
  // e cai para `deepinfra` se o provider oficial não estiver disponível — a
  // Data Policy da conta OpenRouter passou a bloquear `deepseek` (endpoint
  // sediado na China, sem garantia de retenção/treinamento) e sem um segundo
  // provider na lista a chamada falhava com 404 para 100% dos alunos. A visão
  // (GPT-5.6 Luna) fica só no `openai/flex`. O fallback textual
  // (AI_FALLBACK_MODEL) não tem pin — deve poder rotear livremente.
  const providerOrderRaw =
    model === config.AI_MODEL ? config.AI_MODEL_PROVIDER_ONLY
      : model === config.AI_PHOTO_MODEL ? config.AI_PHOTO_MODEL_PROVIDER_ONLY
        : '';
  // `order` (não `only`) preserva a preferência declarada: tenta o primeiro
  // provider da lista, só passa para o próximo se o anterior não responder —
  // exatamente o comportamento de fallback pedido, não um pool sem ordem.
  const providerOrder = providerOrderRaw
    ? providerOrderRaw.split(',').map((s) => s.trim()).filter(Boolean)
    : [];

  // fetchIpv4WithRetry já cuida de timeout por tentativa e retry com backoff
  // para falha transitória (408/425/429/5xx) — mesma política já usada pelo
  // adapter do Telegram, agora também aqui e no WhatsApp (Sprint 8 do plano
  // de execução). Uma segunda tentativa de IA não duplica custo: quem chama
  // `chatCompletion` está sempre atrás de `withProviderReservation`, que
  // idempotiza pelo operationId.
  let response: Response;
  try {
    response = await fetchIpv4WithRetry(
      `${config.OPENROUTER_BASE_URL}/chat/completions`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.OPENROUTER_API_KEY}`,
          'Content-Type': 'application/json',
          // OpenRouter usa estes dois para atribuição de tráfego.
          'HTTP-Referer': config.PUBLIC_URL,
          'X-Title': 'Cadia',
          ...(opts.operationId ? { 'X-Request-ID': opts.operationId } : {}),
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: opts.temperature ?? 0.4,
          max_tokens: opts.maxTokens ?? config.AI_MAX_TOKENS,
          ...(opts.jsonMode ? { response_format: { type: 'json_object' } } : {}),
          ...(providerOrder.length > 0
            ? { provider: { order: providerOrder, allow_fallbacks: config.AI_MODEL_ALLOW_FALLBACKS } }
            : {}),
        }),
      },
      // Só 1 retry (não os 2 de default): é chamada interativa com o aluno
      // esperando resposta no chat — cada tentativa já pode levar até
      // AI_REQUEST_TIMEOUT_MS inteiro.
      { timeoutMs: config.AI_REQUEST_TIMEOUT_MS, retries: 1 },
    );
  } catch (err) {
    if ((err as Error).name === 'AbortError') {
      metrics.increment('ai_provider_failures_total', { reason: 'timeout' });
      throw new AiUnavailableError('A IA demorou demais para responder.', true);
    }
    metrics.increment('ai_provider_failures_total', { reason: 'network' });
    throw new AiUnavailableError('A IA está indisponível no momento.', true);
  }

  if (!response.ok) {
    metrics.increment('ai_provider_failures_total', { reason: String(response.status) });
    logger.error({ status: response.status }, 'openrouter falhou');
    throw new AiUnavailableError(
      response.status === 429
        ? 'A IA está sobrecarregada no momento. Tente de novo em alguns minutos.'
        : 'A IA está indisponível no momento.',
      response.status === 429 || response.status >= 500,
    );
  }

  const json = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
    model?: string;
  };

  const text = json.choices?.[0]?.message?.content ?? '';
  if (!text.trim()) throw new AiUnavailableError('A IA devolveu uma resposta vazia.');

  return {
    text,
    model: json.model ?? model,
    promptTokens: json.usage?.prompt_tokens ?? 0,
    completionTokens: json.usage?.completion_tokens ?? 0,
    // OpenRouter devolve custo em dólares; guardamos em micros para não perder
    // centavo de fração em soma de muitas chamadas baratas.
    costUsdMicros: Math.round((json.usage?.cost ?? 0) * 1_000_000),
    latencyMs: Date.now() - startedAt,
    raw: json,
  };
}

/** Modelo explícito usado direto; para o padrão valem primário (DeepSeek V4
 * Flash) e fallback (hy3-preview) quando o primário falha. Uma chamada com
 * modelo de visão explícito (foto de refeição, avaliação corporal) não desce
 * para o fallback textual — quebraria o conteúdo da imagem. */
export async function chatCompletion(
  messages: ChatMessage[],
  opts: { model?: string; temperature?: number; jsonMode?: boolean; maxTokens?: number; operationId?: string } = {},
): Promise<CompletionResult> {
  if (!config.OPENROUTER_API_KEY) {
    throw new AiUnavailableError('IA não configurada (OPENROUTER_API_KEY ausente).');
  }
  if (opts.model && opts.model !== config.AI_MODEL) {
    return requestCompletion(messages, opts);
  }
  try {
    return await requestCompletion(messages, { ...opts, model: config.AI_MODEL });
  } catch (primaryError) {
    if (!(primaryError instanceof AiUnavailableError) || !primaryError.retryable) throw primaryError;
    logger.warn({ err: primaryError, primaryModel: config.AI_MODEL, fallbackModel: config.AI_FALLBACK_MODEL }, 'modelo primário indisponível; tentando fallback');
    return requestCompletion(messages, { ...opts, model: config.AI_FALLBACK_MODEL });
  }
}

/**
 * Extrai JSON de uma resposta de modelo.
 *
 * Mesmo com json_object ligado alguns modelos embrulham em cerca de código ou
 * escrevem uma frase antes. Em vez de confiar, recorta do primeiro `{` até o
 * último `}` quando o parse direto falha.
 */
export function parseJsonResponse<T>(text: string): T {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as T;
    }
    throw new AiUnavailableError('A IA devolveu um formato que não consegui ler.');
  }
}

export interface LogGenerationInput {
  studentId?: string | null;
  purpose: string;
  systemPrompt: string;
  userPrompt: string;
  result?: CompletionResult;
  guardrailFlags?: string[];
  reviewStatus?: 'pending' | 'approved' | 'rejected' | 'auto_released';
  operationId?: string | null;
  promptVersion?: string;
  guardrailVersion?: string;
  decision?: string;
  fallbackUsed?: boolean;
  imageCount?: number;
  audioSeconds?: number;
}

export async function logGeneration(input: LogGenerationInput): Promise<string> {
  const row = unwrap<{ id: string }>(
    await db
      .from('ai_generations')
      .insert({
        student_id: input.studentId ?? null,
        purpose: input.purpose,
        model: input.result?.model ?? config.AI_MODEL,
        provider: 'openrouter',
        system_prompt: input.systemPrompt,
        user_prompt: input.userPrompt,
        raw_response: (input.result?.raw as object) ?? null,
        guardrail_flags: input.guardrailFlags ?? [],
        review_status: input.reviewStatus ?? 'pending',
        prompt_tokens: input.result?.promptTokens ?? null,
        completion_tokens: input.result?.completionTokens ?? null,
        cost_usd_micros: input.result?.costUsdMicros ?? null,
        latency_ms: input.result?.latencyMs ?? null,
        operation_id: input.operationId ?? null,
        prompt_version: input.promptVersion ?? 's10-11.1',
        guardrail_version: input.guardrailVersion ?? 's10-11.1',
        decision: input.decision ?? 'allow',
        fallback_used: input.fallbackUsed ?? false,
        image_count: input.imageCount ?? 0,
        audio_seconds: input.audioSeconds ?? 0,
      })
      .select('id')
      .single(),
  );
  return row.id;
}

/**
 * Teto de gasto diário. Uma chave de API exposta ou um laço de retry mal feito
 * consegue queimar centenas de dólares numa madrugada; isto para antes.
 */
export async function isWithinDailyBudget(): Promise<boolean> {
  if (config.AI_DAILY_BUDGET_CENTS <= 0 || config.AI_KILL_SWITCH) {
    metrics.increment('ai_quota_blocked_total', { reason: config.AI_KILL_SWITCH ? 'kill_switch' : 'budget_disabled' });
    return false;
  }

  const since = new Date(Date.now() - 86_400_000).toISOString();
  const { data, error } = await db
    .from('ai_generations')
    .select('cost_usd_micros')
    .gte('created_at', since);

  if (error) {
    logger.warn({ code: (error as { code?: string }).code }, "não consegui apurar o gasto de IA; bloqueando nova chamada");
    return false;
  }

const spentMicros = (data ?? []).reduce(
    (sum, r) => sum + ((r as { cost_usd_micros: number | null }).cost_usd_micros ?? 0),
    0,
  );
  const allowed = spentMicros / 10_000 < config.AI_DAILY_BUDGET_CENTS;
  metrics.increment(allowed ? 'ai_quota_allowed_total' : 'ai_quota_blocked_total', { reason: allowed ? 'within_budget' : 'budget_exhausted' });
  return allowed;
}

/**
 * Teto de gasto de IA por aluno no mês corrente (SP timezone), o mesmo período
 * dos buckets de cota do billing. É o guardrail financeiro que impede um plano
 * Full (R$29,90, ~R$9 de ferramentas) de queimar a folga com avaliações por
 * foto no modelo premium. Bloqueia apenas quando o custo real repassado pelo
 * OpenRouter somado à estimativa pendente estourar o teto.
 */
export async function isWithinStudentMonthlyBudget(
  studentId: string,
  extraEstimateMicros = 0,
): Promise<boolean> {
  if (config.AI_STUDENT_MONTHLY_BUDGET_CENTS <= 0) return true;
  if (!studentId) return false;

  const startedAt = new Date();
  const startedAtDate = new Date(startedAt.toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }));
  const monthStart = new Date(
    Date.UTC(startedAtDate.getFullYear(), startedAtDate.getMonth(), 1),
  );

  const { data, error } = await db
    .from('ai_generations')
    .select('cost_usd_micros')
    .eq('student_id', studentId)
    .gte('created_at', monthStart.toISOString());

  if (error) {
    metrics.increment('ai_quota_blocked_total', { reason: 'student_budget_query_error' });
    return false;
  }

  const spentMicros = (data ?? []).reduce(
    (sum, r) => sum + ((r as { cost_usd_micros: number | null }).cost_usd_micros ?? 0),
    0,
  );
  const allowed = spentMicros + extraEstimateMicros < config.AI_STUDENT_MONTHLY_BUDGET_CENTS * 10_000;
  metrics.increment(allowed ? 'ai_quota_allowed_total' : 'ai_quota_blocked_total', {
    reason: allowed ? 'student_budget_within' : 'student_budget_exhausted',
  });
  return allowed;
}
