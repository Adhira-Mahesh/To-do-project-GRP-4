import {
  transcribeVoice,
  interpretVoice
} from '../controllers/voiceController.js';

export default async function voiceRoutes(fastify) {
  fastify.addHook('preHandler', fastify.authenticate);

  // Accept raw audio streams directly in addition to application/json
  fastify.addContentTypeParser(
    ['audio/webm', 'audio/ogg', 'audio/wav', 'audio/mpeg', 'audio/mp4', 'application/octet-stream'],
    { parseAs: 'buffer', bodyLimit: 15 * 1024 * 1024 },
    (req, body, done) => {
      done(null, body);
    }
  );

  fastify.post('/transcribe', transcribeVoice);
  fastify.post('/interpret', interpretVoice);
}
