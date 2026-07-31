import 'dotenv/config';
import { z } from 'zod';

/**
 * Configuração validada na partida. Se faltar um segredo obrigatório o processo
 * morre aqui, com a lista do que falta — em vez de morrer três horas depois,
 * dentro de um webhook, com um `undefined` no meio do caminho.
 */
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  // 'silent' desliga o log por completo — usado nos testes.
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  /** URL pública do servidor. Usada para registrar webhooks de Telegram/Meta. */
  PUBLIC_URL: z.string().url(),

  // --- Supabase ---
  SUPABASE_URL: z.string().url(),
  /** Chave de serviço: ignora RLS. Nunca deve sair do servidor. */
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),

  // --- Telegram ---
  TELEGRAM_BOT_TOKEN: z.string().min(20).optional(),
  /**
   * Segredo que a Telegram devolve no header X-Telegram-Bot-Api-Secret-Token.
   * Sem ele qualquer um que descubra a URL consegue injetar updates falsos.
   */
  TELEGRAM_WEBHOOK_SECRET: z.string().min(16).optional(),
  /**
   * Base da Bot API. Existe para os testes apontarem para um servidor falso;
   * em produção nunca é preenchida e usa o padrão.
   */
  TELEGRAM_API_BASE: z.string().url().default('https://api.telegram.org'),

  // --- WhatsApp Cloud API (Meta) ---
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_ACCESS_TOKEN: z.string().optional(),
  WHATSAPP_VERIFY_TOKEN: z.string().optional(),
  /** App Secret da Meta, para validar a assinatura X-Hub-Signature-256. */
  WHATSAPP_APP_SECRET: z.string().optional(),

  // --- IA (OpenRouter) ---
  OPENROUTER_API_KEY: z.string().optional(),
  OPENROUTER_BASE_URL: z.string().url().default('https://openrouter.ai/api/v1'),
  AI_MODEL: z.string().default('anthropic/claude-3.5-haiku'),
  /** Teto de gasto diário com IA, em centavos de dólar. 0 = sem IA. */
  AI_DAILY_BUDGET_CENTS: z.coerce.number().int().min(0).default(500),

  // --- Stripe ---
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_PORTAL_RETURN_URL: z.string().url().optional(),

  // --- Painel web ---
  WEB_APP_URL: z.string().url().optional(),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  const missing = parsed.error.issues
    .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
    .join('\n');
  console.error(`\nConfiguração inválida (.env):\n${missing}\n`);
  process.exit(1);
}

export const config = parsed.data;

export const isProd = config.NODE_ENV === 'production';

/** Cada integração é opcional: o servidor sobe com o que estiver configurado. */
export const features = {
  telegram: Boolean(config.TELEGRAM_BOT_TOKEN && config.TELEGRAM_WEBHOOK_SECRET),
  whatsapp: Boolean(
    config.WHATSAPP_PHONE_NUMBER_ID && config.WHATSAPP_ACCESS_TOKEN && config.WHATSAPP_VERIFY_TOKEN,
  ),
  ai: Boolean(config.OPENROUTER_API_KEY) && config.AI_DAILY_BUDGET_CENTS > 0,
  stripe: Boolean(config.STRIPE_SECRET_KEY && config.STRIPE_WEBHOOK_SECRET),
} as const;
