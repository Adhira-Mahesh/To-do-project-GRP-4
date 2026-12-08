import db from '../database/knex.js';
import {
  addTaskDependencyRelation,
  removeTaskDependencyRelation,
  validateAndReplaceDependencies,
  assertCanCompleteTask,
  hydrateTasksWithDependencies
} from '../services/taskDependency.service.js';

/**
 * Resolve the authenticated user.
 */
async function getAuthenticatedUser(request) {
  const rawAuth = request.user || request.authUser || request.session?.user || null;
  const authUser = rawAuth?.user || rawAuth;

  if (!authUser) return null;

  const userId = authUser.id ?? authUser.userId ?? authUser.sub;

  if (!userId) return null;

  return db('users')
    .select('id', 'role')
    .where('id', userId)
    .first();
}

/**
 * Fetch subtasks for a task.
 */
async function getSubtasks(taskId, trx = db) {
  const subtasks = await trx('task_subtasks')
    .select('*')
    .where('task_id', taskId)
    .orderBy('position', 'asc')
    .orderBy('created_at', 'asc');

  return subtasks.map(subtask => ({
    ...subtask,
    resources: subtask.resources || []
  }));
}

/**
 * Save a task's subtasks.
 * Existing subtasks are matched by ID to preserve their completion status.
 */
async function saveSubtasks(taskId, subtasks, trx) {
  if (!Array.isArray(subtasks)) return;

  const existing = await trx('task_subtasks')
    .select('id', 'status')
    .where('task_id', taskId);

  const existingById = new Map(
    existing.map(item => [item.id, item])
  );

  const retainedIds = [];

  for (let index = 0; index < subtasks.length; index++) {
    const subtask = subtasks[index];
    const existingSubtask = subtask.id
      ? existingById.get(subtask.id)
      : null;

    const values = {
      title: subtask.title.trim(),
      description: subtask.description ?? null,
      status: subtask.status ?? existingSubtask?.status ?? 'pending',
      position: subtask.position ?? index,
      estimated_minutes: subtask.estimated_minutes ?? null,
      completion_criteria: subtask.completion_criteria ?? null,
      resources: JSON.stringify(subtask.resources || []),
      updated_at: trx.fn.now()
    };

    if (existingSubtask) {
      await trx('task_subtasks')
        .where({ id: existingSubtask.id, task_id: taskId })
        .update(values);

      retainedIds.push(existingSubtask.id);
    } else {
      const [created] = await trx('task_subtasks')
        .insert({ task_id: taskId, ...values })
        .returning('id');

      retainedIds.push(created.id);
    }
  }

  await trx('task_subtasks')
    .where({ task_id: taskId })
    .whereNotIn('id', retainedIds.length ? retainedIds : ['00000000-0000-0000-0000-000000000000'])
    .del();
}

/**
 * Attach subtasks to a list of tasks.
 */
async function attachSubtasks(tasks) {
  if (!tasks.length) return tasks;

  const taskIds = tasks.map(task => task.id);

  const subtasks = await db('task_subtasks')
    .select('*')
    .whereIn('task_id', taskIds)
    .orderBy('position', 'asc');

  const grouped = new Map();

  for (const subtask of subtasks) {
    if (!grouped.has(subtask.task_id)) {
      grouped.set(subtask.task_id, []);
    }

    grouped.get(subtask.task_id).push({
      ...subtask,
      resources: subtask.resources || []
    });
  }

  return tasks.map(task => ({
    ...task,
    subtasks: grouped.get(task.id) || []
  }));
}

/**
 * CREATE task.
 * POST /api/tasks
 */
