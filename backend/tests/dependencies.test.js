import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import jwt from '@fastify/jwt';
import taskRoutes from '../src/routes/taskRoutes.js';
import {
  addTaskDependencyRelation,
  removeTaskDependencyRelation,
  assertCanCompleteTask,
  hydrateTasksWithDependencies
} from '../src/services/taskDependency.service.js';

/**
 * Lightweight in-memory Knex-compatible mock for unit-testing dependency service rules
 * without requiring an external PostgreSQL connection.
 */
function createMockDb(initialTasks = [], initialDeps = []) {
  const state = {
    tasks: initialTasks.map((t) => ({ ...t })),
    task_dependencies: initialDeps.map((d) => ({ ...d }))
  };

  function makeQuery(tableExpr) {
    const [tableName, alias] = tableExpr.split(/\s+as\s+/i).map((s) => s.trim());
    const tableKey = alias || tableName;

    const ctx = {
      tableName,
      alias: tableKey,
      joins: [],
      filters: [],
      whereNotFilters: [],
      whereInFilters: [],
      selectedCols: null
    };

    const evaluateRows = () => {
      let rows = state[ctx.tableName].map((r) => ({
        [ctx.alias]: r,
        _base: { ...r }
      }));

      for (const j of ctx.joins) {
        const nextRows = [];
        const [leftAlias, leftCol] = j.left.split('.');
        const [rightAlias, rightCol] = j.right.split('.');
        for (const row of rows) {
          for (const candidate of state[j.tableName]) {
            const leftVal = leftAlias === j.alias ? candidate[leftCol] : row[leftAlias]?.[leftCol];
            const rightVal = rightAlias === j.alias ? candidate[rightCol] : row[rightAlias]?.[rightCol];
            if (leftVal === rightVal) {
              nextRows.push({
                ...row,
                [j.alias]: candidate
              });
            }
          }
        }
        rows = nextRows;
      }

      const resolveField = (row, col) => {
        if (col.includes('.')) {
          const [t, c] = col.split('.');
          return row[t]?.[c];
        }
        return row[ctx.alias]?.[col];
      };

      return rows.filter((row) => {
        for (const f of ctx.filters) {
          if (f.type === 'eq') {
            if (resolveField(row, f.col) !== f.val) return false;
          } else if (f.type === 'obj') {
            for (const [k, v] of Object.entries(f.obj)) {
              if (resolveField(row, k) !== v) return false;
            }
          }
        }
        for (const nf of ctx.whereNotFilters) {
          if (resolveField(row, nf.col) === nf.val) return false;
        }
        for (const wif of ctx.whereInFilters) {
          if (!wif.vals.includes(resolveField(row, wif.col))) return false;
        }
        return true;
      });
    };

    const projectRow = (row) => {
      if (!ctx.selectedCols) return { ...row._base };
      const out = {};
      for (const spec of ctx.selectedCols) {
        const asMatch = spec.match(/^(.+)\s+as\s+(.+)$/i);
        const src = asMatch ? asMatch[1].trim() : spec;
        const dest = asMatch ? asMatch[2].trim() : (src.includes('.') ? src.split('.')[1] : src);
        const [t, c] = src.includes('.') ? src.split('.') : [ctx.alias, src];
        out[dest] = row[t]?.[c];
      }
      return out;
    };

    const builder = {
      join(targetExpr, left, right) {
        const [jTable, jAlias] = targetExpr.split(/\s+as\s+/i).map((s) => s.trim());
        ctx.joins.push({ tableName: jTable, alias: jAlias || jTable, left, right });
        return builder;
      },
      select(...cols) {
        ctx.selectedCols = cols;
        return builder;
      },
      where(colOrObj, val) {
        if (typeof colOrObj === 'object') {
          ctx.filters.push({ type: 'obj', obj: colOrObj });
        } else {
          ctx.filters.push({ type: 'eq', col: colOrObj, val });
        }
        return builder;
      },
      whereNot(col, val) {
        ctx.whereNotFilters.push({ col, val });
        return builder;
      },
      whereIn(col, vals) {
        ctx.whereInFilters.push({ col, vals });
        return builder;
      },
      async first() {
        const rows = evaluateRows();
        return rows.length > 0 ? projectRow(rows[0]) : undefined;
      },
      async insert(rows) {
        const list = Array.isArray(rows) ? rows : [rows];
        state[ctx.tableName].push(...list.map((r) => ({ ...r })));
        return list;
      },
      async del() {
        const matches = new Set(evaluateRows().map((r) => r[ctx.alias]));
        const before = state[ctx.tableName].length;
        state[ctx.tableName] = state[ctx.tableName].filter((r) => !matches.has(r));
        return before - state[ctx.tableName].length;
      },
      then(resolve, reject) {
        try {
          const rows = evaluateRows().map(projectRow);
          resolve(rows);
        } catch (err) {
          reject(err);
        }
      }
    };

    return builder;
  }

  const dbFn = (tableExpr) => makeQuery(tableExpr);
  dbFn._state = state;
  return dbFn;
}

