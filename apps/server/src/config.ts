import "dotenv/config";
import { z } from "zod";
import { initVault, getSecret } from "./vault.js";

const VAULT_SECRET_MAP: Record<string, string> = {
  TELEGRAM_BOT_TOKEN: "telegram_bot_token",
  TELEGRAM_WEBHOOK_SECRET: "telegram_webhook_secret",
  OPENROUTER_API_KEY: "openrouter_api_key",
  STRIPE_SECRET_KEY: "stripe_secret_key",
  WHISPER_API_TOKEN: "whisper_api_token",
  STRIPE_WEBHOOK_SECRET: "stripe_webhook_secret",
  WHATSAPP_PHONE_NUMBER_ID: "whatsapp_phone_number_id",
  WHATSAPP_ACCESS_TOKEN: "whatsapp_access_token",
  WHATSAPP_VERIFY_TOKEN: "whatsapp_verify_token",
  WHATSAPP_APP_SECRET: "whatsapp_app_secret",
  EVOLUTION_API_KEY: "evolution_api_key",
  EVOLUTION_WEBHOOK_SECRET: "evolution_webhook_secret",
};

export async function loadVaultSecrets(): Promise<void> {
  if (process.env.VAULT_ENABLED !== 'true') return;

  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !supabaseKey) {
    console.error("SUPABASE_URL and SUPABASE_SECRET_KEY required for Vault");
    return;
  }
  initVault(supabaseUrl, supabaseKey);
  
  for (const [envName, vaultName] of Object.entries(VAULT_SECRET_MAP)) {
    const val = await getSecret(vaultName);
    if (val) {
      process.env[envName] = val;
      // Secret names and values are intentionally not logged.
    }
  }
}

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "staging", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  RELEASE_ID: z.string().trim().min(1).max(200).default("local"),
  PUBLIC_URL: z.string().url(),
  SUPABASE_URL: z.string().url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),
  TELEGRAM_BOT_TOKEN: z.string().min(20).optional(),
  TELEGRAM_WEBHOOK_SECRET: z.string().min(16).optional(),
  TELEGRAM_API_BASE: z.string().url().default("https://api.telegram.org"),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_ACCESS_TOKEN: z.string().optional(),
  WHATSAPP_VERIFY_TOKEN: z.string().optional(),
  WHATSAPP_APP_SECRET: z.string().optional(),
  WHATSAPP_PROVIDER: z.enum(['auto', 'official', 'evolution']).default('auto'),
  EVOLUTION_API_URL: z.string().url().optional(),
  EVOLUTION_API_KEY: z.string().optional(),
  EVOLUTION_INSTANCE: z.string().optional(),
  EVOLUTION_WEBHOOK_SECRET: z.string().optional(),
  OPENROUTER_API_KEY: z.string().optional(),
  OPENROUTER_BASE_URL: z.string().url().default("https://openrouter.ai/api/v1"),
  AI_MODEL: z.string().default("tencent/hy3-preview"),
  AI_FALLBACK_MODEL: z.string().default("deepseek/deepseek-v4-pro"),
  // Modelo de visão para avaliação corporal por foto. Precisa aceitar image_url:
  // gpt-4o-mini por foto ≈ R$0,01 (ver anexo de custos em docs/newfeatures.md).
  AI_PHOTO_MODEL: z.string().default("openai/gpt-4o-mini"),
  // Roteamento de provider do modelo primário (ex.: "openai/flex"). Vazio
  // (default) mantém o roteamento balanceado do OpenRouter.
  AI_MODEL_PROVIDER_ONLY: z.string().default(""),
  // Quando AI_MODEL_PROVIDER_ONLY está definido, impede o OpenRouter de cair
  // para outros providers/endpoints do mesmo modelo.
  AI_MODEL_ALLOW_FALLBACKS: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  AI_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().max(120000).default(60000),
  AI_MAX_TOKENS: z.coerce.number().int().positive().max(12000).default(4000),
  WHISPER_API_ENDPOINT: z.string().url().optional(),
  WHISPER_MODEL: z.string().optional(),
  WHISPER_API_TOKEN: z.string().optional(),
  WHISPER_TIMEOUT_MS: z.coerce.number().int().positive().default(60000),
  WHISPER_MAX_DURATION_SECONDS: z.coerce.number().int().positive().default(900),
  WHISPER_MAX_BYTES: z.coerce.number().int().positive().default(10 * 1024 * 1024),
  WHISPER_ALLOWED_MIME_TYPES: z.string().default('audio/ogg,audio/mpeg,audio/wav,audio/x-wav,audio/mp4,audio/webm'),

  // Optional queue transport. It is deliberately opt-in: an absent URL keeps
  // the legacy in-process scheduler as the only active job mechanism.
  REDIS_URL: z.preprocess((value) => value === '' ? undefined : value, z.string().url().optional()),
  REDIS_QUEUE_NAME: z.string().min(1).default('fitapp'),
  BULLMQ_ENABLED: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),

  // Operational kill switches fail closed for the affected capability and do
  // not require a provider credential. They are deliberately server-only.
  AI_KILL_SWITCH: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  PUSH_ENABLED: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  OFFLINE_SYNC_ENABLED: z.enum(['true', 'false']).default('true').transform((value) => value === 'true'),
  VAULT_ENABLED: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),

  AI_DAILY_BUDGET_CENTS: z.coerce.number().int().min(0).default(500),
  // Teto de gasto de IA por aluno no mês corrente, em centavos de dólar.
  // R$2/mês ≈ US$0.36 no câmbio atual; 36 cents é um bom default de segurança.
  AI_STUDENT_MONTHLY_BUDGET_CENTS: z.coerce.number().int().min(0).default(36),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_PORTAL_RETURN_URL: z.string().url().optional(),
  STRIPE_CONNECT_APPLICATION_FEE_PERCENT: z.coerce.number().min(0).max(100).default(10),
  WEB_APP_URL: z.string().url().optional(),
});

