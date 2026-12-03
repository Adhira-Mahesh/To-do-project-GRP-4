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
 *
 * Example:
 * A depends on B, B depends on C.
 * Adding C depends on A would create a cycle.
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
