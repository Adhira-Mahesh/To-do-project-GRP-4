import db from '../database/knex.js';

/**
 * Get unfinished prerequisite tasks for a task.
 */
export async function getBlockingDependencies(taskId, trx = db) {
  return trx('task_dependencies as dependencies')
    .join(
      'tasks as prerequisite',
      'dependencies.depends_on_task_id',
      'prerequisite.id'
    )
    .select(
      'prerequisite.id',
      'prerequisite.title',
      'prerequisite.status'
    )
    .where('dependencies.task_id', taskId)
    .whereNot('prerequisite.status', 'completed');
}

/**
 * Calculate whether a task is Blocked or Ready.
 */
export async function getTaskDependencyStatus(taskId, trx = db) {
  const blockedBy = await getBlockingDependencies(taskId, trx);

  return {
    dependency_status: blockedBy.length > 0 ? 'blocked' : 'ready',
    is_blocked: blockedBy.length > 0,
    blocked_by: blockedBy
  };
}

/**
 * Check whether adding a dependency would create a circular chain.
 */
export async function wouldCreateCircularDependency(
  taskId,
  dependsOnTaskId,
  trx = db
) {
  if (taskId === dependsOnTaskId) {
    return true;
  }

  const result = await trx.raw(
    `
      WITH RECURSIVE dependency_chain(id) AS (
        SELECT ?::uuid

        UNION

        SELECT dependencies.depends_on_task_id
        FROM task_dependencies AS dependencies
        INNER JOIN dependency_chain
          ON dependencies.task_id = dependency_chain.id
      )
      SELECT EXISTS (
        SELECT 1
        FROM dependency_chain
        WHERE id = ?::uuid
      ) AS creates_cycle
    `,
    [dependsOnTaskId, taskId]
  );

  return result.rows[0].creates_cycle;
}

export async function validateAndReplaceDependencies(trx, userId, taskId, dependsOnIds = []) {
  const uniqueIds = [...new Set((dependsOnIds || []).filter(Boolean))];

  if (uniqueIds.includes(taskId)) {
    const err = new Error('A task cannot depend on itself.');
    err.statusCode = 400;
    throw err;
  }

  if (uniqueIds.length > 0) {
    const ownedTasks = await trx('tasks')
      .select('id')
      .where('user_id', userId)
      .whereIn('id', uniqueIds);

    if (ownedTasks.length !== uniqueIds.length) {
      const err = new Error('One or more selected prerequisite tasks do not exist.');
      err.statusCode = 400;
      throw err;
    }

    const existingEdges = await trx('task_dependencies as td')
      .join('tasks as t', 't.id', 'td.task_id')
      .where('t.user_id', userId)
      .whereNot('td.task_id', taskId)
      .select('td.task_id', 'td.depends_on_task_id');

    const adjacency = new Map();
    for (const edge of existingEdges) {
      if (!adjacency.has(edge.task_id)) adjacency.set(edge.task_id, []);
      adjacency.get(edge.task_id).push(edge.depends_on_task_id);
    }
    adjacency.set(taskId, uniqueIds);

    const visited = new Set();
    const stack = [...uniqueIds];
    while (stack.length > 0) {
      const current = stack.pop();
      if (current === taskId) {
        const err = new Error('Circular dependency detected between tasks.');
        err.statusCode = 400;
        throw err;
      }
      if (!visited.has(current)) {
        visited.add(current);
        for (const next of adjacency.get(current) || []) {
          stack.push(next);
        }
      }
    }
  }

  await trx('task_dependencies').where('task_id', taskId).del();

  if (uniqueIds.length > 0) {
    await trx('task_dependencies').insert(
      uniqueIds.map((depId) => ({
        task_id: taskId,
        depends_on_task_id: depId
      }))
    );
  }
}

export async function assertCanCompleteTask(trx, taskId) {
  const incompletePrereqs = await getBlockingDependencies(taskId, trx);

  if (incompletePrereqs.length > 0) {
    const names = incompletePrereqs.map((t) => t.title).join(', ');
    const err = new Error(`Cannot complete task while waiting on: ${names}`);
    err.statusCode = 400;
    throw err;
  }
}

export async function hydrateTasksWithDependencies(tasks) {
  if (!tasks || tasks.length === 0) return [];

  const taskIds = tasks.map((t) => t.id);

  const depsRows = await db('task_dependencies as td')
    .join('tasks as prereq', 'prereq.id', 'td.depends_on_task_id')
    .whereIn('td.task_id', taskIds)
    .select(
      'td.task_id',
      'prereq.id',
      'prereq.title',
      'prereq.status',
      'prereq.priority'
    );

  const waitingRows = await db('task_dependencies as td')
    .join('tasks as downstream', 'downstream.id', 'td.task_id')
    .whereIn('td.depends_on_task_id', taskIds)
    .select(
      'td.depends_on_task_id as blocker_id',
      'downstream.id',
      'downstream.title',
      'downstream.status',
      'downstream.priority'
    );

  const depsByTask = new Map();
  for (const row of depsRows) {
    if (!depsByTask.has(row.task_id)) depsByTask.set(row.task_id, []);
    depsByTask.get(row.task_id).push({
      id: row.id,
      title: row.title,
      status: row.status,
      priority: row.priority
    });
  }

  const waitingByTask = new Map();
  for (const row of waitingRows) {
    if (!waitingByTask.has(row.blocker_id)) waitingByTask.set(row.blocker_id, []);
    waitingByTask.get(row.blocker_id).push({
      id: row.id,
      title: row.title,
      status: row.status,
      priority: row.priority
    });
  }

  return tasks.map((task) => {
    const dependencies = depsByTask.get(task.id) || [];
    const dependents = waitingByTask.get(task.id) || [];
    const is_blocked =
      task.status !== 'completed' &&
      dependencies.some((dep) => dep.status !== 'completed');

    return {
      ...task,
      dependencies,
      dependents,
      is_blocked
    };
  });
}