export function validateConfig() {
  // Unit/contract tests do not call external Supabase services. Keep their
  // configuration deterministic without weakening production validation.
  const input = process.env.NODE_ENV === 'test'
    ? {
        ...process.env,
        PUBLIC_URL: process.env.PUBLIC_URL ?? 'http://127.0.0.1:3000',
        SUPABASE_URL: process.env.SUPABASE_URL ?? 'https://example.supabase.test',
        SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? 'test-only-service-role-key-0123456789',
        WHATSAPP_APP_SECRET: process.env.WHATSAPP_APP_SECRET ?? 'test-app-secret',
      }
    : {
        ...process.env,
        // Supabase's current server-only key is named `sb_secret_*`. Keep the
        // internal property stable so repositories do not need a provider rename.
        SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY,
      };
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const missing = parsed.error.issues.map(i => "  - " + i.path.join(".") + ": " + i.message).join("\n");
    console.error("\nConfig invalid: " + missing + "\n");
    process.exit(1);
  }
  return parsed.data;
}

let _config: ReturnType<typeof validateConfig> | null = null;

export const config = new Proxy({} as ReturnType<typeof validateConfig>, {
  get(_, prop) {
    if (!_config) {
      _config = validateConfig();
    }
    return _config[prop as keyof ReturnType<typeof validateConfig>];
  },
});

export const isProd = config.NODE_ENV === "production";
function hasOfficialWhatsApp(): boolean {
  return Boolean(config.WHATSAPP_PHONE_NUMBER_ID && config.WHATSAPP_ACCESS_TOKEN && config.WHATSAPP_VERIFY_TOKEN);
}
function hasEvolution(): boolean {
  return Boolean(config.EVOLUTION_API_URL && config.EVOLUTION_API_KEY && config.EVOLUTION_INSTANCE);
}
export const features = {
  telegram: Boolean(config.TELEGRAM_BOT_TOKEN && config.TELEGRAM_WEBHOOK_SECRET),
  whatsappOfficial: config.WHATSAPP_PROVIDER !== 'evolution' && hasOfficialWhatsApp(),
  evolution: config.WHATSAPP_PROVIDER !== 'official' && hasEvolution(),
  whatsapp: (config.WHATSAPP_PROVIDER !== 'evolution' && hasOfficialWhatsApp()) || (config.WHATSAPP_PROVIDER !== 'official' && hasEvolution()),
  ai: Boolean(config.OPENROUTER_API_KEY) && config.AI_DAILY_BUDGET_CENTS > 0 && !config.AI_KILL_SWITCH,
  stripe: Boolean(config.STRIPE_SECRET_KEY && config.STRIPE_WEBHOOK_SECRET),
  queue: config.BULLMQ_ENABLED && Boolean(config.REDIS_URL),
  push: config.PUSH_ENABLED,
  offlineSync: config.OFFLINE_SYNC_ENABLED,
};

/**
 * O Vault é carregado depois dos imports do entrypoint. Invalida o parse que
 * pode ter ocorrido durante a inicialização dos módulos e recalcula os gates
 * usados pelo servidor para registrar os webhooks.
 */
export function refreshFeatures(): void {
  _config = null;
  features.telegram = Boolean(config.TELEGRAM_BOT_TOKEN && config.TELEGRAM_WEBHOOK_SECRET);
  features.whatsappOfficial = config.WHATSAPP_PROVIDER !== 'evolution' && hasOfficialWhatsApp();
  features.evolution = config.WHATSAPP_PROVIDER !== 'official' && hasEvolution();
  features.whatsapp = features.whatsappOfficial || features.evolution;
  features.ai = Boolean(config.OPENROUTER_API_KEY) && config.AI_DAILY_BUDGET_CENTS > 0 && !config.AI_KILL_SWITCH;
  features.stripe = Boolean(config.STRIPE_SECRET_KEY && config.STRIPE_WEBHOOK_SECRET);
  features.queue = config.BULLMQ_ENABLED && Boolean(config.REDIS_URL);
  features.push = config.PUSH_ENABLED;
  features.offlineSync = config.OFFLINE_SYNC_ENABLED;
}
