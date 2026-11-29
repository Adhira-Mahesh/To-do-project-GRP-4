
import { generateTaskBreakdown } from '../ai/taskBreakdownService.js';

export async function breakdownTask(request, reply) {
  try {
    const {
      task,
      userPreferences = {},
      taskContext = {},
      provider
    } = request.body || {};

    // Validate task input
    if (
      !task ||
      typeof task !== 'object' ||
      Array.isArray(task) ||
      typeof task.title !== 'string' ||
      !task.title.trim()
    ) {
      return reply.code(400).send({
        success: false,
        message: 'A valid task title is required.'
      });
    }

    // Validate optional configuration
    if (
      typeof userPreferences !== 'object' ||
      userPreferences === null ||
      Array.isArray(userPreferences) ||
      typeof taskContext !== 'object' ||
      taskContext === null ||
      Array.isArray(taskContext)
    ) {
      return reply.code(400).send({
        success: false,
        message: 'User preferences and task context must be objects.'
      });
    }

    if (
      provider !== undefined &&
      !['gemini', 'groq'].includes(provider)
    ) {
      return reply.code(400).send({
        success: false,
        message: 'Provider must be either gemini or groq.'
      });
    }

    const result = await generateTaskBreakdown({
      task,
      userPreferences,
      taskContext,
      provider
    });

    return reply.code(200).send({
      success: true,
      data: result
    });

  } catch (error) {
    request.log.error(error);

    return reply.code(502).send({
      success: false,
      message: 'Unable to generate task breakdown. Please try again.'
    });
  }
}
