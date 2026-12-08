import db from './knex.js';

let ensured = false;
let ensurePromise = null;

/**
 * Ensure additive columns/tables needed for voice tasks and reminders exist
 * even if the user starts the server before manually running Knex migrations.
 */
export async function ensureVoiceAndReminderSchema() {
  if (ensured) {
    return true;
  }

  if (ensurePromise) {
    return ensurePromise;
  }

  ensurePromise = (async () => {
    await db.raw(`
      ALTER TABLE tasks
      ADD COLUMN IF NOT EXISTS reminder_at TIMESTAMPTZ NULL,
      ADD COLUMN IF NOT EXISTS reminder_sent_at TIMESTAMPTZ NULL,
      ADD COLUMN IF NOT EXISTS created_via VARCHAR(16) NOT NULL DEFAULT 'manual';
    `);

    await db.raw(`
      CREATE TABLE IF NOT EXISTS notifications (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
        task_id UUID NULL REFERENCES tasks(id) ON DELETE CASCADE ON UPDATE CASCADE,
        title VARCHAR(255) NOT NULL,
        message TEXT NOT NULL,
        remind_at TIMESTAMPTZ NOT NULL,
        is_read BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await db.raw(`
      CREATE INDEX IF NOT EXISTS notifications_user_read_idx
      ON notifications (user_id, is_read);
    `);

    await db.raw(`
      CREATE TABLE IF NOT EXISTS task_dependencies (
        task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE ON UPDATE CASCADE,
        depends_on_task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE ON UPDATE CASCADE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (task_id, depends_on_task_id),
        CONSTRAINT task_dependencies_no_self_reference CHECK (task_id <> depends_on_task_id)
      );
    `);

    await db.raw(`
      CREATE INDEX IF NOT EXISTS task_dependencies_depends_on_idx
      ON task_dependencies (depends_on_task_id);
    `);

    ensured = true;
    return true;
  })().catch((error) => {
    ensurePromise = null;
    throw error;
  });

  return ensurePromise;
}
