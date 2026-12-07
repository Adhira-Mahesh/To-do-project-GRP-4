import { GoogleGenAI } from '@google/genai';

const GROQ_COMPLETIONS_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODELS_URL = 'https://api.groq.com/openai/v1/models';
const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b';

export class AiServiceError extends Error {
  /**
   * @param {string} message - User-safe error description
   * @param {number} statusCode - HTTP status code
   */
  constructor(message, statusCode = 502) {
    super(message);
    this.name = 'AiServiceError';
    this.statusCode = statusCode;
  }
}

function extractUpstreamErrorMessage(payload, rawText, fallback) {
  if (typeof payload?.error === 'string' && payload.error.trim()) {
    return payload.error.trim();
  }
  if (typeof payload?.error?.message === 'string' && payload.error.message.trim()) {
    return payload.error.message.trim();
  }
  if (typeof payload?.message === 'string' && payload.message.trim()) {
    return payload.message.trim();
  }
  if (typeof payload?.detail === 'string' && payload.detail.trim()) {
    return payload.detail.trim();
  }
  if (typeof rawText === 'string' && rawText.trim()) {
    return rawText.trim();
  }
  return fallback;
}

function parseGeminiErrorMessage(error) {
  const rawMessage = error?.message || 'Upstream provider error';
  try {
    const parsed = JSON.parse(rawMessage);
    return extractUpstreamErrorMessage(parsed, rawMessage, rawMessage);
  } catch {
    return rawMessage;
  }
}

async function readResponsePayload(response) {
  let rawText = '';
  if (typeof response.text === 'function') {
    try {
      rawText = await response.text();
    } catch {
      rawText = '';
    }
    if (rawText) {
      try {
        return { payload: JSON.parse(rawText), rawText };
      } catch {
        return { payload: null, rawText };
      }
    }
  }

  if (typeof response.json === 'function') {
    try {
      const payload = await response.json();
      return { payload, rawText: '' };
    } catch {
      return { payload: null, rawText: '' };
    }
  }

  return { payload: null, rawText: '' };
}

async function generateWithGemini(prompt, env, GeminiClient) {
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new AiServiceError('Gemini API key is not configured on the server.', 503);
  }

  try {
    const client = new GeminiClient({ apiKey });
    const result = await client.models.generateContent({
      model: env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
      contents: prompt
    });

    const text = typeof result?.text === 'function' ? result.text() : result?.text;
    if (!text || typeof text !== 'string' || !text.trim()) {
      throw new AiServiceError('Gemini returned an empty response.', 502);
    }

    return text.trim();
  } catch (error) {
    if (error instanceof AiServiceError) {
      throw error;
    }
    throw new AiServiceError(
      `Gemini request failed: ${parseGeminiErrorMessage(error)}`,
      502
    );
  }
}

async function findAvailableGroqModel(apiKey, fetchFn, failedModel) {
  try {
    const modelsRes = await fetchFn(GROQ_MODELS_URL, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` }
    });
    if (!modelsRes.ok) {
      return null;
    }

    const { payload } = await readResponsePayload(modelsRes);
    const models = Array.isArray(payload?.data) ? payload.data : [];
    const textModels = models
      .map(item => item?.id)
      .filter(
        id =>
          typeof id === 'string' &&
          id !== failedModel &&
          !/whisper|tts|guard|safeguard/i.test(id)
      );

    return (
      textModels.find(id => id.includes('gpt-oss-120b')) ||
      textModels.find(id => id.includes('gpt-oss-20b')) ||
      textModels[0] ||
      null
    );
  } catch {
    return null;
  }
}

async function callGroqCompletions(prompt, apiKey, model, fetchFn) {
  let response;
  try {
    response = await fetchFn(GROQ_COMPLETIONS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: prompt }]
      })
    });
  } catch (error) {
    throw new AiServiceError(
      `Groq request failed: ${error?.message || 'Network error'}`,
      502
    );
  }

  const { payload, rawText } = await readResponsePayload(response);
  return { response, payload, rawText };
}

async function generateWithGroq(prompt, env, fetchFn) {
  const apiKey = env.GROQ_API_KEY?.trim() || env.GROK_API_KEY?.trim();
  if (!apiKey) {
    throw new AiServiceError('Groq API key is not configured on the server.', 503);
  }

  const configuredModel = env.GROQ_MODEL?.trim() || env.GROK_MODEL?.trim();
  let model = configuredModel || DEFAULT_GROQ_MODEL;
  let { response, payload, rawText } = await callGroqCompletions(prompt, apiKey, model, fetchFn);

  if (!response.ok && !configuredModel && (response.status === 400 || response.status === 404)) {
    const initialMsg = extractUpstreamErrorMessage(payload, rawText, '');
    if (/model|does not exist|decommissioned|not found/i.test(initialMsg)) {
      const fallbackModel = await findAvailableGroqModel(apiKey, fetchFn, model);
      if (fallbackModel) {
        model = fallbackModel;
        ({ response, payload, rawText } = await callGroqCompletions(prompt, apiKey, model, fetchFn));
      }
    }
  }

  if (!response.ok) {
    const upstreamMsg = extractUpstreamErrorMessage(
      payload,
      rawText,
      `HTTP ${response.status}`
    );
    throw new AiServiceError(`Groq request failed: ${upstreamMsg}`, 502);
  }

  const text = payload?.choices?.[0]?.message?.content;
  if (!text || typeof text !== 'string' || !text.trim()) {
    throw new AiServiceError('Groq returned an empty response.', 502);
  }

  return text.trim();
}

const PROVIDER_HANDLERS = {
  gemini: (prompt, env, deps) => generateWithGemini(prompt, env, deps.GeminiClient),
  groq: (prompt, env, deps) => generateWithGroq(prompt, env, deps.fetchFn)
};

/**
 * Generates text from the requested AI provider and returns measured latency in seconds.
 *
 * @param {string} prompt
 * @param {'gemini' | 'groq'} provider
 * @param {object} [deps]
 * @returns {Promise<{ text: string, responseTime: number, provider: string }>}
 */
export async function generateAiResponse(prompt, provider, deps = {}) {
  const handler = PROVIDER_HANDLERS[provider];
  if (!handler) {
    throw new AiServiceError(`Unsupported AI provider: ${provider}`, 400);
  }

  const env = deps.env || process.env;
  const resolvedDeps = {
    GeminiClient: deps.GeminiClient || GoogleGenAI,
    fetchFn: deps.fetchFn || fetch
  };

  const startedAt = performance.now();
  const text = await handler(prompt, env, resolvedDeps);
  const responseTime = Number(((performance.now() - startedAt) / 1000).toFixed(2));

  return {
    text,
    responseTime,
    provider
  };
}