const USER_A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const USER_B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const TASK_1 = '11111111-1111-4111-8111-111111111111';
const TASK_2 = '22222222-2222-4222-8222-222222222222';
const TASK_3 = '33333333-3333-4333-8333-333333333333';
const TASK_OTHER_USER = '44444444-4444-4444-8444-444444444444';

test('Task Dependencies Route Auth & Schema Validation', async (t) => {
  const app = Fastify({ logger: false });
  await app.register(jwt, { secret: 'test-secret-for-validation' });
  app.decorate('authenticate', async (request, reply) => {
    try {
      await request.jwtVerify();
    } catch {
      return reply.code(401).send({
        success: false,
        message: 'Authentication required. Please log in.'
      });
    }
  });
  await app.register(taskRoutes, { prefix: '/api/tasks' });

  t.after(async () => {
    await app.close();
  });

  await t.test('POST /api/tasks/:id/dependencies rejects unauthenticated requests with 401', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/tasks/${TASK_1}/dependencies`,
      payload: { dependsOnTaskId: TASK_2 }
    });
    assert.equal(res.statusCode, 401);
  });

  await t.test('DELETE /api/tasks/:id/dependencies/:dependsOnId rejects unauthenticated requests with 401', async () => {
    const res = await app.inject({
      method: 'DELETE',
      url: `/api/tasks/${TASK_1}/dependencies/${TASK_2}`
    });
    assert.equal(res.statusCode, 401);
  });

  const token = app.jwt.sign({ sub: USER_A, email: 'a@example.com', role: 'user' });
  const headers = { authorization: `Bearer ${token}` };

  await t.test('POST /api/tasks/:id/dependencies rejects invalid task UUID with 400', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/tasks/not-a-uuid/dependencies',
      headers,
      payload: { dependsOnTaskId: TASK_2 }
    });
    assert.equal(res.statusCode, 400);
  });

  await t.test('POST /api/tasks/:id/dependencies rejects invalid request body with 400', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/tasks/${TASK_1}/dependencies`,
      headers,
      payload: {}
    });
    assert.equal(res.statusCode, 400);
  });

  await t.test('DELETE /api/tasks/:id/dependencies/:dependsOnId rejects invalid dependsOnId UUID with 400', async () => {
    const res = await app.inject({
      method: 'DELETE',
      url: `/api/tasks/${TASK_1}/dependencies/not-a-uuid`,
      headers
    });
    assert.equal(res.statusCode, 400);
  });
});

