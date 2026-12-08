import {
  breakdownTask,
  smartCreateTasks,
  createGenerateAiHandler
} from '../controllers/aiController.js';
import { generateAiSchema } from '../schemas/aiSchemas.js';

export default async function aiRoutes(fastify, options = {}) {
  fastify.post(
    '/task-breakdown',
    {
      preHandler: [fastify.authenticate]
    },
    breakdownTask
  );

  fastify.post(
    '/smart-task',
    {
      preHandler: [fastify.authenticate]
    },
    smartCreateTasks
  );

  const generateAiHandler = createGenerateAiHandler(options.generateFn);
  fastify.post(
    '/generate',
    {
      preHandler: [fastify.authenticate],
      schema: generateAiSchema
    },
    generateAiHandler
  );
}
