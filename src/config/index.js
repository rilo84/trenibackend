import 'dotenv/config';
import { z } from 'zod';

/**
 * Central, validated configuration.
 *
 * Every environment variable the app depends on is declared here once, coerced
 * to the right type, and validated at boot. If something required is missing the
 * process exits immediately with a readable error instead of failing later at
 * the network boundary.
 */
const booleanFromString = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true');

const schema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),

  FITNESSSYNCER_CLIENT_ID: z.string().min(1).optional(),
  FITNESSSYNCER_CLIENT_SECRET: z.string().min(1).optional(),
  FITNESSSYNCER_REDIRECT_URI: z.string().url().optional(),
  // API base + OAuth endpoints per the FitnessSyncer developer docs. Note the
  // authorize endpoint lives on www.* while the token endpoint lives on api.*
  FITNESSSYNCER_API_BASE_URL: z
    .string()
    .url()
    .default('https://api.fitnesssyncer.com/api'),
  FITNESSSYNCER_AUTHORIZE_URL: z
    .string()
    .url()
    .default('https://www.fitnesssyncer.com/api/oauth/authorize'),
  FITNESSSYNCER_TOKEN_URL: z
    .string()
    .url()
    .default('https://api.fitnesssyncer.com/api/oauth/access_token'),
  FITNESSSYNCER_SCOPES: z
    .string()
    .default('source_read source_data_activity_read'),

  // Where connected-account OAuth tokens are persisted, and an optional
  // 32-byte hex key to encrypt them at rest (AES-256-GCM). Generate one with:
  //   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  TOKEN_STORE_PATH: z.string().default('data/tokens.json'),
  TOKEN_ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'must be 64 hex characters (32 bytes)')
    .optional(),

  HTTP_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),
  HTTP_MAX_RETRIES: z.coerce.number().int().min(0).default(3),
  HTTP_RETRY_BASE_DELAY_MS: z.coerce.number().int().positive().default(300),

  SYNC_ENABLED: booleanFromString.default('false'),
  SYNC_INTERVAL_MS: z.coerce.number().int().positive().default(900000),
  // Incremental sync re-fetches this far back from the newest activity we hold,
  // instead of starting exactly at its timestamp. Absorbs clock skew and
  // late-arriving/out-of-order data from FitnessSyncer; re-fetched items are
  // deduped on write. Default 48h.
  SYNC_OVERLAP_MS: z.coerce.number().int().min(0).default(172800000),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues
    .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('\n');
  // eslint-disable-next-line no-console
  console.error(`Invalid environment configuration:\n${issues}`);
  process.exit(1);
}

const env = parsed.data;

export const config = {
  env: env.NODE_ENV,
  isProduction: env.NODE_ENV === 'production',
  isTest: env.NODE_ENV === 'test',
  port: env.PORT,
  logLevel: env.LOG_LEVEL,
  corsOrigins: env.CORS_ORIGINS,

  fitnessSyncer: {
    clientId: env.FITNESSSYNCER_CLIENT_ID,
    clientSecret: env.FITNESSSYNCER_CLIENT_SECRET,
    redirectUri: env.FITNESSSYNCER_REDIRECT_URI,
    apiBaseUrl: env.FITNESSSYNCER_API_BASE_URL,
    authorizeUrl: env.FITNESSSYNCER_AUTHORIZE_URL,
    tokenUrl: env.FITNESSSYNCER_TOKEN_URL,
    scopes: env.FITNESSSYNCER_SCOPES,
    get isConfigured() {
      return Boolean(
        env.FITNESSSYNCER_CLIENT_ID &&
          env.FITNESSSYNCER_CLIENT_SECRET &&
          env.FITNESSSYNCER_REDIRECT_URI,
      );
    },
  },

  tokens: {
    storePath: env.TOKEN_STORE_PATH,
    encryptionKey: env.TOKEN_ENCRYPTION_KEY,
  },

  http: {
    timeoutMs: env.HTTP_TIMEOUT_MS,
    maxRetries: env.HTTP_MAX_RETRIES,
    retryBaseDelayMs: env.HTTP_RETRY_BASE_DELAY_MS,
  },

  sync: {
    enabled: env.SYNC_ENABLED,
    intervalMs: env.SYNC_INTERVAL_MS,
    overlapMs: env.SYNC_OVERLAP_MS,
  },
};
