import {
  createTask,
  getTasks,
  getTaskById,
  updateTask,
  addTaskDependency,
  removeTaskDependency,
  updateTaskDependencies,
  deleteTask,
  getDueTasks
} from '../controllers/taskController.js';

import {
  createTaskSchema,
  getTasksSchema,
  getTaskByIdSchema,
  updateTaskSchema,
  addDependencySchema,
  removeDependencySchema,
  updateDependenciesSchema,
  deleteTaskSchema
} from '../schemas/taskSchemas.js';

export default async function taskRoutes(fastify, options) {
  fastify.addHook('preHandler', fastify.authenticate);

  fastify.post('/', { schema: createTaskSchema }, createTask);
  fastify.get('/', { schema: getTasksSchema }, getTasks);
  fastify.get('/due', getDueTasks);
  fastify.get('/:id', { schema: getTaskByIdSchema }, getTaskById);
  fastify.put('/:id', { schema: updateTaskSchema }, updateTask);
  fastify.post('/:id/dependencies', { schema: addDependencySchema }, addTaskDependency);
  fastify.delete('/:id/dependencies/:dependsOnId', { schema: removeDependencySchema }, removeTaskDependency);
  fastify.put('/:id/dependencies', { schema: updateDependenciesSchema }, updateTaskDependencies);
  fastify.delete('/:id', { schema: deleteTaskSchema }, deleteTask);
}
