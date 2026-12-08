import db from '../database/knex.js';
import {
  transcribeAudioBuffer,
  interpretVoiceCommand
} from '../services/voiceAiService.js';

function isTaskDueForFilter(task, dueFilter, refDate) {
  if (!dueFilter) return true;
  if (!task.due_date) return false;

  const taskYmd = new Date(task.due_date).toISOString().slice(0, 10);
  const todayYmd = refDate.toISOString().slice(0, 10);

  if (dueFilter === 'today') {
    return taskYmd === todayYmd;
  }

  if (dueFilter === 'tomorrow') {
    const tomorrow = new Date(refDate.getTime() + 24 * 60 * 60 * 1000);
    return taskYmd === tomorrow.toISOString().slice(0, 10);
  }

  if (dueFilter === 'week') {
    const weekEnd = new Date(refDate.getTime() + 7 * 24 * 60 * 60 * 1000);
    const weekEndYmd = weekEnd.toISOString().slice(0, 10);
    return taskYmd >= todayYmd && taskYmd <= weekEndYmd;
  }

  if (dueFilter === 'overdue') {
    return task.status === 'pending' && taskYmd < todayYmd;
  }

  return true;
}

/**
 * POST /api/voice/transcribe
 * Accepts raw audio/* buffer or JSON { audioBase64, mimeType, fileName, language }.
 */
export async function transcribeVoice(request, reply) {
  try {
    let buffer = null;
    let mimeType = 'audio/webm';
    let fileName = 'recording.webm';
    let language = request.query?.language;
    let provider = request.query?.provider || 'gemini';

    if (Buffer.isBuffer(request.body)) {
      buffer = request.body;
      mimeType = request.headers['content-type'] || 'audio/webm';
    } else if (request.body && typeof request.body.audioBase64 === 'string') {
      const rawBase64 = request.body.audioBase64.replace(/^data:[^;]+;base64,/, '');
      buffer = Buffer.from(rawBase64, 'base64');
      mimeType = request.body.mimeType || mimeType;
      fileName = request.body.fileName || fileName;
      language = request.body.language || language;
      provider = request.body.provider || provider;
    }

    if (!buffer || buffer.length === 0) {
      return reply.code(400).send({
        success: false,
        message: 'Audio payload is required.'
      });
    }

    const result = await transcribeAudioBuffer({
      buffer,
      mimeType,
      fileName,
      language,
      provider
    });

    return reply.code(200).send({
      success: true,
      ...result
    });
  } catch (error) {
    request.log.error(error);
    const statusCode = error.statusCode || 500;
    return reply.code(statusCode).send({
      success: false,
      code: error.code || 'TRANSCRIPTION_FAILED',
      message: error.message || 'Audio transcription failed.'
    });
  }
}

/**
 * POST /api/voice/interpret
 * Converts natural speech transcript into structured task intent & data.
 */
export async function interpretVoice(request, reply) {
  try {
    const {
      transcript,
      language = 'en',
      timezone = 'UTC',
      referenceDate,
      provider = 'gemini'
    } = request.body || {};

    if (typeof transcript !== 'string' || !transcript.trim()) {
      return reply.code(400).send({
        success: false,
        message: 'Transcript text is required.'
      });
    }

    const userTasks = await db('tasks')
      .where({ user_id: request.user.sub })
      .orderBy('created_at', 'desc')
      .limit(100);

    const refDate = referenceDate ? new Date(referenceDate) : new Date();
    const validRefDate = Number.isNaN(refDate.getTime()) ? new Date() : refDate;

    const interpretation = await interpretVoiceCommand({
      transcript: transcript.trim(),
      tasks: userTasks,
      language,
      timezone,
      referenceDate: validRefDate,
      provider
    });

    let matchedTasks = [];
    if (interpretation.intent === 'list') {
      const { status, priority, dueFilter, search } = interpretation.listFilter || {};
      matchedTasks = userTasks.filter((task) => {
        if (status && task.status !== status) return false;
        if (priority && task.priority !== priority) return false;
        if (dueFilter && !isTaskDueForFilter(task, dueFilter, validRefDate)) return false;
        if (search) {
          const term = search.toLowerCase();
          const inTitle = (task.title || '').toLowerCase().includes(term);
          const inDesc = (task.description || '').toLowerCase().includes(term);
          if (!inTitle && !inDesc) return false;
        }
        return true;
      });
    }

    return reply.code(200).send({
      success: true,
      data: {
        ...interpretation,
        transcript: transcript.trim(),
        matchedTasks
      }
    });
  } catch (error) {
    request.log.error(error);
    return reply.code(500).send({
      success: false,
      message: 'Unable to interpret voice command.'
    });
  }
}
