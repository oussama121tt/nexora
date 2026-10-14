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
  ELEVENLABS_VOICE_ID: z.string().default('21m00Tcm4TlvDq8ikWAM'),
  ELEVENLABS_MODEL: z.string().default('eleven_multilingual_v2'),
  OPENAI_TTS_VOICE: z.string().default('alloy'),
  OPENAI_TTS_MODEL: z.string().default('tts-1'),
  STT_PROVIDER: z.enum(['whisper', 'web-speech', 'mock']).default('web-speech'),
  OPENAI_STT_MODEL: z.string().default('whisper-1'),
  PORT: z.coerce.number().default(3000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  LLM_FIRST_TOKEN_TIMEOUT_MS: z.coerce.number().default(20000),
  LLM_IDLE_TIMEOUT_MS: z.coerce.number().default(12000)
});

export const config = envSchema.parse(process.env);