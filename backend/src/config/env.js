import { z } from 'zod'

const configSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CORS_ORIGIN: z.string().default('http://localhost:5173,http://localhost:4173'),
  JWT_SECRET: z.string().min(32).refine((value) => !value.toUpperCase().startsWith('REPLACE_'), 'Replace the placeholder with a random secret.'),
  JWT_EXPIRES_IN: z.enum(['15m', '30m', '1h', '2h', '8h', '1d']).default('1h'),
  BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(14).default(12),
  ADMIN_EMAIL: z.string().email(),
  ADMIN_PASSWORD: z.string().min(12).refine((value) => !value.toUpperCase().startsWith('REPLACE_'), 'Replace the placeholder with a unique password.'),
  DB_HOST: z.string().trim().min(1),
  DB_PORT: z.coerce.number().int().min(1).max(65535).default(3306),
  DB_USER: z.string().trim().min(1),
  DB_PASSWORD: z.string(),
  DB_NAME: z.string().trim().min(1),
  DB_CONNECTION_LIMIT: z.coerce.number().int().min(1).max(50).default(10),
})

export function loadConfig(source = process.env) {
  const parsed = configSchema.safeParse(source)
  if (!parsed.success) {
    const issues = parsed.error.issues.map(({ path, message }) => `${path.join('.')}: ${message}`).join('; ')
    throw new Error(`Invalid backend environment configuration: ${issues}`)
  }
  const config = parsed.data
  return {
    ...config,
    corsOrigins: config.CORS_ORIGIN.split(',').map((origin) => origin.trim()).filter(Boolean),
  }
}
