exports.up = async function (knex) {
  await knex.schema.createTable('task_dependencies', function (table) {
    table.uuid('task_id')
      .notNullable()
      .references('id')
      .inTable('tasks')
      .onDelete('CASCADE')
      .onUpdate('CASCADE');

    table.uuid('depends_on_task_id')
      .notNullable()
      .references('id')
      .inTable('tasks')
      .onDelete('CASCADE')
      .onUpdate('CASCADE');

    table.timestamp('created_at', { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());

    table.primary(['task_id', 'depends_on_task_id']);

    table.check(
      'task_id <> depends_on_task_id',
      [],
      'task_dependencies_no_self_reference'
    );

    table.index('depends_on_task_id');
  });
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('task_dependencies');
};
