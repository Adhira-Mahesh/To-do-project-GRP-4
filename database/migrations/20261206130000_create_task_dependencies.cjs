exports.up = async function (knex) {
  const exists = await knex.schema.hasTable('task_dependencies');
  if (exists) return;

  await knex.schema.createTable('task_dependencies', (table) => {
    table
      .uuid('task_id')
      .notNullable()
      .references('id')
      .inTable('tasks')
      .onDelete('CASCADE');
    table
      .uuid('depends_on_task_id')
      .notNullable()
      .references('id')
      .inTable('tasks')
      .onDelete('CASCADE');
    table.timestamp('created_at').defaultTo(knex.fn.now());
    table.primary(['task_id', 'depends_on_task_id']);
  });

  await knex.raw(
    'ALTER TABLE task_dependencies ADD CONSTRAINT chk_no_self_dependency CHECK (task_id <> depends_on_task_id)'
  );
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('task_dependencies');
};
