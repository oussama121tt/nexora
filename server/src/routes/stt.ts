import type { FastifyPluginAsync } from 'fastify';
import { config } from '../config.js';

export const sttRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.post('/stt', async (request, reply) => {
    if (config.STT_PROVIDER !== 'whisper' || !config.OPENAI_API_KEY) {
      return reply.status(501).send({
        error: 'STT server not configured, use Web Speech on client',
        code: 'STT_NOT_CONFIGURED'
      });
    }

    const data = await request.file();
    if (!data) {
      return reply.status(400).send({ error: 'No audio file provided', code: 'NO_FILE' });
    }

    const chunks: Buffer[] = [];
    for await (const chunk of data.file) {
      chunks.push(chunk);
    }
    const audioBuffer = Buffer.concat(chunks);

    if (audioBuffer.length > 10 * 1024 * 1024) {
      return reply.status(413).send({ error: 'File too large (max 10MB)', code: 'FILE_TOO_LARGE' });
    }

    const formData = new FormData();
    const blob = new Blob([audioBuffer], { type: data.mimetype || 'audio/wav' });
    formData.append('file', blob, 'audio.wav');
    formData.append('model', config.OPENAI_STT_MODEL || 'whisper-1');
    formData.append('language', 'fr');

    try {
      const response = await fetch(`${config.OPENAI_BASE_URL || 'https://api.openai.com/v1'}/audio/transcriptions`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${config.OPENAI_API_KEY}`
        },
        body: formData
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Whisper error: ${response.status} ${errorText}`);
      }

      const result = await response.json();
      reply.send({ text: result.text });
    } catch (error) {
      const err = error as Error;
      reply.status(500).send({
        error: 'STT transcription failed',
        code: 'STT_ERROR',
        message: err.message
      });
    }
  });
};