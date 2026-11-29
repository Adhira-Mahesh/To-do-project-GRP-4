import db from '../database/knex.js';
import { ensureVoiceAndReminderSchema } from '../database/ensureSchema.js';

/**
 * Check PostgreSQL for due task reminders and persist notifications
 * even when the user's browser is closed.
 */
export async function processDueReminders(logger = console) {
  try {
    await ensureVoiceAndReminderSchema();

    const triggered = await db.transaction(async (trx) => {
      const dueTasks = await trx('tasks')
        .select('id', 'user_id', 'title', 'due_date', 'reminder_at')
        .where({ status: 'pending' })
        .whereNotNull('reminder_at')
        .whereNull('reminder_sent_at')
        .where('reminder_at', '<=', trx.fn.now())
        .forUpdate()
        .skipLocked()
        .limit(50);

      if (dueTasks.length === 0) {
        return 0;
      }

      const notificationRows = dueTasks.map((task) => ({
        user_id: task.user_id,
        task_id: task.id,
        title: `Reminder: ${task.title}`,
        message: task.due_date
          ? `Upcoming task "${task.title}" (due ${new Date(task.due_date).toLocaleString('en-US', { timeZone: 'UTC' })} UTC).`
          : `Reminder for your pending task "${task.title}".`,
        remind_at: task.reminder_at,
        is_read: false
      }));

      await trx('notifications').insert(notificationRows);

      await trx('tasks')
        .whereIn('id', dueTasks.map((task) => task.id))
        .update({ reminder_sent_at: trx.fn.now() });

      return dueTasks.length;
    });

    if (triggered > 0 && logger?.info) {
      logger.info(`Processed ${triggered} due task reminder(s).`);
    }

    return triggered;
  } catch (error) {
    if (logger?.error) {
      logger.error({ err: error }, 'Reminder scheduler check failed');
    }
    return 0;
  }
}

/**
 * Start the database-backed reminder background interval.
 */
export function startReminderScheduler({ logger = console, intervalMs = 30000 } = {}) {
  void processDueReminders(logger);

  const timer = setInterval(() => {
    void processDueReminders(logger);
  }, intervalMs);

  if (typeof timer.unref === 'function') {
    timer.unref();
  }

  return () => clearInterval(timer);
}
