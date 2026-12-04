import { z } from 'zod';

const bool = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');
/** URL de webhook de Discord (o vacío). Se valida el dominio para no filtrar datos a terceros. */
const webhook = z.string().trim().optional().transform((v) => (v ? v : undefined))
  .refine((v) => v === undefined || /^https:\/\/(?:discord\.com|discordapp\.com|ptb\.discord\.com|canary\.discord\.com)\/api\/webhooks\/\d+\/[\w-]+$/.test(v), "Webhook de Discord inválido");

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  API_HOST: z.string().default('127.0.0.1'),
  API_PORT: z.coerce.number().int().default(4000),
  PUBLIC_URL: z.string().url().default('http://localhost:3000'),
  TRUST_PROXY: z.string().default('loopback'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  DISPLAY_TIMEZONE: z.string().default('America/Argentina/Buenos_Aires'),

  FIVEM_DB_HOST: z.string().default('127.0.0.1'),
  FIVEM_DB_PORT: z.coerce.number().default(3306),
  FIVEM_DB_NAME: z.string().default('mdp'),
  FIVEM_DB_READ_USER: z.string(),
  FIVEM_DB_READ_PASSWORD: z.string(),
  FIVEM_DB_WRITES_ENABLED: bool.default(false),
  FIVEM_DB_WRITE_USER: z.string().optional(),
  FIVEM_DB_WRITE_PASSWORD: z.string().optional(),
  FIVEM_DB_SSL: bool.default(false),

  INTRANET_DB_HOST: z.string().default('127.0.0.1'),
  INTRANET_DB_PORT: z.coerce.number().default(3306),
  INTRANET_DB_NAME: z.string().default('mdp'),
  INTRANET_DB_USER: z.string(),
  INTRANET_DB_PASSWORD: z.string(),
  INTRANET_DB_SSL: bool.default(false),

  REDIS_URL: z.string().default('redis://127.0.0.1:6379'),
  REDIS_REQUIRED: bool.default(true),

  SESSION_COOKIE_NAME: z.string().default('intranet_session'),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(12),
  SESSION_IDLE_MINUTES: z.coerce.number().int().min(5).max(1440).default(120),
  COOKIE_SECURE: bool.default(true),
  DATA_ENCRYPTION_KEY: z.string().min(40, 'DATA_ENCRYPTION_KEY: 32 bytes en base64'),
  IP_HASH_SECRET: z.string().min(32),

  DISCORD_CLIENT_ID: z.string().optional(),
  DISCORD_CLIENT_SECRET: z.string().optional(),
  DISCORD_REDIRECT_URI: z.string().url().optional(),
  DISCORD_GUILD_ID: z.string().optional(),
  DISCORD_REQUIRE_GUILD: bool.default(false),

  // Webhooks de Discord por canal (solo servidor; nunca se envían al frontend). Vacío = canal desactivado.
  DISCORD_WEBHOOK_REPORTS: webhook,
  DISCORD_WEBHOOK_VIP: webhook,
  DISCORD_WEBHOOK_ECONOMY: webhook,
  DISCORD_WEBHOOK_VEHICLES: webhook,
  DISCORD_WEBHOOK_SANCTIONS: webhook,
  DISCORD_WEBHOOK_MAFIAS: webhook,
  DISCORD_WEBHOOK_STAFF: webhook,
  DISCORD_WEBHOOK_INVENTORY: webhook,
  /** Secreto para el HMAC de códigos VIP (el código en claro nunca se guarda). */
  CODE_HASH_SECRET: z.string().min(32, 'CODE_HASH_SECRET debe tener al menos 32 caracteres').optional(),

  BRIDGE_ID: z.string().default('main'),
  BRIDGE_SECRET: z.string().min(32, 'BRIDGE_SECRET debe tener al menos 32 caracteres'),
  BRIDGE_ALLOWED_IPS: z.string().default(''),
  BRIDGE_HEARTBEAT_TIMEOUT_SECONDS: z.coerce.number().int().default(90),

  GEOIP_DB_PATH: z.string().optional(),
  ITEM_IMAGE_BASE_URL: z.string().default(''),
  VEHICLE_IMAGE_BASE_URL: z.string().default(''),
  OPENAPI_ENABLED: bool.default(false),
});

export const DISCORD_CHANNELS = ['reports', 'vip', 'economy', 'vehicles', 'sanctions', 'mafias', 'staff', 'inventory'] as const;
export type DiscordChannel = (typeof DISCORD_CHANNELS)[number];
export function discordWebhookFor(cfg: AppConfig, channel: DiscordChannel): string | undefined {
  const key = `DISCORD_WEBHOOK_${channel.toUpperCase()}` as keyof AppConfig;
  const v = cfg[key];
  return typeof v === 'string' && v ? v : undefined;
}

export type AppConfig = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Configuración inválida (.env):\n${issues}`);
  }
  const cfg = parsed.data;
  if (cfg.NODE_ENV === 'production') {
    if (!cfg.COOKIE_SECURE) throw new Error('COOKIE_SECURE debe ser true en producción');
    if (!cfg.PUBLIC_URL.startsWith('https://')) throw new Error('PUBLIC_URL debe usar HTTPS en producción');
  }
  if (cfg.FIVEM_DB_WRITES_ENABLED && (!cfg.FIVEM_DB_WRITE_USER || cfg.FIVEM_DB_WRITE_PASSWORD === undefined)) {
    throw new Error('FIVEM_DB_WRITES_ENABLED requiere FIVEM_DB_WRITE_USER y FIVEM_DB_WRITE_PASSWORD');
  }
  return cfg;
}

export function discordEnabled(cfg: AppConfig): boolean {
  return Boolean(cfg.DISCORD_CLIENT_ID && cfg.DISCORD_CLIENT_SECRET && cfg.DISCORD_REDIRECT_URI);
}
