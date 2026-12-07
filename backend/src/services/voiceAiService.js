/**
 * Voice-Based AI Task Assistant Service
 *
 * Supports:
 * 1. Speech-to-Text via OpenAI Audio Transcriptions API (when OPENAI_API_KEY is configured).
 * 2. Schema-constrained Intent Recognition & Task Extraction via OpenAI Chat Completions,
 *    with a deterministic local NLP fallback so the assistant works even without an API key.
 */

const DAY_NAMES = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday'
];

const NUMBER_WORDS = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  fifteen: 15,
  thirty: 30
};

const VOICE_ACTION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'intent',
    'assistantMessage',
    'needsClarification',
    'clarificationQuestion',
    'targetTaskId',
    'targetTaskTitle',
    'requiresConfirmation',
    'task',
    'listFilter'
  ],
  properties: {
    intent: {
      type: 'string',
      enum: ['create', 'list', 'update', 'delete', 'remind', 'clarify']
    },
    assistantMessage: { type: 'string' },
    needsClarification: { type: 'boolean' },
    clarificationQuestion: { type: ['string', 'null'] },
    targetTaskId: { type: ['string', 'null'] },
    targetTaskTitle: { type: ['string', 'null'] },
    requiresConfirmation: { type: 'boolean' },
    task: {
      type: 'object',
      additionalProperties: false,
      required: [
        'title',
        'description',
        'dueDate',
        'dueTime',
        'priority',
        'status',
        'reminderAt',
        'reminderLabel'
      ],
      properties: {
        title: { type: ['string', 'null'] },
        description: { type: ['string', 'null'] },
        dueDate: { type: ['string', 'null'] },
        dueTime: { type: ['string', 'null'] },
        priority: {
          type: ['string', 'null'],
          enum: ['low', 'medium', 'high', null]
        },
        status: {
          type: ['string', 'null'],
          enum: ['pending', 'completed', null]
        },
        reminderAt: { type: ['string', 'null'] },
        reminderLabel: { type: ['string', 'null'] }
      }
    },
    listFilter: {
      type: 'object',
      additionalProperties: false,
      required: ['status', 'priority', 'dueFilter', 'search'],
      properties: {
        status: {
          type: ['string', 'null'],
          enum: ['pending', 'completed', null]
        },
        priority: {
          type: ['string', 'null'],
          enum: ['low', 'medium', 'high', null]
        },
        dueFilter: {
          type: ['string', 'null'],
          enum: ['today', 'tomorrow', 'week', 'overdue', null]
        },
        search: { type: ['string', 'null'] }
      }
    }
  }
};

function formatDateYmd(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseNumberToken(token) {
  if (!token) return null;
  const cleaned = token.toLowerCase().trim();
  if (/^\d+$/.test(cleaned)) {
    return Number(cleaned);
  }
  return NUMBER_WORDS[cleaned] ?? null;
}

function combineDateAndTimeIso(dateYmd, timeHm) {
  if (!dateYmd) return null;
  const [y, m, d] = dateYmd.split('-').map(Number);
  const [hh, mm] = (timeHm || '09:00').split(':').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, hh || 0, mm || 0, 0, 0));
  return dt.toISOString();
}

function addDays(baseDate, days) {
  const next = new Date(baseDate.getTime());
  next.setDate(next.getDate() + days);
  return next;
}

function resolveRelativeDate(text, refDate) {
  const lower = text.toLowerCase();

  const isoMatch = lower.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch) {
    return isoMatch[1];
  }

  if (/\b(day after tomorrow|परसों|परवा)\b/i.test(lower)) {
    return formatDateYmd(addDays(refDate, 2));
  }

  if (/\b(tomorrow|kal|कल|उद्या)\b/i.test(lower)) {
    return formatDateYmd(addDays(refDate, 1));
  }

  if (/\b(today|aaj|आज)\b/i.test(lower)) {
    return formatDateYmd(refDate);
  }

  if (/\bnext week\b/i.test(lower)) {
    return formatDateYmd(addDays(refDate, 7));
  }

  const weekdayMatch = lower.match(
    /\b(next|this)?\s*(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/
  );
  if (weekdayMatch) {
    const qualifier = weekdayMatch[1];
    const targetDay = DAY_NAMES.indexOf(weekdayMatch[2]);
    const currentDay = refDate.getDay();
    let diff = (targetDay - currentDay + 7) % 7;

    if (qualifier === 'next') {
      // "next Monday" means the Monday of next week if already past or today, or at least +7 when diff === 0
      diff = diff === 0 ? 7 : diff;
      if (currentDay < targetDay && targetDay - currentDay < 7 && currentDay !== 0) {
        // Keep upcoming weekday within next 7 days when spoken earlier in the week, or +7 if today
      }
    } else if (diff === 0) {
      diff = 7;
    }

    return formatDateYmd(addDays(refDate, diff));
  }

  return null;
}

