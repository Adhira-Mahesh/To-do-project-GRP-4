import Fastify from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import db from './database/knex.js';
import taskRoutes from './routes/taskRoutes.js';
import authRoutes from './routes/authRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import voiceRoutes from './routes/voiceRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import priorityAiRoutes from './routes/ai.routes.js';
import taskBreakdownAiRoutes from './routes/aiRoutes.js';

export async function buildApp(opts = {}) {
  const app = Fastify({
    logger: opts.logger !== undefined ? opts.logger : true,
    ...opts
  });

  await app.register(cors, {
    origin: ['http://localhost:4200', 'http://127.0.0.1:4200'],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    credentials: true
  });

  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET is not configured');
  }

  await app.register(jwt, { secret: process.env.JWT_SECRET });

  app.decorate('authenticate', async function (request, reply) {
    try {
      await request.jwtVerify();
    } catch (error) {
      return reply.code(401).send({
        success: false,
        message: 'Authentication required. Please log in.'
      });
    }
  });

  app.setErrorHandler((error, request, reply) => {
    if (error.validation) {
      return reply.status(400).send({
        statusCode: 400,
        error: 'Bad Request',
        message: error.message,
        details: error.validation
      });
    }

    const statusCode =
      error.statusCode && error.statusCode >= 400 ? error.statusCode : 500;

    if (statusCode === 500) request.log.error(error);

    return reply.status(statusCode).send({
      statusCode,
      error: error.name || 'Error',
      message: error.message || 'An unexpected server error occurred'
    });
  });

  app.setNotFoundHandler((request, reply) => {
    reply.status(404).send({
      statusCode: 404,
      error: 'Not Found',
      message: `Route ${request.method} ${request.url} not found`
    });
  });

  await app.register(authRoutes, { prefix: '/api/auth' });
  await app.register(taskRoutes, { prefix: '/api/tasks' });
  await app.register(priorityAiRoutes, { prefix: '/api' });
  await app.register(taskBreakdownAiRoutes, {
    prefix: '/api/ai',
    generateFn: opts.aiGenerateFn
  });

  // Admin REST API
  await app.register(adminRoutes, { prefix: '/api/admin' });

  // Voice AI REST API
  await app.register(voiceRoutes, { prefix: '/api/voice' });

  // Notification REST API
  await app.register(notificationRoutes, { prefix: '/api/notifications' });

  app.get('/api/health', async (request, reply) => {
    try {
      await db.raw('SELECT 1');
      return {
        success: true,
        message: 'To-Do API is running',
        database: 'connected'
      };
    } catch (error) {
      reply.status(503);
      return {
        success: false,
        message: 'To-Do API is running but database connection failed',
        database: 'disconnected',
        error: error.message
      };
    }
  });

  return app;
}