export async function createTask(request, reply) {
  const currentUser = await getAuthenticatedUser(request);

  if (!currentUser) {
    return reply.code(401).send({
      success: false,
      message: 'User account not found or inactive.'
    });
  }

  const {
    title,
    description = null,
    status = 'pending',
    priority = 'medium',
    due_date = null,
    reminder_at = null,
    created_via = 'manual',
    user_id,
    subtasks = [],
    depends_on = []
  } = request.body || {};

  if (!title || typeof title !== 'string' || !title.trim()) {
    return reply.code(400).send({
      success: false,
      statusCode: 400,
      message: 'Task title is required.'
    });
  }

  try {
    const createdTask = await db.transaction(async trx => {
      let ownerId = currentUser.id;

      if (currentUser.role === 'admin' && user_id !== undefined) {
        const targetUser = await trx('users')
          .where({ id: user_id, is_active: true })
          .first();

        if (!targetUser) {
          const error = new Error('The selected user does not exist or is inactive.');
          error.statusCode = 400;
          throw error;
        }

        ownerId = targetUser.id;
      }

      const [task] = await trx('tasks')
        .insert({
          user_id: ownerId,
          title: title.trim(),
          description,
          status,
          priority,
          due_date,
          reminder_at,
          created_via
        })
        .returning('*');

      if (depends_on.length > 0) {
        await validateAndReplaceDependencies(trx, ownerId, task.id, depends_on);
      }

      if (status === 'completed') {
        await assertCanCompleteTask(trx, task.id);
      }

      await saveSubtasks(task.id, subtasks, trx);
      const savedSubtasks = await getSubtasks(task.id, trx);

      return { ...task, subtasks: savedSubtasks };
    });

    const [hydrated] = await hydrateTasksWithDependencies([createdTask]);

    return reply.code(201).send({
      success: true,
      message: 'Task created successfully.',
      data: hydrated
    });
  } catch (error) {
    console.error('createTask error:', error);
    request.log?.error(error);

    return reply.code(error.statusCode || 500).send({
      success: false,
      message: error.statusCode ? error.message : 'Failed to create task.',
      ...(error.blockedBy ? { blocked_by: error.blockedBy } : {}),
      error: error.message
    });
  }
}
/**
 * READ all tasks.
 * GET /api/tasks
 */
export async function getTasks(request, reply) {
  const currentUser = await getAuthenticatedUser(request);

  if (!currentUser) {
    return reply.code(401).send({
      success: false,
      message: 'User account not found or inactive.'
    });
  }

  const { status, priority } = request.query || {};

  try {
    let query = db('tasks')
      .select('*')
      .where('user_id', currentUser.id);

    if (status) query = query.where('status', status);
    if (priority) query = query.where('priority', priority);

    const tasks = await query.orderBy('created_at', 'desc');
    const tasksWithSubtasks = await attachSubtasks(tasks);
    const hydrated = await hydrateTasksWithDependencies(tasksWithSubtasks);

    return reply.code(200).send({
      success: true,
      total: hydrated.length,
      count: hydrated.length,
      data: hydrated
    });
  } catch (error) {
    console.error('getTasks error:', error);
    request.log?.error(error);

    return reply.code(500).send({
      success: false,
      message: 'Failed to fetch tasks.',
      error: error.message
    });
  }
}

/**
 * READ due and overdue tasks.
 * GET /api/tasks/due
 */
export async function getDueTasks(request, reply) {
  const currentUser = await getAuthenticatedUser(request);

  if (!currentUser) {
    return reply.code(401).send({
      success: false,
      message: 'User account not found or inactive.'
    });
  }

  try {
    const tasks = await db('tasks')
      .select(
        '*',
        db.raw('(due_date::date < CURRENT_DATE) as is_overdue')
      )
      .where('user_id', currentUser.id)
      .whereNot('status', 'completed')
      .whereNotNull('due_date')
      .whereRaw('due_date::date <= CURRENT_DATE')
      .orderBy('due_date', 'asc');

    const tasksWithSubtasks = await attachSubtasks(tasks);
    const hydratedTasks = await hydrateTasksWithDependencies(tasksWithSubtasks);

    const normalizedTasks = hydratedTasks.map(task => ({
      ...task,
      is_overdue: Boolean(task.is_overdue)
    }));

    const overdueCount = normalizedTasks.filter(task => task.is_overdue).length;

    return reply.code(200).send({
      success: true,
      total: normalizedTasks.length,
      overdueCount,
      dueTodayCount: normalizedTasks.length - overdueCount,
      data: normalizedTasks
    });
  } catch (error) {
    console.error('getDueTasks error:', error);
    request.log?.error(error);

    return reply.code(500).send({
      success: false,
      message: 'Failed to fetch due tasks.',
      error: error.message
    });
  }
}

/**
 * READ one task.
 * GET /api/tasks/:id
 */
export async function getTaskById(request, reply) {
  const currentUser = await getAuthenticatedUser(request);

  if (!currentUser) {
    return reply.code(401).send({
      success: false,
      message: 'User account not found or inactive.'
    });
  }

  const { id } = request.params || {};

  try {
    const task = await db('tasks')
      .select('*')
      .where({ id, user_id: currentUser.id })
      .first();

    if (!task) {
      return reply.code(404).send({
        success: false,
        message: 'Task not found.'
      });
    }

    const subtasks = await getSubtasks(task.id);
    const [hydrated] = await hydrateTasksWithDependencies([{ ...task, subtasks }]);

    return reply.code(200).send({
      success: true,
      data: hydrated
    });
  } catch (error) {
    console.error('getTaskById error:', error);
    request.log?.error(error);

    return reply.code(500).send({
      success: false,
      message: 'Failed to fetch task.',
      error: error.message
    });
  }
}