function extractTime(text) {
  const lower = text.toLowerCase();

  // Matches "10 am", "10:30 pm", "10:00", "at 9"
  const amPmMatch = lower.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/);
  if (amPmMatch) {
    let hour = Number(amPmMatch[1]);
    const minute = Number(amPmMatch[2] || 0);
    const meridiem = amPmMatch[3];
    if (hour >= 1 && hour <= 12 && minute >= 0 && minute < 60) {
      if (meridiem === 'pm' && hour < 12) hour += 12;
      if (meridiem === 'am' && hour === 12) hour = 0;
      return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    }
  }

  const militaryMatch = lower.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (militaryMatch) {
    return `${String(Number(militaryMatch[1])).padStart(2, '0')}:${militaryMatch[2]}`;
  }

  if (/\bmorning\b/.test(lower)) return '09:00';
  if (/\bafternoon\b/.test(lower)) return '14:00';
  if (/\bevening\b/.test(lower)) return '18:00';
  if (/\bnight\b/.test(lower)) return '20:00';

  return null;
}

function extractPriority(text) {
  const lower = text.toLowerCase();
  if (/\b(high priority|urgent|asap|critical|important|high|उच्च|तातडीचे)\b/i.test(lower)) {
    return 'high';
  }
  if (/\b(low priority|low|minor|whenever|कमी)\b/i.test(lower)) {
    return 'low';
  }
  if (/\b(medium priority|normal priority|medium|moderate|मध्यम)\b/i.test(lower)) {
    return 'medium';
  }
  return null;
}

function extractReminderOffset(text, dueDateIso, refDate) {
  const lower = text.toLowerCase();
  const offsetMatch = lower.match(
    /remind(?:\s+me)?\s+(?:in\s+)?(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|thirty)\s+(minute|minutes|min|hour|hours|hr|hrs|day|days|week|weeks)\s+(before|prior|earlier)/i
  );

  if (offsetMatch) {
    const qty = parseNumberToken(offsetMatch[1]) || 1;
    const unit = offsetMatch[2].toLowerCase();
    let msOffset = 0;
    let labelUnit = unit;

    if (unit.startsWith('min')) {
      msOffset = qty * 60 * 1000;
      labelUnit = qty === 1 ? 'minute' : 'minutes';
    } else if (unit.startsWith('h')) {
      msOffset = qty * 60 * 60 * 1000;
      labelUnit = qty === 1 ? 'hour' : 'hours';
    } else if (unit.startsWith('day')) {
      msOffset = qty * 24 * 60 * 60 * 1000;
      labelUnit = qty === 1 ? 'day' : 'days';
    } else if (unit.startsWith('week')) {
      msOffset = qty * 7 * 24 * 60 * 60 * 1000;
      labelUnit = qty === 1 ? 'week' : 'weeks';
    }

    const baseTime = dueDateIso ? new Date(dueDateIso) : addDays(refDate, 1);
    const remindDate = new Date(baseTime.getTime() - msOffset);
    return {
      reminderAt: remindDate.toISOString(),
      reminderLabel: `${qty} ${labelUnit} before`
    };
  }

  // Fallback for "remind me <relative date/time>" when not already captured
  if (/\bremind\b/i.test(lower)) {
    const reminderClauseMatch = lower.match(/remind(?:\s+me)?\s+(?:at|on)?\s*(.+)$/i);
    if (reminderClauseMatch) {
      const clause = reminderClauseMatch[1];
      const rDate = resolveRelativeDate(clause, refDate);
      const rTime = extractTime(clause);
      if (rDate || rTime) {
        const ymd = rDate || formatDateYmd(refDate);
        return {
          reminderAt: combineDateAndTimeIso(ymd, rTime || '09:00'),
          reminderLabel: `On ${ymd}${rTime ? ` at ${rTime}` : ''}`
        };
      }
    }
  }

  return { reminderAt: null, reminderLabel: null };
}

