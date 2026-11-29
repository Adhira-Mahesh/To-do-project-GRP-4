import {
  getNotifications,
  markNotificationRead,
  markAllNotificationsRead
} from '../controllers/notificationController.js';

export default async function notificationRoutes(fastify) {
  fastify.addHook('preHandler', fastify.authenticate);

  fastify.get('/', getNotifications);
  fastify.patch('/read-all', markAllNotificationsRead);
  fastify.patch('/:id/read', markNotificationRead);
}