/**
 * UPDATE task.
 * PUT /api/tasks/:id
 */
export async function updateTask(request, reply) {
  const currentUser = await getAuthenticatedUser(request);

  if (!currentUser) {
    return reply.code(401).send({
      success: false,
      message: 'User account not found or inactive.'
    });
  }

  const { id } = request.params || {};
  const {
    title,
    description,
    status,
    priority,
    due_date,
    reminder_at,
    created_via,
    user_id,
    subtasks,
    depends_on
  } = request.body || {};

  const updates = {};

  if (title !== undefined) {
    if (typeof title !== 'string' || !title.trim()) {
      return reply.code(400).send({
        success: false,
        message: 'Task title cannot be empty.'
      });
    }
    updates.title = title.trim();
  }

  if (description !== undefined) updates.description = description;
  if (status !== undefined) updates.status = status;
  if (priority !== undefined) updates.priority = priority;
  if (due_date !== undefined) updates.due_date = due_date;

  if (reminder_at !== undefined) {
    updates.reminder_at = reminder_at;
    updates.reminder_sent_at = null;
  }

  if (created_via !== undefined) updates.created_via = created_via;

  if (
    Object.keys(updates).length === 0 &&
    subtasks === undefined &&
    depends_on === undefined &&
    !(currentUser.role === 'admin' && user_id !== undefined)
  ) {
    return reply.code(400).send({
      success: false,
      message: 'At least one field is required to update.'
    });
  }

  try {
    const updatedTask = await db.transaction(async trx => {
      const existingTask = await trx('tasks')
        .where({ id })
        .first();

      if (
        !existingTask ||
        (existingTask.user_id !== currentUser.id && currentUser.role !== 'admin')
      ) {
        return null;
      }

      let taskOwnerId = existingTask.user_id;

      if (user_id !== undefined && currentUser.role === 'admin') {
        const targetUser = await trx('users')
          .where({ id: user_id, is_active: true })
          .first();

        if (!targetUser) {
          const error = new Error('The selected user does not exist or is inactive.');
          error.statusCode = 400;
          throw error;
        }

        updates.user_id = targetUser.id;
        taskOwnerId = targetUser.id;
      }

      if (depends_on !== undefined) {
        await validateAndReplaceDependencies(trx, taskOwnerId, id, depends_on);
      }

      if (status === 'completed') {
        await assertCanCompleteTask(trx, id);
      }

      if (Object.keys(updates).length > 0) {
        const [updated] = await trx('tasks')
          .where({ id })
          .update({ ...updates, updated_at: trx.fn.now() })
          .returning('*');

        if (!updated) return null;
      }

      const task = await trx('tasks')
        .where({ id })
        .first();

      if (!task) return null;

      if (subtasks !== undefined) {
        await saveSubtasks(id, subtasks, trx);
      }

      const savedSubtasks = await getSubtasks(id, trx);
      return { ...task, subtasks: savedSubtasks };
    });

    if (!updatedTask) {
      return reply.code(404).send({
        success: false,
        message: 'Task not found.'
      });
    }

    const [hydrated] = await hydrateTasksWithDependencies([updatedTask]);

    return reply.code(200).send({
      success: true,
      message: 'Task updated successfully.',
      data: hydrated
    });
  } catch (error) {
    console.error('updateTask error:', error);
    request.log?.error(error);

    return reply.code(error.statusCode || 500).send({
      success: false,
      message: error.statusCode ? error.message : 'Failed to update task.',
      ...(error.blockedBy ? { blocked_by: error.blockedBy } : {}),
      error: error.message
    });
  }
}
/**
 * REPLACE task dependencies.
 * PUT /api/tasks/:id/dependencies
 */
