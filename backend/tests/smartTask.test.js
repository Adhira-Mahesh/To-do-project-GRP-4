import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeParsedSmartTasks } from '../src/ai/smartTaskService.js';

test('normalizeParsedSmartTasks normalizes priority, status, and due_date to DB enums', () => {
  const tasks = normalizeParsedSmartTasks({
    tasks: [
      {
        title: 'Submit internship report',
        description: 'Upload PDF',
        priority: 'Urgent',
        dueDate: '2026-12-06',
        status: 'Pending'
      },
      {
        title: 'Archive emails',
        description: '',
        priority: 'LOW',
        due_date: null,
        status: 'completed'
      },
      {
        title: '   '
      }
    ]
  });

  assert.equal(tasks.length, 2);
  assert.deepEqual(tasks[0], {
    title: 'Submit internship report',
    description: 'Upload PDF',
    priority: 'high',
    due_date: '2026-12-06T00:00:00.000Z',
    status: 'pending'
  });
  assert.deepEqual(tasks[1], {
    title: 'Archive emails',
    description: '',
    priority: 'low',
    due_date: null,
    status: 'completed'
  });
});
