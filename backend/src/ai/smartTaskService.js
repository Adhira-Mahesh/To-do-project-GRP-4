import { performance } from 'node:perf_hooks';
import {
  extractSmartTasksWithGemini,
  extractSmartTasksWithGroq
} from './providers/smartTaskProviders.js';
import { buildSmartTaskPrompt } from './smartTaskPrompt.js';

const PROVIDER_META = {
  gemini: {
    label: 'Google Gemini',
    defaultModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    run: extractSmartTasksWithGemini
  },
  groq: {
    label: 'Groq',
    defaultModel: process.env.GROQ_MODEL || 'openai/gpt-oss-20b',
    run: extractSmartTasksWithGroq
  }
};

function stripMarkdownCodeFences(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return fenced?.[1] ? fenced[1].trim() : text.trim();
}

function normalizePriority(value) {
  if (typeof value !== 'string') return 'medium';
  const lower = value.trim().toLowerCase();
  if (lower === 'high' || lower === 'urgent' || lower === 'critical') return 'high';
  if (lower === 'low' || lower === 'minor') return 'low';
  return 'medium';
}

function normalizeStatus(value) {
  if (typeof value !== 'string') return 'pending';
  const lower = value.trim().toLowerCase();
  if (lower === 'completed' || lower === 'done') return 'completed';
  return 'pending';
}

function normalizeDueDate(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.toLowerCase() === 'null') return null;

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T00:00:00.000Z`;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString();
}

export function normalizeParsedSmartTasks(parsed) {
  let rawList = [];

  if (Array.isArray(parsed)) {
    rawList = parsed;
  } else if (parsed && typeof parsed === 'object') {
    if (Array.isArray(parsed.tasks)) {
      rawList = parsed.tasks;
    } else {
      rawList = [parsed];
    }
  }

  const tasks = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    if (typeof item.title !== 'string' || !item.title.trim()) continue;

    tasks.push({
      title: item.title.trim().slice(0, 255),
      description: typeof item.description === 'string' ? item.description.trim().slice(0, 5000) : '',
      priority: normalizePriority(item.priority),
      due_date: normalizeDueDate(item.due_date ?? item.dueDate),
      status: normalizeStatus(item.status)
    });
  }

  return tasks;
}

function classifyProviderError(error, providerLabel) {
  if (error?.code === 'MISSING_API_KEY') {
    return {
      errorKind: 'missing-key',
      errorMessage: error.message
    };
  }

  const status = error?.status ?? error?.statusCode;
  const message = String(error?.message || 'Provider request failed').slice(0, 220);

  if (status === 401 || status === 403) {
    return {
      errorKind: 'auth',
      errorMessage: `${providerLabel} authentication failed (HTTP ${status}). Verify the backend API key in backend/.env.`
    };
  }

  if (status === 429) {
    return {
      errorKind: 'rate-limit',
      errorMessage: `${providerLabel} rate limit exceeded (HTTP 429). Please retry shortly.`
    };
  }

  return {
    errorKind: 'api-error',
    errorMessage: `${providerLabel} request failed: ${message}`
  };
}

async function runSingleProvider(provider, systemPrompt, userPrompt) {
  const meta = PROVIDER_META[provider];
  const startedAt = performance.now();

  try {
    const { model, rawText } = await meta.run({ systemPrompt, userPrompt });
    const durationSec = Number(((performance.now() - startedAt) / 1000).toFixed(2));

    if (!rawText) {
      return {
        provider,
        providerLabel: meta.label,
        model,
        ok: false,
        durationSec,
        tasks: [],
        rawJsonPreview: '',
        errorKind: 'malformed-json',
        errorMessage: `${meta.label} returned an empty response.`
      };
    }

    const cleaned = stripMarkdownCodeFences(rawText);

    try {
      const parsed = JSON.parse(cleaned);
      const tasks = normalizeParsedSmartTasks(parsed);

      if (tasks.length === 0) {
        return {
          provider,
          providerLabel: meta.label,
          model,
          ok: false,
          durationSec,
          tasks: [],
          rawJsonPreview: cleaned.slice(0, 500),
          errorKind: 'malformed-json',
          errorMessage: `${meta.label} returned JSON without any valid task title.`
        };
      }

      return {
        provider,
        providerLabel: meta.label,
        model,
        ok: true,
        durationSec,
        tasks,
        rawJsonPreview: JSON.stringify(tasks.length === 1 ? tasks[0] : { tasks }, null, 2)
      };
    } catch {
      return {
        provider,
        providerLabel: meta.label,
        model,
        ok: false,
        durationSec,
        tasks: [],
        rawJsonPreview: rawText.slice(0, 500),
        errorKind: 'malformed-json',
        errorMessage: `${meta.label} returned malformed JSON that could not be parsed.`
      };
    }
  } catch (error) {
    const durationSec = Number(((performance.now() - startedAt) / 1000).toFixed(2));
    return {
      provider,
      providerLabel: meta.label,
      model: meta.defaultModel,
      ok: false,
      durationSec,
      tasks: [],
      rawJsonPreview: '',
      ...classifyProviderError(error, meta.label)
    };
  }
}

/**
 * Extract structured tasks from natural language using Gemini, Groq, or both.
 */
export async function extractSmartTasks({
  prompt,
  mode = 'gemini',
  timezone = 'UTC'
}) {
  const systemPrompt = buildSmartTaskPrompt({ now: new Date(), timezone });
  const targetProviders = mode === 'compare' ? ['gemini', 'groq'] : [mode];

  const results = await Promise.all(
    targetProviders.map((provider) => runSingleProvider(provider, systemPrompt, prompt))
  );

  return {
    mode,
    prompt,
    results
  };
}
