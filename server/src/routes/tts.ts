import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { getTTSStatus, synthesizeWithFallback } from '../providers/tts/index.js';
import { fetchElevenLabsQuota, setElevenLabsRequestLogger } from '../providers/tts/elevenlabs.js';
import { config } from '../config.js';
import { currentUser, type SessionDeps } from '../auth/session.js';
import { ADMIN_ONLY, hasAnyRole } from '../auth/roles.js';

const ttsSchema = z.object({
  text: z.string().min(1).max(500),
  voice: z.string().optional()
});

export interface TtsRouteOptions {
  /** TTS.2 : accès à la session, pour n'ajouter le forfait qu'à un administrateur. Absent : jamais de forfait. */
  session?: SessionDeps;
}

export const ttsRoutes: FastifyPluginAsync<TtsRouteOptions> = async (fastify, opts) => {
  // TTS.2 — une ligne par requête ElevenLabs : durée, statut, nombre de caractères (jamais le texte).
  setElevenLabsRequestLogger((entry) => {
    fastify.log.info({ tts: 'elevenlabs', ...entry }, 'ElevenLabs request');
  });

  fastify.get('/tts/status', async (request) => {
    const status: Record<string, unknown> = { ...getTTSStatus() };
    if (opts.session && config.TTS_PROVIDER === 'elevenlabs') {
      // TTS.2 — forfait : administrateur seulement ; sinon rien d'autre n'est ajouté.
      const user = await currentUser(opts.session.auth, request);
      if (user && !user.banned && hasAnyRole(user.role, ADMIN_ONLY)) {
        status.quota = await fetchElevenLabsQuota();
      }
    }
    return status;
  });

  fastify.post('/tts', async (request, reply) => {
    const parseResult = ttsSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({
        error: 'Invalid request body',
        code: 'VALIDATION_ERROR',
        issues: parseResult.error.issues
      });
    }

    const { text, voice } = parseResult.data;
    // TTS.2 — jamais le texte dans les journaux : seulement sa longueur.
    fastify.log.info({ chars: text.length }, 'TTS request');

    try {
      const result = await synthesizeWithFallback(text, voice, undefined, undefined, (provider, details) => {
        fastify.log.error({ provider, status: details.status }, 'TTS provider fallback');
      });

      // Convert ArrayBuffer to base64 for JSON response
      const audioBase64 = Buffer.from(result.audio).toString('base64');

      reply.send({
        audio: audioBase64,
        mime: result.mime,
        durationMs: result.durationMs,
        timing: result.timing,
        provider: result.provider,
        fallback: result.fallback,
        fallbackReason: result.fallbackReason,
        cached: result.cached
      });
    } catch (error) {
      const err = error as Error;
      fastify.log.error({ provider: 'configured', error: err.message }, 'TTS provider failed');
      reply.status(500).send({
        error: 'TTS synthesis failed',
        code: 'TTS_ERROR',
        message: err.message
      });
    }
  });
};
