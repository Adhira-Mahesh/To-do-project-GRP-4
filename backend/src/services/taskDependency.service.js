import db from '../database/knex.js';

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
  const incompletePrereqs = await trx('task_dependencies as td')
    .join('tasks as prereq', 'prereq.id', 'td.depends_on_task_id')
    .where('td.task_id', taskId)
    .whereNot('prereq.status', 'completed')
    .select('prereq.id', 'prereq.title');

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
