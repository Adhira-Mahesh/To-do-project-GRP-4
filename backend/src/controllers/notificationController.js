import db from '../database/knex.js';

/**
 * GET /api/notifications
 * Returns recent reminder notifications and upcoming scheduled reminders for the user.
 */
export async function getNotifications(request, reply) {
  try {
    const userId = request.user.sub;

    const [notifications, upcomingReminders] = await Promise.all([
      db('notifications')
        .where({ user_id: userId })
        .orderBy('created_at', 'desc')
        .limit(30),
      db('tasks')
        .select('id', 'title', 'priority', 'due_date', 'reminder_at')
        .where({ user_id: userId, status: 'pending' })
        .whereNotNull('reminder_at')
        .whereNull('reminder_sent_at')
        .orderBy('reminder_at', 'asc')
        .limit(15)
    ]);

    const unreadCount = notifications.filter((item) => !item.is_read).length;

    return reply.code(200).send({
      success: true,
      unreadCount,
      data: notifications,
      upcomingReminders
    });
  } catch (error) {
    request.log.error(error);
    return reply.code(500).send({
      success: false,
      message: 'Unable to load notifications.'
    });
  }
}

/**
 * PATCH /api/notifications/:id/read
 */
export async function markNotificationRead(request, reply) {
  try {
    const { id } = request.params;
    const [updated] = await db('notifications')
      .where({ id, user_id: request.user.sub })
      .update({ is_read: true })
      .returning('*');

    if (!updated) {
      return reply.code(404).send({
        success: false,
        message: 'Notification not found.'
      });
    }

    return reply.code(200).send({
      success: true,
      data: updated
    });
  } catch (error) {
    request.log.error(error);
    return reply.code(500).send({
      success: false,
      message: 'Unable to mark notification as read.'
    });
  }
}

/**
 * PATCH /api/notifications/read-all
 */
export async function markAllNotificationsRead(request, reply) {
  try {
    await db('notifications')
      .where({ user_id: request.user.sub, is_read: false })
      .update({ is_read: true });

    return reply.code(200).send({
      success: true,
      message: 'All notifications marked as read.'
    });
  } catch (error) {
    request.log.error(error);
    return reply.code(500).send({
      success: false,
      message: 'Unable to update notifications.'
    });
  }
}
