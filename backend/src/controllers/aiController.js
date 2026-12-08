
import { generateTaskBreakdown } from '../ai/taskBreakdownService.js';
import { extractSmartTasks } from '../ai/smartTaskService.js';
import { generateAiResponse } from '../services/aiService.js';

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

/**
 * Extract structured tasks from a natural language prompt.
 * POST /api/ai/smart-task
 */
export async function smartCreateTasks(request, reply) {
  try {
    const {
      prompt,
      mode = 'gemini',
      timezone = 'UTC'
    } = request.body || {};

    if (typeof prompt !== 'string' || !prompt.trim()) {
      return reply.code(400).send({
        success: false,
        message: 'A natural language task prompt is required.'
      });
    }

    if (prompt.trim().length > 1000) {
      return reply.code(400).send({
        success: false,
        message: 'Task prompt must be 1000 characters or fewer.'
      });
    }

    if (!['gemini', 'groq', 'compare'].includes(mode)) {
      return reply.code(400).send({
        success: false,
        message: 'Mode must be gemini, groq, or compare.'
      });
    }

    const data = await extractSmartTasks({
      prompt: prompt.trim(),
      mode,
      timezone: typeof timezone === 'string' && timezone.trim() ? timezone.trim() : 'UTC'
    });

    return reply.code(200).send({
      success: true,
      data
    });
  } catch (error) {
    request.log.error(error);

    return reply.code(502).send({
      success: false,
      message: 'Unable to parse smart task prompt. Please try again.'
    });
  }
}

/**
 * Creates the POST /api/ai/generate route handler.
 *
 * @param {Function} [generateFn] - Injectable AI generation function for testing
 */
export function createGenerateAiHandler(generateFn = generateAiResponse) {
  return async function generateAi(request, reply) {
    const { prompt, provider } = request.body || {};
    const trimmedPrompt = typeof prompt === 'string' ? prompt.trim() : '';

    if (!trimmedPrompt) {
      return reply.code(400).send({
        statusCode: 400,
        error: 'Bad Request',
        message: 'Prompt cannot be empty.'
      });
    }

    const result = await generateFn(trimmedPrompt, provider);
    return reply.code(200).send(result);
  };
}
