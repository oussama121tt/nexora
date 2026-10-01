import type { LLMProvider } from './types.js';
import { config } from '../../config.js';
import { mockLLMProvider } from '../mock/llm.js';
import { openaiCompatibleProvider } from './openai-compatible.js';
import { anthropicProvider } from './anthropic.js';

const providers: Record<string, LLMProvider> = {
  mock: mockLLMProvider,
  'openai-compatible': openaiCompatibleProvider,
  groq: openaiCompatibleProvider,
  anthropic: anthropicProvider
};

export function getLLMProvider(): LLMProvider {
  const provider = providers[config.LLM_PROVIDER];
  if (!provider) {
    console.warn(`Unknown LLM provider: ${config.LLM_PROVIDER}, falling back to mock`);
    return mockLLMProvider;
  }
  return provider;
}