function findMatchingTask(text, tasks) {
  if (!Array.isArray(tasks) || tasks.length === 0) return null;

  const stopWords = new Set([
    'my', 'the', 'a', 'an', 'task', 'tasks', 'as', 'to', 'for', 'of', 'on',
    'in', 'is', 'mark', 'set', 'change', 'update', 'complete', 'completed',
    'done', 'pending', 'delete', 'remove', 'cancel', 'old', 'deadline', 'due',
    'date', 'priority', 'high', 'medium', 'low', 'remind', 'me', 'before',
    'hours', 'hour', 'days', 'day', 'minutes', 'minute', 'one', 'two', 'three',
    'sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday',
    'today', 'tomorrow'
  ]);

  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 1 && !stopWords.has(token));

  let bestTask = null;
  let bestScore = 0;

  for (const task of tasks) {
    const titleLower = (task.title || '').toLowerCase();
    const descLower = (task.description || '').toLowerCase();

    if (text.toLowerCase().includes(titleLower) && titleLower.length >= 3) {
      return task;
    }

    let score = 0;
    for (const token of tokens) {
      if (titleLower.includes(token)) score += 3;
      else if (descLower.includes(token)) score += 1;
    }

    if (score > bestScore) {
      bestScore = score;
      bestTask = task;
    }
  }

  return bestScore > 0 ? bestTask : null;
}

