exports.up = async function (knex) {
  const hasReminderAt = await knex.schema.hasColumn('tasks', 'reminder_at');
  const hasReminderSentAt = await knex.schema.hasColumn('tasks', 'reminder_sent_at');
  const hasCreatedVia = await knex.schema.hasColumn('tasks', 'created_via');

  await knex.schema.alterTable('tasks', function (table) {
    if (!hasReminderAt) {
      table.timestamp('reminder_at', { useTz: true }).nullable();
    }
    if (!hasReminderSentAt) {
      table.timestamp('reminder_sent_at', { useTz: true }).nullable();
    }
    if (!hasCreatedVia) {
      table.enu('created_via', ['manual', 'voice', 'ai'])
        .notNullable()
        .defaultTo('manual');
    }
  });

  const hasNotifications = await knex.schema.hasTable('notifications');
  if (!hasNotifications) {
    await knex.schema.createTable('notifications', function (table) {
      table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));

      table.uuid('user_id')
        .notNullable()
        .references('id')
        .inTable('users')
        .onDelete('CASCADE')
        .onUpdate('CASCADE');

      table.uuid('task_id')
        .nullable()
        .references('id')
        .inTable('tasks')
        .onDelete('CASCADE')
        .onUpdate('CASCADE');

      table.string('title', 255).notNullable();
      table.text('message').notNullable();
      table.timestamp('remind_at', { useTz: true }).notNullable();
      table.boolean('is_read').notNullable().defaultTo(false);

      table.timestamp('created_at', { useTz: true })
        .notNullable()
        .defaultTo(knex.fn.now());

      table.index(['user_id', 'is_read']);
    });
  }
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('notifications');

  await knex.schema.alterTable('tasks', function (table) {
    table.dropColumn('reminder_at');
    table.dropColumn('reminder_sent_at');
    table.dropColumn('created_via');
  });
};
