import 'dotenv/config';
import { z } from 'zod';

export const envSchema = z.object({
  LLM_PROVIDER: z.enum(['openai-compatible', 'anthropic', 'mock', 'groq']).default('mock'),
  OPENAI_BASE_URL: z.string().url().default('https://api.openai.com/v1'),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().default('gpt-4o-mini'),
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().default('claude-3-haiku-20240307'),
  TTS_PROVIDER: z.enum(['elevenlabs', 'openai', 'mock']).default('mock'),
  ELEVENLABS_API_KEY: z.string().optional(),
  // §2C.24 — pas d'ID par défaut non vérifié : à renseigner (voix française de votre bibliothèque, docs/TTS.md).
  ELEVENLABS_VOICE_ID: z.string().default(''),
  ELEVENLABS_MODEL: z.string().default('eleven_multilingual_v2'),
  // §2C.26 — réglages de voix ElevenLabs (noms optionnels ; défauts du code). Vitesse : paramètre
  // voice_settings.speed (défaut de l'API 1,0 ; borne exacte non documentée, à vérifier par mesure).
  ELEVENLABS_SPEED: z.coerce.number().positive().default(0.9),
  ELEVENLABS_STABILITY: z.coerce.number().min(0).max(1).default(0.6),
  ELEVENLABS_SIMILARITY: z.coerce.number().min(0).max(1).default(0.75),
  ELEVENLABS_STYLE: z.coerce.number().min(0).max(1).default(0),
  // §2C.24 — voix féminine par défaut (nova ; shimmer est l'autre choix féminin proposé).
  OPENAI_TTS_VOICE: z.string().default('nova'),
  // Instruction de langue/style, envoyée seulement si renseignée (modèles gpt-4o-mini-tts).
  OPENAI_TTS_INSTRUCTIONS: z.string().optional(),
  OPENAI_TTS_MODEL: z.string().default('tts-1'),
  // §2C.24 — point d'accroche Piper (non implémenté : pas de téléchargement, booléens seulement au statut).
  PIPER_PATH: z.string().optional(),
  PIPER_VOICE: z.string().optional(),
  // VOIX.1 — dictée : web-speech (pas de transcription serveur), openai-compatible (ex. Groq, même clé que le LLM),
  // mock (tests). « whisper » reste accepté comme alias de openai-compatible.
  // FIX.2 — sans valeur explicite (vide = absente), resolveSttProvider choisit selon LLM_PROVIDER et la clé.
  STT_PROVIDER: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['web-speech', 'openai-compatible', 'whisper', 'mock']).optional()),
  STT_MODEL: z.string().default('whisper-large-v3-turbo'),
  PORT: z.coerce.number().default(3000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  LLM_FIRST_TOKEN_TIMEOUT_MS: z.coerce.number().default(20000),
  LLM_IDLE_TIMEOUT_MS: z.coerce.number().default(12000),
  // NEXORA-KT — service simpleKT (ml/nexora-kt-simplekt, lancé par `npm run kt`).
  KT_URL: z.string().url().default('http://127.0.0.1:8765'),
  // Délai maximal par appel au service KT (ms). Au-delà : 503 avec reason "timeout".
  KT_TIMEOUT_MS: z.coerce.number().int().min(100).max(30000).default(2000),
  // KT.4b — catalogue du moteur actif : gi-v1 (Génie Informatique, défaut) ou assist09 (ancien modèle model/,
  // à définir avec KT_MODEL_DIR=model côté service). Seules les interactions de ce catalogue sont envoyées au moteur.
  KT_CATALOG: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['gi-v1', 'assist09']).default('gi-v1')),
  // DB.1 — Neon (Postgres). DATABASE_URL : application (avec pooling) ; DATABASE_URL_DIRECT : migrations
  // (sans pooling). Valeurs vides traitées comme absentes. Aucune valeur n'est journalisée (docs/DB.md).
  DATABASE_URL: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional()),
  DATABASE_URL_DIRECT: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional()),
  // Base dédiée aux tests e2e et d'intégration (valeur jamais journalisée). Utilisée seulement si NEXORA_TEST_SERVER=1.
  DATABASE_URL_TEST: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional()),
  NEXORA_TEST_SERVER: z.preprocess((v) => (v === '' ? undefined : v), z.string().optional()),
  // Historique KT : auto (postgres si DATABASE_URL est définie, sinon memory) | memory | postgres.
  KT_STORE: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['auto', 'memory', 'postgres']).default('auto')),
  // AUTH.1 — Better Auth : secret de session (jamais écrit dans le code ni journalisé). Absent : pas de connexion.
  BETTER_AUTH_SECRET: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional()),
  // Démo sans compte (pseudonyme x-nexora-session). Défaut : vrai hors production.
  ALLOW_ANONYMOUS_DEMO: z.preprocess((v) => (v === '' ? undefined : v), z.string().optional()),
  BETTER_AUTH_URL: z.preprocess((v) => (v === '' ? undefined : v), z.string().url().optional()),
  // Tentatives de connexion par minute et par adresse (défaut 10). Relevé seulement par la suite e2e.
  AUTH_RATE_LIMIT_MAX: z.preprocess((v) => (v === '' || v === undefined ? undefined : Number(v)), z.number().int().min(1).max(100000).optional())
});

export interface DbChoice { url?: string; usingTest: boolean; warning?: string }

/**
 * Choix de la base : le serveur de test (NEXORA_TEST_SERVER=1) prend DATABASE_URL_TEST si elle est définie,
 * sinon garde DATABASE_URL et signale l'absence par un avertissement (sans valeur).
 */
export function selectDatabaseUrl(env: { DATABASE_URL?: string; DATABASE_URL_TEST?: string; NEXORA_TEST_SERVER?: string }): DbChoice {
  if (env.NEXORA_TEST_SERVER !== '1') return { url: env.DATABASE_URL, usingTest: false };
  if (env.DATABASE_URL_TEST) return { url: env.DATABASE_URL_TEST, usingTest: true };
  return {
    url: env.DATABASE_URL,
    usingTest: false,
    warning: 'Serveur de test : DATABASE_URL_TEST absente, la base de développement est utilisée.',
  };
}

/** Fournisseur STT : valeur explicite prioritaire ; sinon openai-compatible si le LLM l'est et que la clé existe ; sinon web-speech. */
export function resolveSttProvider(raw: string | undefined, llmProvider: string, hasApiKey: boolean): 'web-speech' | 'openai-compatible' | 'whisper' | 'mock' {
  if (raw === 'web-speech' || raw === 'openai-compatible' || raw === 'whisper' || raw === 'mock') return raw;
  return llmProvider === 'openai-compatible' && hasApiKey ? 'openai-compatible' : 'web-speech';
}

const rawEnv = envSchema.parse(process.env);
const parsedEnv = { ...rawEnv, STT_PROVIDER: resolveSttProvider(rawEnv.STT_PROVIDER, rawEnv.LLM_PROVIDER, Boolean(rawEnv.OPENAI_API_KEY)) };
const dbChoice = selectDatabaseUrl(parsedEnv);
if (dbChoice.warning) console.warn(dbChoice.warning);
/** true si le serveur utilise la base de test (DATABASE_URL_TEST). */
export const usingTestDatabase = dbChoice.usingTest;
export const config = { ...parsedEnv, DATABASE_URL: dbChoice.url };