export async function updateTaskDependencies(request, reply) {
  const currentUser = await getAuthenticatedUser(request);

  if (!currentUser) {
    return reply.code(401).send({
      success: false,
      message: 'User account not found or inactive.'
    });
  }

  const { id } = request.params || {};
  const { depends_on = [] } = request.body || {};

  try {
    const task = await db.transaction(async trx => {
      const existing = await trx('tasks')
        .where({ id, user_id: currentUser.id })
        .first();

      if (!existing) {
        const err = new Error('Task not found.');
        err.statusCode = 404;
        throw err;
      }

      await validateAndReplaceDependencies(trx, currentUser.id, id, depends_on);

      if (existing.status === 'completed') {
        await assertCanCompleteTask(trx, id);
      }

      const subtasks = await getSubtasks(id, trx);
      return { ...existing, subtasks };
    });

    const [hydrated] = await hydrateTasksWithDependencies([task]);

    return reply.code(200).send({
      success: true,
      message: 'Task dependencies updated successfully.',
      data: hydrated
    });
  } catch (error) {
    return reply.code(error.statusCode || 500).send({
      success: false,
      message: error.statusCode ? error.message : 'Failed to update task dependencies.',
      ...(error.blockedBy ? { blocked_by: error.blockedBy } : {}),
      error: error.message
    });
  }
}

/**
 * ADD one or more dependencies to a task.
 * POST /api/tasks/:id/dependencies
 */
export async function addTaskDependency(request, reply) {
  const currentUser = await getAuthenticatedUser(request);

  if (!currentUser) {
    return reply.code(401).send({
      success: false,
      message: 'User account not found or inactive.'
    });
  }

  const { id } = request.params || {};
  const {
    dependsOnTaskId,
    dependsOnTaskIds,
    depends_on
  } = request.body || {};

  const isSingle = typeof dependsOnTaskId === 'string';
  const candidateIds = isSingle
    ? [dependsOnTaskId]
    : Array.isArray(dependsOnTaskIds)
      ? dependsOnTaskIds
      : Array.isArray(depends_on)
        ? depends_on
        : [];

  try {
    const hydrated = await db.transaction(async trx => {
      await addTaskDependencyRelation(trx, currentUser.id, id, candidateIds, {
        rejectDuplicate: isSingle
      });

      const task = await trx('tasks')
        .select('*')
        .where({ id, user_id: currentUser.id })
        .first();

      const subtasks = await getSubtasks(id, trx);
      const [enriched] = await hydrateTasksWithDependencies([{ ...task, subtasks }], trx);
      return enriched;
    });

    return reply.code(201).send({
      success: true,
      message: 'Dependency added successfully.',
      data: hydrated
    });
  } catch (error) {
    request.log?.error(error);

    return reply.code(error.statusCode || 500).send({
      success: false,
      message: error.statusCode ? error.message : 'Failed to add task dependency.',
      ...(error.blockedBy ? { blocked_by: error.blockedBy } : {}),
      error: error.message
    });
  }
}

/**
 * REMOVE a dependency from a task.
 * DELETE /api/tasks/:id/dependencies/:dependsOnId
 */
export async function removeTaskDependency(request, reply) {
  const currentUser = await getAuthenticatedUser(request);

  if (!currentUser) {
    return reply.code(401).send({
      success: false,
      message: 'User account not found or inactive.'
    });
  }

  const { id, dependsOnId } = request.params || {};

  try {
    const hydrated = await db.transaction(async trx => {
      await removeTaskDependencyRelation(trx, currentUser.id, id, dependsOnId);

      const task = await trx('tasks')
        .select('*')
        .where({ id, user_id: currentUser.id })
        .first();

      const subtasks = await getSubtasks(id, trx);
      const [enriched] = await hydrateTasksWithDependencies([{ ...task, subtasks }], trx);
      return enriched;
    });

    return reply.code(200).send({
      success: true,
      message: 'Dependency removed successfully.',
      data: hydrated
    });
  } catch (error) {
    request.log?.error(error);

    return reply.code(error.statusCode || 500).send({
      success: false,
      message: error.statusCode ? error.message : 'Failed to remove task dependency.',
      error: error.message
    });
  }
}

/**
 * DELETE task.
 * DELETE /api/tasks/:id
 */
export async function deleteTask(request, reply) {
  const currentUser = await getAuthenticatedUser(request);

  if (!currentUser) {
    return reply.code(401).send({
      success: false,
      message: 'User account not found or inactive.'
    });
  }

  const { id } = request.params || {};

  try {
    const [deletedTask] = await db('tasks')
      .where({ id, user_id: currentUser.id })
      .del()
      .returning('*');

    if (!deletedTask) {
      return reply.code(404).send({
        success: false,
        message: 'Task not found.'
      });
    }

    return reply.code(200).send({
      success: true,
      message: 'Task deleted successfully.',
      data: deletedTask
    });
  } catch (error) {
    console.error('deleteTask error:', error);
    request.log?.error(error);

    return reply.code(500).send({
      success: false,
      message: 'Failed to delete task.',
      error: error.message
    });
  }
}
