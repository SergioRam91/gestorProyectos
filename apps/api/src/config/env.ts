import { z } from 'zod';

const esquema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4000),
  DATABASE_URL: z.string().url(),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET debe tener al menos 32 caracteres'),
  MFA_ENCRYPTION_KEY: z
    .string()
    .refine((v) => Buffer.from(v, 'base64').length === 32, 'MFA_ENCRYPTION_KEY debe ser 32 bytes en base64'),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  CORS_ORIGIN: z.string().default('http://localhost:3000'),
  /** Proxies cuyo X-Forwarded-For se acepta (sintaxis de Express "trust proxy"). Solo el frontend. */
  TRUST_PROXY: z.string().default('loopback'),
});

export type Env = z.infer<typeof esquema>;

let cache: Env | null = null;

/** Valida las variables de entorno al arrancar: si falta algo crítico, la app no inicia. */
export function env(): Env {
  if (!cache) {
    const r = esquema.safeParse(process.env);
    if (!r.success) {
      const detalle = r.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
      throw new Error(`Configuración inválida:\n${detalle}`);
    }
    cache = r.data;
  }
  return cache;
}
