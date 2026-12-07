import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretVoiceCommandLocally } from '../src/services/voiceAiService.js';

const sampleTasks = [
  {
    id: '11111111-1111-1111-1111-111111111111',
    title: 'Java assignment',
    description: 'Practice OOP concepts',
    status: 'pending',
    priority: 'medium',
    due_date: '2026-12-01T10:00:00.000Z',
    reminder_at: null
  },
  {
    id: '22222222-2222-2222-2222-222222222222',
    title: 'Project meeting',
    description: 'Weekly sync',
    status: 'pending',
    priority: 'high',
    due_date: '2026-12-02T15:00:00.000Z',
    reminder_at: null
  },
  {
    id: '33333333-3333-3333-3333-333333333333',
    title: 'Old shopping task',
    description: 'Groceries',
    status: 'pending',
    priority: 'low',
    due_date: null,
    reminder_at: null
  }
];

// Monday, 2026-11-30T08:00:00.000Z
const refDate = new Date('2026-11-30T08:00:00.000Z');

test('Voice AI Local NLP Parser Test Suite', async (t) => {
  await t.test('extracts create task with next Monday, 10 AM, high priority, and 1 day before reminder', () => {
    const res = interpretVoiceCommandLocally({
      transcript:
        'I need to submit my college assignment next Monday at 10 AM. Set it as high priority and remind me one day before.',
      tasks: sampleTasks,
      referenceDate: refDate
    });

    assert.equal(res.intent, 'create');
    assert.equal(res.task.title, 'Submit college assignment');
    assert.equal(res.task.dueDate, '2026-12-07');
    assert.equal(res.task.dueTime, '10:00');
    assert.equal(res.task.priority, 'high');
    assert.equal(res.task.reminderAt, '2026-12-06T10:00:00.000Z');
    assert.equal(res.task.reminderLabel, '1 day before');
  });

  await t.test('handles "Create a task to study Java tomorrow"', () => {
    const res = interpretVoiceCommandLocally({
      transcript: 'Create a task to study Java tomorrow',
      tasks: sampleTasks,
      referenceDate: refDate
    });

    assert.equal(res.intent, 'create');
    assert.equal(res.task.title, 'Study Java');
    assert.equal(res.task.dueDate, '2026-12-01');
  });

  await t.test('handles "Show my pending tasks"', () => {
    const res = interpretVoiceCommandLocally({
      transcript: 'Show my pending tasks',
      tasks: sampleTasks,
      referenceDate: refDate
    });

    assert.equal(res.intent, 'list');
    assert.equal(res.listFilter.status, 'pending');
  });

  await t.test('handles "What tasks are due today?"', () => {
    const res = interpretVoiceCommandLocally({
      transcript: 'What tasks are due today?',
      tasks: sampleTasks,
      referenceDate: refDate
    });

    assert.equal(res.intent, 'list');
    assert.equal(res.listFilter.dueFilter, 'today');
  });

  await t.test('handles "Mark Java assignment as completed"', () => {
    const res = interpretVoiceCommandLocally({
      transcript: 'Mark Java assignment as completed',
      tasks: sampleTasks,
      referenceDate: refDate
    });

    assert.equal(res.intent, 'update');
    assert.equal(res.targetTaskId, '11111111-1111-1111-1111-111111111111');
    assert.equal(res.task.status, 'completed');
  });

  await t.test('handles "Change my meeting deadline to Friday"', () => {
    const res = interpretVoiceCommandLocally({
      transcript: 'Change my meeting deadline to Friday',
      tasks: sampleTasks,
      referenceDate: refDate
    });

    assert.equal(res.intent, 'update');
    assert.equal(res.targetTaskId, '22222222-2222-2222-2222-222222222222');
    assert.equal(res.task.dueDate, '2026-12-04');
  });

  await t.test('handles "Delete my old shopping task" with confirmation required', () => {
    const res = interpretVoiceCommandLocally({
      transcript: 'Delete my old shopping task',
      tasks: sampleTasks,
      referenceDate: refDate
    });

    assert.equal(res.intent, 'delete');
    assert.equal(res.targetTaskId, '33333333-3333-3333-3333-333333333333');
    assert.equal(res.requiresConfirmation, true);
  });

  await t.test('handles "Remind me two hours before my meeting"', () => {
    const res = interpretVoiceCommandLocally({
      transcript: 'Remind me two hours before my meeting',
      tasks: sampleTasks,
      referenceDate: refDate
    });

    assert.equal(res.intent, 'remind');
    assert.equal(res.targetTaskId, '22222222-2222-2222-2222-222222222222');
    assert.equal(res.task.reminderAt, '2026-12-02T13:00:00.000Z');
    assert.equal(res.task.reminderLabel, '2 hours before');
  });

  await t.test('asks for clarification on unclear short input', () => {
    const res = interpretVoiceCommandLocally({
      transcript: 'uh',
      tasks: sampleTasks,
      referenceDate: refDate
    });

    assert.equal(res.intent, 'clarify');
    assert.equal(res.needsClarification, true);
  });
});
