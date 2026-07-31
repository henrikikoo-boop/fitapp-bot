import "dotenv/config";
import { z } from "zod";
import { initVault, getSecret } from "./vault.js";

const VAULT_SECRET_MAP: Record<string, string> = {
  TELEGRAM_BOT_TOKEN: "telegram_bot_token",
  TELEGRAM_WEBHOOK_SECRET: "telegram_webhook_secret",
  OPENROUTER_API_KEY: "openrouter_api_key",
  STRIPE_SECRET_KEY: "stripe_secret_key",
  STRIPE_WEBHOOK_SECRET: "stripe_webhook_secret",
};

export async function loadVaultSecrets(): Promise<void> {
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !supabaseKey) {
    console.error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY required for Vault");
    return;
  }
  initVault(supabaseUrl, supabaseKey);
  
  for (const [envName, vaultName] of Object.entries(VAULT_SECRET_MAP)) {
    const val = await getSecret(vaultName);
    if (val) {
      process.env[envName] = val;
      console.log(`✓ Loaded ${envName} from Vault`);
    }
  }
}

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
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
  OPENROUTER_API_KEY: z.string().optional(),
  OPENROUTER_BASE_URL: z.string().url().default("https://openrouter.ai/api/v1"),
  AI_MODEL: z.string().default("tencent/hy3-preview"),
  AI_DAILY_BUDGET_CENTS: z.coerce.number().int().min(0).default(500),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_PORTAL_RETURN_URL: z.string().url().optional(),
  WEB_APP_URL: z.string().url().optional(),
});

export function validateConfig() {
  const parsed = schema.safeParse(process.env);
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
export const features = {
  telegram: Boolean(config.TELEGRAM_BOT_TOKEN && config.TELEGRAM_WEBHOOK_SECRET),
  whatsapp: Boolean(config.WHATSAPP_PHONE_NUMBER_ID && config.WHATSAPP_ACCESS_TOKEN && config.WHATSAPP_VERIFY_TOKEN),
  ai: Boolean(config.OPENROUTER_API_KEY) && config.AI_DAILY_BUDGET_CENTS > 0,
  stripe: Boolean(config.STRIPE_SECRET_KEY && config.STRIPE_WEBHOOK_SECRET),
} as const;
