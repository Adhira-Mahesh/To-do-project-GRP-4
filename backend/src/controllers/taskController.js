import db from '../database/knex.js';
import {
  validateAndReplaceDependencies,
  assertCanCompleteTask,
  hydrateTasksWithDependencies
} from '../services/taskDependency.service.js';

async function getAuthenticatedUser(request) {
  const rawAuth = request.user || request.authUser || request.session?.user || null;
  const authUser = rawAuth?.user || rawAuth;
  if (!authUser) return null;
  const userId = authUser.id ?? authUser.userId ?? authUser.sub;
  if (!userId) return null;
  return (await db('users').select('id', 'role').where('id', userId).first()) || null;
}

export async function createTask(request, reply) {
  const currentUser = await getAuthenticatedUser(request);
  if (!currentUser) return reply.code(401).send({ success: false, message: 'User account not found or inactive.' });

  const { title, description = null, status = 'pending', priority = 'medium', due_date = null, user_id, depends_on = [] } = request.body || {};
  if (!title || typeof title !== 'string' || !title.trim()) {
    return reply.code(400).send({ success: false, message: 'Task title is required.' });
  }

  const ownerId = currentUser.role === 'admin' && user_id ? user_id : currentUser.id;
  try {
    const createdTask = await db.transaction(async (trx) => {
      const [inserted] = await trx('tasks')
        .insert({ user_id: ownerId, title: title.trim(), description, status, priority, due_date })
        .returning('*');
      if (depends_on.length > 0) await validateAndReplaceDependencies(trx, ownerId, inserted.id, depends_on);
      if (status === 'completed') await assertCanCompleteTask(trx, inserted.id);
      return inserted;
    });
    const [hydrated] = await hydrateTasksWithDependencies([createdTask]);
    return reply.code(201).send({ success: true, message: 'Task created successfully.', data: hydrated });
  } catch (error) {
    return reply.code(error.statusCode || 500).send({ success: false, message: error.statusCode ? error.message : 'Failed to create task.', error: error.message });
  }
}

export async function getTasks(request, reply) {
  const currentUser = await getAuthenticatedUser(request);
  if (!currentUser) return reply.code(401).send({ success: false, message: 'User account not found or inactive.' });

  const { status, priority } = request.query || {};
  try {
    let query = db('tasks').select('*').where('user_id', currentUser.id).orderBy('created_at', 'desc');
    if (status) query = query.where('status', status);
    if (priority) query = query.where('priority', priority);
    const hydrated = await hydrateTasksWithDependencies(await query);
    return reply.code(200).send({ success: true, total: hydrated.length, data: hydrated });
  } catch (error) {
    return reply.code(500).send({ success: false, message: 'Failed to fetch tasks.', error: error.message });
  }
}

export async function getDueTasks(request, reply) {
  const currentUser = await getAuthenticatedUser(request);
  if (!currentUser) return reply.code(401).send({ success: false, message: 'User account not found or inactive.' });

  try {
    const tasks = await db('tasks')
      .select('*', db.raw('(due_date::date < CURRENT_DATE) as is_overdue'))
      .where('user_id', currentUser.id)
      .whereNot('status', 'completed')
      .whereNotNull('due_date')
      .whereRaw('due_date::date <= CURRENT_DATE')
      .orderBy('due_date', 'asc');
    const normalized = tasks.map((t) => ({ ...t, is_overdue: Boolean(t.is_overdue) }));
    const overdueCount = normalized.filter((t) => t.is_overdue).length;
    return reply.code(200).send({ success: true, total: normalized.length, overdueCount, dueTodayCount: normalized.length - overdueCount, data: normalized });
  } catch (error) {
    return reply.code(500).send({ success: false, message: 'Failed to fetch due tasks.', error: error.message });
  }
}

