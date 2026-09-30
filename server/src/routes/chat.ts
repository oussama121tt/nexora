import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { getLLMProvider } from '../providers/llm/index.js';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const chatSchema = z.object({
  messages: z.array(z.object({
    role: z.enum(['system', 'user', 'assistant']),
    content: z.string()
  })),
  systemPrompt: z.string().optional()
});

export const chatRoutes: FastifyPluginAsync = async (fastify) => {
  const systemPromptPath = join(__dirname, '../../prompts/system.fr.md');
  let defaultSystemPrompt = 'Tu es un assistant utile et bienveillant.';
  
  try {
    defaultSystemPrompt = readFileSync(systemPromptPath, 'utf-8');
  } catch {
    console.warn('System prompt file not found, using default');
  }

  fastify.post('/chat', async (request, reply) => {
    const { messages, systemPrompt } = chatSchema.parse(request.body);
    
    const llmProvider = getLLMProvider();
    const fullMessages = [
      { role: 'system' as const, content: systemPrompt || defaultSystemPrompt },
      ...messages
    ];

    // Log LLM provider config for debugging
    if (llmProvider.name === 'openai-compatible') {
      fastify.log.info({ 
        baseUrl: process.env.OPENAI_BASE_URL,
        model: process.env.OPENAI_MODEL 
      }, 'OpenAI-compatible provider config');
    }

    reply.raw.setHeader('Content-Type', 'text/event-stream');
    reply.raw.setHeader('Cache-Control', 'no-cache');
    reply.raw.setHeader('Connection', 'keep-alive');
    reply.raw.flushHeaders();

    const encoder = new TextEncoder();
    
    try {
      for await (const chunk of llmProvider.streamChat(fullMessages)) {
        const data = `data: ${JSON.stringify(chunk)}\n\n`;
        reply.raw.write(encoder.encode(data));
      }
    } catch (error) {
      const errorData = `data: ${JSON.stringify({ type: 'error', error: 'Stream error' })}\n\n`;
      reply.raw.write(encoder.encode(errorData));
    } finally {
      reply.raw.end();
    }

    return reply;
  });
};