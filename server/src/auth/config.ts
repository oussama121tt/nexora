// AUTH.1 — configuration de Better Auth : e-mail + mot de passe, sessions en cookie, plugin admin.
// Voir docs/AUTH.md. Le secret vient de process.env.BETTER_AUTH_SECRET (jamais écrit dans le code).
import { betterAuth } from 'better-auth';
import { admin } from 'better-auth/plugins';
import pg from 'pg';

/** Origines de confiance (développement : client Vite 5173 et client de test 5175). */
export const TRUSTED_ORIGINS = ['http://localhost:5173', 'http://localhost:5175'];

/** Développement uniquement : le même client Vite joint par 127.0.0.1. Jamais en production. */
export const DEV_ONLY_ORIGINS = ['http://127.0.0.1:5173'];

/** Origines acceptées selon l'environnement (production : aucune origine supplémentaire). */
export function trustedOriginsFor(production: boolean): string[] {
  return production ? [...TRUSTED_ORIGINS] : [...TRUSTED_ORIGINS, ...DEV_ONLY_ORIGINS];
}

export interface AuthSettings {
  secret: string;
  production: boolean;
  trustedOrigins?: string[];
  /** URL publique de l'API (BETTER_AUTH_URL) : évite le déduit de la requête. */
  baseURL?: string;
  /** Tentatives par fenêtre de 60 s (défaut 10). */
  rateLimitMax?: number;
}

/**
 * Règles par chemin. Connexion et inscription : 3 tentatives par 10 s (plafond de Better Auth), ou le plafond
 * de test si AUTH_RATE_LIMIT_MAX est défini. La lecture de session (get-session) a sa propre règle, large :
 * la page la lit à chaque chargement, et une limite de 10 par minute renvoyait 429 après quelques rechargements.
 */
export function authRateLimitRules(rateLimitMax?: number): Record<string, { window: number; max: number }> {
  const connexion = rateLimitMax ?? 3;
  return {
    '/sign-in/email': { window: 10, max: connexion },
    '/sign-up/email': { window: 10, max: connexion },
    '/get-session': { window: 60, max: 600 },
  };
}

/** Pool dédié à Better Auth : 3 connexions au plus, délai de connexion 5 s, SSL requis. */
export function createAuthPool(url: string): pg.Pool {
  // sslmode retiré de l'URL : la connexion impose déjà SSL (option ssl), et pg avertit du double réglage.
  const parsed = new URL(url);
  parsed.searchParams.delete('sslmode');
  return new pg.Pool({
    connectionString: parsed.toString(),
    max: 3,
    connectionTimeoutMillis: 15000, // SAVE.2b : Neon peut sortir de veille
    ssl: { rejectUnauthorized: true },
  });
}

export type Auth = ReturnType<typeof betterAuth>;

export function buildAuth(pool: pg.Pool, settings: AuthSettings): Auth {
  if (!settings.secret) throw new Error('BETTER_AUTH_SECRET absent : authentification impossible.');
  // Cast : le type des options (génériques) n'est pas réductible à BetterAuthOptions ; l'API utilisée est celle documentée.
  return betterAuth({
    database: pool,
    secret: settings.secret,
    ...(settings.baseURL ? { baseURL: settings.baseURL } : {}),
    trustedOrigins: settings.trustedOrigins ?? trustedOriginsFor(settings.production),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      // v1 : pas de vérification d'e-mail (documenté dans docs/AUTH.md).
      requireEmailVerification: false,
    },
    rateLimit: {
      enabled: true,
      window: 60,
      max: settings.rateLimitMax ?? 10,
      customRules: authRateLimitRules(settings.rateLimitMax),
    },
    advanced: {
      useSecureCookies: settings.production,
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: 'lax',
        secure: settings.production,
      },
    },
    plugins: [admin({ defaultRole: 'student', adminRoles: ['admin'] })],
  }) as unknown as Auth;
}

/**
 * AUTH_RATE_LIMIT_MAX (tests e2e uniquement) : relève la limite de connexion hors production.
 * En production la variable est ignorée : la limite par défaut s'applique toujours.
 */
export function authRateLimitOverride(env: { NODE_ENV?: string; AUTH_RATE_LIMIT_MAX?: number }): { max?: number; ignored: boolean } {
  if (env.AUTH_RATE_LIMIT_MAX === undefined) return { ignored: false };
  if (env.NODE_ENV === 'production') return { ignored: true };
  return { max: env.AUTH_RATE_LIMIT_MAX, ignored: false };
}
