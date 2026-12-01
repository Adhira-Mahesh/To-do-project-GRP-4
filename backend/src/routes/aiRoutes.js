
import { breakdownTask } from '../controllers/aiController.js';

export default async function aiRoutes(fastify) {
  fastify.post(
    '/task-breakdown',
    {
      preHandler: [fastify.authenticate]
    },
    breakdownTask
  );
}
