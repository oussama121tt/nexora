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
  // §2C.24 — voix féminine par défaut (nova ; shimmer est l'autre choix féminin proposé).
  OPENAI_TTS_VOICE: z.string().default('nova'),
  // Instruction de langue/style, envoyée seulement si renseignée (modèles gpt-4o-mini-tts).
  OPENAI_TTS_INSTRUCTIONS: z.string().optional(),
  OPENAI_TTS_MODEL: z.string().default('tts-1'),
  // §2C.24 — point d'accroche Piper (non implémenté : pas de téléchargement, booléens seulement au statut).
  PIPER_PATH: z.string().optional(),
  PIPER_VOICE: z.string().optional(),
  STT_PROVIDER: z.enum(['whisper', 'web-speech', 'mock']).default('web-speech'),
  OPENAI_STT_MODEL: z.string().default('whisper-1'),
  PORT: z.coerce.number().default(3000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  LLM_FIRST_TOKEN_TIMEOUT_MS: z.coerce.number().default(20000),
  LLM_IDLE_TIMEOUT_MS: z.coerce.number().default(12000)
});

export const config = envSchema.parse(process.env);