test('Task Dependencies Service Rules (Ownership, Cycles, Blocking, Removal)', async (t) => {
  const baseTasks = [
    { id: TASK_1, user_id: USER_A, title: 'Submit report', status: 'pending', priority: 'high' },
    { id: TASK_2, user_id: USER_A, title: 'Write report', status: 'pending', priority: 'medium' },
    { id: TASK_3, user_id: USER_A, title: 'Gather data', status: 'pending', priority: 'low' },
    { id: TASK_OTHER_USER, user_id: USER_B, title: 'Other user task', status: 'pending', priority: 'low' }
  ];

  await t.test('rejects self-dependency with 400', async () => {
    const mockDb = createMockDb(baseTasks);
    await assert.rejects(
      () => addTaskDependencyRelation(mockDb, USER_A, TASK_1, [TASK_1], { rejectDuplicate: true }),
      (err) => err.statusCode === 400 && /itself/i.test(err.message)
    );
  });

  await t.test('rejects adding dependency when task belongs to another user (404)', async () => {
    const mockDb = createMockDb(baseTasks);
    await assert.rejects(
      () => addTaskDependencyRelation(mockDb, USER_A, TASK_OTHER_USER, [TASK_2], { rejectDuplicate: true }),
      (err) => err.statusCode === 404
    );
  });

  await t.test('rejects adding dependency when prerequisite belongs to another user (404)', async () => {
    const mockDb = createMockDb(baseTasks);
    await assert.rejects(
      () => addTaskDependencyRelation(mockDb, USER_A, TASK_1, [TASK_OTHER_USER], { rejectDuplicate: true }),
      (err) => err.statusCode === 404
    );
  });

  await t.test('adds dependency, rejects duplicate (409), and detects multi-hop circular chains (400)', async () => {
    const mockDb = createMockDb(baseTasks);

    // Task 1 depends on Task 2
    await addTaskDependencyRelation(mockDb, USER_A, TASK_1, [TASK_2], { rejectDuplicate: true });
    // Task 2 depends on Task 3
    await addTaskDependencyRelation(mockDb, USER_A, TASK_2, [TASK_3], { rejectDuplicate: true });

    // Duplicate Task 1 -> Task 2
    await assert.rejects(
      () => addTaskDependencyRelation(mockDb, USER_A, TASK_1, [TASK_2], { rejectDuplicate: true }),
      (err) => err.statusCode === 409
    );

    // Circular: Task 3 -> Task 1 creates 1 -> 2 -> 3 -> 1
    await assert.rejects(
      () => addTaskDependencyRelation(mockDb, USER_A, TASK_3, [TASK_1], { rejectDuplicate: true }),
      (err) => err.statusCode === 400 && /circular/i.test(err.message)
    );
  });

  await t.test('hydrates dependencies and isBlocked, blocks completion (409), then unblocks when prerequisite completes', async () => {
    const mockDb = createMockDb(baseTasks);
    await addTaskDependencyRelation(mockDb, USER_A, TASK_1, [TASK_2], { rejectDuplicate: true });

    // Hydrate while Task 2 is pending
    let [hydratedTask1] = await hydrateTasksWithDependencies([mockDb._state.tasks[0]], mockDb);
    assert.equal(hydratedTask1.isBlocked, true);
    assert.equal(hydratedTask1.is_blocked, true);
    assert.equal(hydratedTask1.dependencies.length, 1);
    assert.equal(hydratedTask1.dependencies[0].id, TASK_2);
    assert.equal(hydratedTask1.dependencies[0].status, 'pending');

    // Attempt to complete Task 1 -> 409 Conflict
    await assert.rejects(
      () => assertCanCompleteTask(mockDb, TASK_1),
      (err) =>
        err.statusCode === 409 &&
        err.message === 'This task is blocked. Complete its dependency first.'
    );

    // Complete prerequisite Task 2
    mockDb._state.tasks[1].status = 'completed';

    // Re-hydrate -> isBlocked is now false
    [hydratedTask1] = await hydrateTasksWithDependencies([mockDb._state.tasks[0]], mockDb);
    assert.equal(hydratedTask1.isBlocked, false);
    assert.equal(hydratedTask1.is_blocked, false);

    // Completion check now passes
    await assertCanCompleteTask(mockDb, TASK_1);
  });

  await t.test('removes dependency and rejects removing non-existent dependency (404)', async () => {
    const mockDb = createMockDb(baseTasks);
    await addTaskDependencyRelation(mockDb, USER_A, TASK_1, [TASK_2], { rejectDuplicate: true });

    await removeTaskDependencyRelation(mockDb, USER_A, TASK_1, TASK_2);

    const [hydratedTask1] = await hydrateTasksWithDependencies([mockDb._state.tasks[0]], mockDb);
    assert.equal(hydratedTask1.dependencies.length, 0);
    assert.equal(hydratedTask1.isBlocked, false);

    await assert.rejects(
      () => removeTaskDependencyRelation(mockDb, USER_A, TASK_1, TASK_2),
      (err) => err.statusCode === 404
    );
  });
});