export async function getTaskById(request, reply) {
  const currentUser = await getAuthenticatedUser(request);
  if (!currentUser) return reply.code(401).send({ success: false, message: 'User account not found or inactive.' });

  try {
    const task = await db('tasks').select('*').where({ id: request.params?.id, user_id: currentUser.id }).first();
    if (!task) return reply.code(404).send({ success: false, message: 'Task not found.' });
    const [hydrated] = await hydrateTasksWithDependencies([task]);
    return reply.code(200).send({ success: true, data: hydrated });
  } catch (error) {
    return reply.code(500).send({ success: false, message: 'Failed to fetch task.', error: error.message });
  }
}

export async function updateTask(request, reply) {
  const currentUser = await getAuthenticatedUser(request);
  if (!currentUser) return reply.code(401).send({ success: false, message: 'User account not found or inactive.' });

  const { id } = request.params || {};
  const { title, description, status, priority, due_date, depends_on } = request.body || {};
  const updates = {};
  if (title !== undefined) {
    if (typeof title !== 'string' || !title.trim()) return reply.code(400).send({ success: false, message: 'Task title cannot be empty.' });
    updates.title = title.trim();
  }
  if (description !== undefined) updates.description = description;
  if (status !== undefined) updates.status = status;
  if (priority !== undefined) updates.priority = priority;
  if (due_date !== undefined) updates.due_date = due_date;

  try {
    const updatedTask = await db.transaction(async (trx) => {
      const existing = await trx('tasks').where({ id }).first();
      if (!existing || (existing.user_id !== currentUser.id && currentUser.role !== 'admin')) {
        const err = new Error('Task not found.');
        err.statusCode = 404;
        throw err;
      }
      if (depends_on !== undefined) await validateAndReplaceDependencies(trx, existing.user_id, id, depends_on);
      if ((status !== undefined ? status : existing.status) === 'completed') await assertCanCompleteTask(trx, id);
      if (Object.keys(updates).length > 0) {
        const [row] = await trx('tasks').where({ id }).update(updates).returning('*');
        return row;
      }
      return existing;
    });
    const [hydrated] = await hydrateTasksWithDependencies([updatedTask]);
    return reply.code(200).send({ success: true, message: 'Task updated successfully.', data: hydrated });
  } catch (error) {
    return reply.code(error.statusCode || 500).send({ success: false, message: error.statusCode ? error.message : 'Failed to update task.', error: error.message });
  }
}

export async function updateTaskDependencies(request, reply) {
  const currentUser = await getAuthenticatedUser(request);
  if (!currentUser) return reply.code(401).send({ success: false, message: 'User account not found or inactive.' });

  const { id } = request.params || {};
  const { depends_on = [] } = request.body || {};
  try {
    const task = await db.transaction(async (trx) => {
      const existing = await trx('tasks').where({ id, user_id: currentUser.id }).first();
      if (!existing) {
        const err = new Error('Task not found.');
        err.statusCode = 404;
        throw err;
      }
      await validateAndReplaceDependencies(trx, currentUser.id, id, depends_on);
      if (existing.status === 'completed') await assertCanCompleteTask(trx, id);
      return existing;
    });
    const [hydrated] = await hydrateTasksWithDependencies([task]);
    return reply.code(200).send({ success: true, message: 'Task dependencies updated successfully.', data: hydrated });
  } catch (error) {
    return reply.code(error.statusCode || 500).send({ success: false, message: error.statusCode ? error.message : 'Failed to update task dependencies.', error: error.message });
  }
}

export async function deleteTask(request, reply) {
  const currentUser = await getAuthenticatedUser(request);
  if (!currentUser) return reply.code(401).send({ success: false, message: 'User account not found or inactive.' });

  try {
    const deletedCount = await db('tasks').where({ id: request.params?.id, user_id: currentUser.id }).del();
    if (deletedCount === 0) return reply.code(404).send({ success: false, message: 'Task not found.' });
    return reply.code(200).send({ success: true, message: 'Task deleted successfully.' });
  } catch (error) {
    return reply.code(500).send({ success: false, message: 'Failed to delete task.', error: error.message });
  }
}
