import test from 'node:test';
import assert from 'node:assert/strict';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret';
process.env.GROQ_API_KEY = process.env.GROQ_API_KEY || 'test-groq-key';
process.env.GEMINI_API_KEY = process.env.GEMINI_API_KEY || 'test-gemini-key';

const { buildApp } = await import('../src/app.js');
const { generateAiResponse, AiServiceError } = await import('../src/services/aiService.js');

test('AI Service & POST /api/ai/generate Endpoint Suite', async (t) => {
  await t.test('generateAiResponse uses GoogleGenAI for gemini and measures responseTime', async () => {
    let capturedApiKey = null;
    let capturedArgs = null;

    class MockGoogleGenAI {
      constructor({ apiKey }) {
        capturedApiKey = apiKey;
        this.models = {
          generateContent: async (args) => {
            capturedArgs = args;
            return { text: 'Gemini plan response' };
          }
        };
      }
    }

    const result = await generateAiResponse('Plan my day', 'gemini', {
      env: { GEMINI_API_KEY: 'gem-secret-key' },
      GeminiClient: MockGoogleGenAI
    });

    assert.equal(capturedApiKey, 'gem-secret-key');
    assert.equal(capturedArgs.contents, 'Plan my day');
    assert.equal(result.provider, 'gemini');
    assert.equal(result.text, 'Gemini plan response');
    assert.equal(typeof result.responseTime, 'number');
    assert.ok(result.responseTime >= 0);
  });

  await t.test('generateAiResponse calls Groq OpenAI-compatible completions endpoint for groq', async () => {
    let capturedUrl = null;
    let capturedOptions = null;

    const mockFetch = async (url, options) => {
      capturedUrl = url;
      capturedOptions = options;
      return {
        ok: true,
        text: async () =>
          JSON.stringify({
            choices: [{ message: { content: 'Groq plan response' } }]
          })
      };
    };

    const result = await generateAiResponse('Prioritize tasks', 'groq', {
      env: { GROQ_API_KEY: 'gsk_test_secret_key' },
      fetchFn: mockFetch
    });

    assert.equal(capturedUrl, 'https://api.groq.com/openai/v1/chat/completions');
    assert.equal(capturedOptions.method, 'POST');
    assert.equal(capturedOptions.headers.Authorization, 'Bearer gsk_test_secret_key');

    const sentBody = JSON.parse(capturedOptions.body);
    assert.equal(sentBody.model, 'openai/gpt-oss-120b');
    assert.deepEqual(sentBody.messages, [{ role: 'user', content: 'Prioritize tasks' }]);
    assert.equal(result.provider, 'groq');
    assert.equal(result.text, 'Groq plan response');
    assert.equal(typeof result.responseTime, 'number');
  });

  await t.test('generateAiResponse falls back to an active Groq model from /openai/v1/models when default is unavailable', async () => {
    const calls = [];
    const mockFetch = async (url, options) => {
      calls.push(url);
      if (url === 'https://api.groq.com/openai/v1/models') {
        return {
          ok: true,
          json: async () => ({
            data: [
              { id: 'whisper-large-v3' },
              { id: 'openai/gpt-oss-20b' }
            ]
          })
        };
      }

      const body = JSON.parse(options.body);
      if (body.model === 'openai/gpt-oss-120b') {
        return {
          ok: false,
          status: 404,
          json: async () => ({ error: { message: 'The model `openai/gpt-oss-120b` does not exist' } })
        };
      }

      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { content: `Answered by ${body.model}` } }]
        })
      };
    };

    const result = await generateAiResponse('Hello', 'groq', {
      env: { GROQ_API_KEY: 'gsk_test_secret_key' },
      fetchFn: mockFetch
    });

    assert.equal(result.text, 'Answered by openai/gpt-oss-20b');
    assert.deepEqual(calls, [
      'https://api.groq.com/openai/v1/chat/completions',
      'https://api.groq.com/openai/v1/models',
      'https://api.groq.com/openai/v1/chat/completions'
    ]);
  });

  await t.test('generateAiResponse fails cleanly with 503 when API keys are missing', async () => {
    await assert.rejects(
      () => generateAiResponse('Hello', 'gemini', { env: {} }),
      (err) => err instanceof AiServiceError && err.statusCode === 503
    );

    await assert.rejects(
      () => generateAiResponse('Hello', 'groq', { env: {} }),
      (err) => err instanceof AiServiceError && err.statusCode === 503
    );
  });

  await t.test('generateAiResponse returns 502 on upstream Groq failure', async () => {
    const mockFetch = async () => ({
      ok: false,
      status: 429,
      json: async () => ({ error: { message: 'Rate limit exceeded' } })
    });

    await assert.rejects(
      () =>
        generateAiResponse('Hello', 'groq', {
          env: { GROQ_API_KEY: 'gsk_test_secret_key' },
          fetchFn: mockFetch
        }),
      (err) => err instanceof AiServiceError && err.statusCode === 502 && /Rate limit exceeded/.test(err.message)
    );
  });

  await t.test('generateAiResponse parses string error payloads from upstream', async () => {
    const mockFetch = async () => ({
      ok: false,
      status: 400,
      text: async () => JSON.stringify({ code: 'Client specified an invalid argument', error: 'Incorrect API key provided' })
    });

    await assert.rejects(
      () =>
        generateAiResponse('Hello', 'groq', {
          env: { GROQ_API_KEY: 'gsk_bad_key' },
          fetchFn: mockFetch
        }),
      (err) =>
        err instanceof AiServiceError &&
        err.statusCode === 502 &&
        /Incorrect API key provided/.test(err.message)
    );
  });

  await t.test('POST /api/ai/generate enforces auth, validates schema, and switches providers', async (sub) => {
    const calls = [];
    const app = await buildApp({
      logger: false,
      aiGenerateFn: async (prompt, provider) => {
        calls.push({ prompt, provider });
        return {
          text: `${provider} output for: ${prompt}`,
          responseTime: 0.42,
          provider
        };
      }
    });

    sub.after(async () => {
      await app.close();
    });

    const unauthRes = await app.inject({
      method: 'POST',
      url: '/api/ai/generate',
      payload: { prompt: 'Test', provider: 'gemini' }
    });
    assert.equal(unauthRes.statusCode, 401);

    const token = app.jwt.sign({ id: 'test-user', role: 'user' });
    const headers = { authorization: `Bearer ${token}` };

    const invalidProviderRes = await app.inject({
      method: 'POST',
      url: '/api/ai/generate',
      headers,
      payload: { prompt: 'Test', provider: 'unknown' }
    });
    assert.equal(invalidProviderRes.statusCode, 400);

    const blankPromptRes = await app.inject({
      method: 'POST',
      url: '/api/ai/generate',
      headers,
      payload: { prompt: '   ', provider: 'gemini' }
    });
    assert.equal(blankPromptRes.statusCode, 400);

    const geminiRes = await app.inject({
      method: 'POST',
      url: '/api/ai/generate',
      headers,
      payload: { prompt: 'Break down sprint', provider: 'gemini' }
    });
    assert.equal(geminiRes.statusCode, 200);
    assert.deepEqual(JSON.parse(geminiRes.body), {
      text: 'gemini output for: Break down sprint',
      responseTime: 0.42,
      provider: 'gemini'
    });

    const groqRes = await app.inject({
      method: 'POST',
      url: '/api/ai/generate',
      headers,
      payload: { prompt: 'Break down sprint', provider: 'groq' }
    });
    assert.equal(groqRes.statusCode, 200);
    assert.deepEqual(JSON.parse(groqRes.body), {
      text: 'groq output for: Break down sprint',
      responseTime: 0.42,
      provider: 'groq'
    });

    assert.deepEqual(calls, [
      { prompt: 'Break down sprint', provider: 'gemini' },
      { prompt: 'Break down sprint', provider: 'groq' }
    ]);
  });
});