function buildCleanTitle(transcript) {
  let text = transcript.trim();

  // Keep only primary clause before secondary instructions
  text = text.replace(/\b(set it as|make it|with)\s+(high|medium|low)\s+priority\b.*$/i, '');
  text = text.replace(/\bremind me\b.*$/i, '');
  text = text.replace(
    /^(please\s+)?(can you\s+)?(create|add|make|schedule|set up)\s+(a\s+)?(new\s+)?(task|todo|reminder)\s*(to|for|called|titled)?\s+/i,
    ''
  );
  text = text.replace(/^(i\s+need\s+to|i\s+have\s+to|i\s+want\s+to|need\s+to|have\s+to|must)\s+/i, '');
  text = text.replace(/^remind\s+me\s+to\s+/i, '');

  // Strip trailing date/time/priority fragments from title
  text = text.replace(
    /\b(on|by|at|for)?\s*(today|tomorrow|day after tomorrow|next week|(?:this|next)\s+(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)|\d{4}-\d{2}-\d{2})\b.*$/i,
    ''
  );
  text = text.replace(/\b(at\s+)?\d{1,2}(:\d{2})?\s*(am|pm)\b.*$/i, '');
  text = text.replace(/\b(high|medium|low)\s+priority\b/gi, '');
  text = text.replace(/[.,;!?]+$/g, '').trim();

  // Trim possessive "my " at start of action ("submit my college assignment" -> "Submit college assignment")
  text = text.replace(/^([a-z]+)\s+my\s+/i, '$1 ');

  if (!text) {
    text = transcript.trim().slice(0, 120);
  }

  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Deterministic NLP fallback parser for English + common Hindi/Marathi keywords.
 */
export function interpretVoiceCommandLocally({
  transcript,
  tasks = [],
  referenceDate = new Date()
}) {
  const raw = (transcript || '').trim();
  const refDate = referenceDate instanceof Date ? referenceDate : new Date(referenceDate);

  if (raw.length < 3) {
    return {
      intent: 'clarify',
      assistantMessage: 'I could not catch that clearly. Please repeat your task or command.',
      needsClarification: true,
      clarificationQuestion: 'Could you please repeat your voice command?',
      targetTaskId: null,
      targetTaskTitle: null,
      requiresConfirmation: false,
      task: {
        title: null,
        description: null,
        dueDate: null,
        dueTime: null,
        priority: null,
        status: null,
        reminderAt: null,
        reminderLabel: null
      },
      listFilter: {
        status: null,
        priority: null,
        dueFilter: null,
        search: null
      },
      provider: 'local-fallback'
    };
  }

  const lower = raw.toLowerCase();

  // 1. LIST / QUERY INTENTS
  if (
    /^(show|list|view|get|find|what|which)\b/i.test(lower) ||
    /\b(show me|my pending tasks|my completed tasks|due today|due tomorrow|tasks are due|दिखाओ|दाखवा)\b/i.test(lower)
  ) {
    const status = /\b(completed|done|finished|पूर्ण)\b/i.test(lower)
      ? 'completed'
      : /\b(pending|incomplete|open|todo|remaining|बाकी)\b/i.test(lower)
        ? 'pending'
        : null;
    const priority = extractPriority(lower);
    const dueFilter = /\btoday\b/i.test(lower)
      ? 'today'
      : /\btomorrow\b/i.test(lower)
        ? 'tomorrow'
        : /\b(this week|week)\b/i.test(lower)
          ? 'week'
          : /\boverdue\b/i.test(lower)
            ? 'overdue'
            : null;

    return {
      intent: 'list',
      assistantMessage: 'Here are the matching tasks from your workspace.',
      needsClarification: false,
      clarificationQuestion: null,
      targetTaskId: null,
      targetTaskTitle: null,
      requiresConfirmation: false,
      task: {
        title: null,
        description: null,
        dueDate: null,
        dueTime: null,
        priority: null,
        status: null,
        reminderAt: null,
        reminderLabel: null
      },
      listFilter: {
        status,
        priority,
        dueFilter,
        search: null
      },
      provider: 'local-fallback'
    };
  }

  // 2. DELETE INTENT
  if (/\b(delete|remove|trash|discard|cancel|हटाओ|काढा)\b/i.test(lower)) {
    const matched = findMatchingTask(raw, tasks);
    if (!matched) {
      return {
        intent: 'clarify',
        assistantMessage: 'I could not find which task you want to delete. Please name the task.',
        needsClarification: true,
        clarificationQuestion: 'Which task would you like to delete?',
        targetTaskId: null,
        targetTaskTitle: null,
        requiresConfirmation: true,
        task: {
          title: null,
          description: null,
          dueDate: null,
          dueTime: null,
          priority: null,
          status: null,
          reminderAt: null,
          reminderLabel: null
        },
        listFilter: { status: null, priority: null, dueFilter: null, search: null },
        provider: 'local-fallback'
      };
    }

    return {
      intent: 'delete',
      assistantMessage: `Please confirm if you want to delete "${matched.title}".`,
      needsClarification: false,
      clarificationQuestion: null,
      targetTaskId: matched.id,
      targetTaskTitle: matched.title,
      requiresConfirmation: true,
      task: {
        title: matched.title,
        description: matched.description || null,
        dueDate: matched.due_date ? matched.due_date.slice(0, 10) : null,
        dueTime: null,
        priority: matched.priority,
        status: matched.status,
        reminderAt: matched.reminder_at || null,
        reminderLabel: null
      },
      listFilter: { status: null, priority: null, dueFilter: null, search: null },
      provider: 'local-fallback'
    };
  }

  // 3. UPDATE / COMPLETE INTENT
  if (
    /\b(mark|complete|completed|finish|finished|reopen|change|update|move|reschedule|postpone|set .* priority)\b/i.test(lower) &&
    !/\b(create|add|new task|i need to|i have to)\b/i.test(lower)
  ) {
    const matched = findMatchingTask(raw, tasks);
    if (matched) {
      const nextStatus = /\b(completed|complete|done|finished)\b/i.test(lower)
        ? 'completed'
        : /\b(pending|reopen|incomplete)\b/i.test(lower)
          ? 'pending'
          : null;
      const nextDueDate = resolveRelativeDate(raw, refDate);
      const nextDueTime = extractTime(raw);
      const nextPriority = extractPriority(raw);
      const baseDueIso = nextDueDate
        ? combineDateAndTimeIso(nextDueDate, nextDueTime || '09:00')
        : matched.due_date;
      const { reminderAt, reminderLabel } = extractReminderOffset(raw, baseDueIso, refDate);

      return {
        intent: 'update',
        assistantMessage: `Ready to update "${matched.title}". Review and confirm below.`,
        needsClarification: false,
        clarificationQuestion: null,
        targetTaskId: matched.id,
        targetTaskTitle: matched.title,
        requiresConfirmation: true,
        task: {
          title: matched.title,
          description: matched.description || null,
          dueDate: nextDueDate || (matched.due_date ? matched.due_date.slice(0, 10) : null),
          dueTime: nextDueTime,
          priority: nextPriority || matched.priority,
          status: nextStatus || matched.status,
          reminderAt: reminderAt || matched.reminder_at || null,
          reminderLabel
        },
        listFilter: { status: null, priority: null, dueFilter: null, search: null },
        provider: 'local-fallback'
      };
    }
  }

  // 4. REMIND EXISTING TASK INTENT ("Remind me two hours before my meeting")
  if (/\bremind me\b.*\b(before|prior|earlier)\b/i.test(lower) && !/\b(create|add|need to|have to|submit|study)\b/i.test(lower)) {
    const matched = findMatchingTask(raw, tasks);
    if (matched) {
      const baseDue = matched.due_date || combineDateAndTimeIso(formatDateYmd(addDays(refDate, 1)), '09:00');
      const { reminderAt, reminderLabel } = extractReminderOffset(raw, baseDue, refDate);
      return {
        intent: 'remind',
        assistantMessage: `Ready to set a reminder (${reminderLabel || 'scheduled'}) for "${matched.title}".`,
        needsClarification: false,
        clarificationQuestion: null,
        targetTaskId: matched.id,
        targetTaskTitle: matched.title,
        requiresConfirmation: true,
        task: {
          title: matched.title,
          description: matched.description || null,
          dueDate: matched.due_date ? matched.due_date.slice(0, 10) : null,
          dueTime: null,
          priority: matched.priority,
          status: matched.status,
          reminderAt,
          reminderLabel
        },
        listFilter: { status: null, priority: null, dueFilter: null, search: null },
        provider: 'local-fallback'
      };
    }
  }

  // 5. CREATE TASK INTENT (Default)
  const title = buildCleanTitle(raw);
  const dueDate = resolveRelativeDate(raw, refDate);
  const dueTime = extractTime(raw);
  const priority = extractPriority(raw) || 'medium';
  const dueDateIso = dueDate ? combineDateAndTimeIso(dueDate, dueTime || '09:00') : null;
  const { reminderAt, reminderLabel } = extractReminderOffset(raw, dueDateIso, refDate);

  return {
    intent: 'create',
    assistantMessage: `Extracted task "${title}". Review the details and confirm to save.`,
    needsClarification: false,
    clarificationQuestion: null,
    targetTaskId: null,
    targetTaskTitle: null,
    requiresConfirmation: true,
    task: {
      title,
      description: `${title}.`,
      dueDate,
      dueTime,
      priority,
      status: 'pending',
      reminderAt,
      reminderLabel
    },
    listFilter: { status: null, priority: null, dueFilter: null, search: null },
    provider: 'local-fallback'
  };
}

/**
 * Transcribe recorded audio using the selected Gemini or Groq provider.
 */
export async function transcribeAudioBuffer({
  buffer,
  mimeType = 'audio/webm',
  fileName = 'recording.webm',
  language,
  provider = 'gemini'
}) {
  if (!['gemini', 'groq'].includes(provider)) {
    const err = new Error('Unsupported voice provider. Choose Gemini or Groq.');
    err.statusCode = 400;
    err.code = 'INVALID_VOICE_PROVIDER';
    throw err;
  }

  if (provider === 'gemini') {
    const apiKey = process.env.GEMINI_API_KEY?.trim();

    if (!apiKey) {
      const err = new Error('GEMINI_API_KEY is not configured on the backend.');
      err.statusCode = 503;
      err.code = 'GEMINI_NOT_CONFIGURED';
      throw err;
    }

    const model = process.env.GEMINI_VOICE_MODEL || 'gemini-3.5-flash-lite';
    const languageName = {
      en: 'English',
      hi: 'Hindi',
      mr: 'Marathi'
    }[language] || 'the spoken language';

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{
            parts: [
              {
                text: `Transcribe this audio accurately in ${languageName}. Return only the spoken words, without explanations or extra formatting.`
              },
              {
                inline_data: {
                  mime_type: mimeType,
                  data: buffer.toString('base64')
                }
              }
            ]
          }],
          generationConfig: {
            temperature: 0
          }
        }),
        signal: AbortSignal.timeout(45000)
      }
    );

    if (!response.ok) {
      const errorBody = await response.text();
      const err = new Error(`Gemini transcription failed (${response.status}): ${errorBody}`);
      err.statusCode = response.status >= 500 ? 502 : response.status;
      throw err;
    }

    const data = await response.json();
    const transcript = (data.candidates?.[0]?.content?.parts || [])
      .map((part) => part.text || '')
      .join('')
      .trim();

    if (!transcript) {
      const err = new Error('Gemini returned an empty transcription.');
      err.statusCode = 502;
      throw err;
    }

    return { transcript, provider: 'gemini', model };
  }

  const apiKey = process.env.GROQ_API_KEY?.trim();

  if (!apiKey) {
    const err = new Error('GROQ_API_KEY is not configured on the backend.');
    err.statusCode = 503;
    err.code = 'GROQ_NOT_CONFIGURED';
    throw err;
  }

  const model = process.env.GROQ_TRANSCRIBE_MODEL || 'whisper-large-v3-turbo';
  const formData = new FormData();
  const audioFile = new File([buffer], fileName, { type: mimeType });

  formData.append('file', audioFile);
  formData.append('model', model);

  if (language && ['en', 'hi', 'mr'].includes(language)) {
    formData.append('language', language);
  }

  const response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`
    },
    body: formData,
    signal: AbortSignal.timeout(45000)
  });

  if (!response.ok) {
    const errorBody = await response.text();
    const err = new Error(`Groq transcription failed (${response.status}): ${errorBody}`);
    err.statusCode = response.status >= 500 ? 502 : response.status;
    throw err;
  }

  const data = await response.json();

  return {
    transcript: (data.text || '').trim(),
    provider: 'groq',
    model
  };
}

/**
 * Interpret a natural language voice transcript into a structured task action.
 */
/**
 * Interpret a natural language voice transcript using Gemini or Groq.
 */
export async function interpretVoiceCommand({
  transcript,
  tasks = [],
  language = 'en',
  timezone = 'UTC',
  referenceDate = new Date(),
  provider = 'gemini'
}) {
  const refDate = referenceDate instanceof Date ? referenceDate : new Date(referenceDate);

  if (!['gemini', 'groq'].includes(provider)) {
    const fallback = interpretVoiceCommandLocally({
      transcript, tasks, referenceDate: refDate
    });
    return {
      ...fallback,
      provider: 'local',
      fallbackReason: 'Unsupported voice provider.'
    };
  }

  const apiKey = provider === 'gemini'
    ? process.env.GEMINI_API_KEY?.trim()
    : process.env.GROQ_API_KEY?.trim();

  if (!apiKey) {
    const fallback = interpretVoiceCommandLocally({
      transcript, tasks, referenceDate: refDate
    });
    return {
      ...fallback,
      provider: 'local',
      fallbackReason: `${provider.toUpperCase()} API key is not configured.`
    };
  }

  const model = provider === 'gemini'
    ? (process.env.GEMINI_VOICE_MODEL || 'gemini-3.5-flash-lite')
    : (process.env.GROQ_VOICE_MODEL || 'openai/gpt-oss-20b');

  const taskContext = tasks.slice(0, 40).map((task) => ({
    id: task.id,
    title: task.title,
    status: task.status,
    priority: task.priority,
    due_date: task.due_date,
    reminder_at: task.reminder_at || null
  }));

  const systemPrompt = [
    'You are an intelligent multilingual (English, Hindi, Marathi) Voice-Based AI Task Assistant for TaskFlow.',
    `Current reference timestamp: ${refDate.toISOString()}`,
    `Current local date (YYYY-MM-DD): ${formatDateYmd(refDate)}`,
    `Current day of week: ${DAY_NAMES[refDate.getDay()]}`,
    `User timezone: ${timezone}`,
    `Preferred UI language code: ${language}`,
    '',
    'Analyze the user voice transcript and determine intent:',
    '- "create": creating a new task.',
    '- "list": viewing/filtering existing tasks (pending, completed, due today, etc.).',
    '- "update": modifying an existing task (status, due date, priority, title, description, or reminder). Match targetTaskId from the user tasks list.',
    '- "delete": deleting an existing task. Always set requiresConfirmation=true and match targetTaskId.',
    '- "remind": setting or updating a reminder on an existing task. Match targetTaskId and compute reminderAt.',
    '- "clarify": if the request is ambiguous, gibberish, or the target task cannot be determined.',
    '',
    'Rules:',
    '1. Use YYYY-MM-DD for task.dueDate, HH:mm (24h) for task.dueTime, and full ISO-8601 UTC timestamp for task.reminderAt.',
    '2. Priority must be "low", "medium", or "high" (or null if unspecified on updates/lists).',
    '3. Do not invent dates or deadlines when none are implied.',
    '4. For relative reminders like "1 day before" or "2 hours before", compute task.reminderAt relative to the task dueDate+dueTime (or target task due_date).',
    '5. If creating a task, generate a concise, action-oriented task.title and a helpful short task.description.',
    '6. Keep assistantMessage concise and natural (suitable for text-to-speech playback).',
    '7. Return valid JSON matching the requested task-action schema. Use null for unspecified values.',
    '',
    `Existing user tasks JSON: ${JSON.stringify(taskContext)}`
  ].join('\n');

  try {
    let response;
    let content;

    if (provider === 'gemini') {
      response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: systemPrompt }]
            },
            contents: [{
              role: 'user',
              parts: [{ text: transcript }]
            }],
            generationConfig: {
              temperature: 0.1,
              responseMimeType: 'application/json'
            }
          }),
          signal: AbortSignal.timeout(30000)
        }
      );

      if (!response.ok) {
        const errorBody = await response.text();
        throw new Error(`Gemini interpretation failed (${response.status}): ${errorBody}`);
      }

      const data = await response.json();
      content = data?.candidates?.[0]?.content?.parts
        ?.map((part) => part.text || '')
        .join('');
    } else {
      response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model,
          temperature: 0.1,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: transcript }
          ],
          response_format: { type: 'json_object' }
        }),
        signal: AbortSignal.timeout(30000)
      });

      if (!response.ok) {
        const errorBody = await response.text();
        throw new Error(`Groq interpretation failed (${response.status}): ${errorBody}`);
      }

      const data = await response.json();
      content = data?.choices?.[0]?.message?.content;
    }

    if (!content) {
      throw new Error(`Empty response from ${provider}.`);
    }

    const parsed = JSON.parse(content);

    if (!parsed || typeof parsed !== 'object' || !parsed.intent) {
      throw new Error(`${provider} returned an invalid task action.`);
    }

    if (parsed.task && typeof parsed.task === 'object') {
      const dueDateIso = parsed.task.dueDate
        ? combineDateAndTimeIso(
            parsed.task.dueDate,
            parsed.task.dueTime || '09:00'
          )
        : null;

      const extractedReminder = extractReminderOffset(
        transcript,
        dueDateIso,
        refDate
      );

      if (extractedReminder.reminderAt) {
        parsed.task = {
          ...parsed.task,
          reminderAt: extractedReminder.reminderAt,
          reminderLabel: extractedReminder.reminderLabel
        };
      }
    }

    return {
      ...parsed,
      provider,
      model
    };
  } catch (error) {
    const fallback = interpretVoiceCommandLocally({
      transcript,
      tasks,
      referenceDate: refDate
    });

    return {
      ...fallback,
      provider: 'local',
      fallbackReason: error.message
    };
  }
}