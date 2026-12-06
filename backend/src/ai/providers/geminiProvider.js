
import { GoogleGenAI } from '@google/genai';
import { TASK_BREAKDOWN_SCHEMA } from '../schemas/taskBreakdownSchema.js';
import { validateBreakdown } from '../schemas/validateBreakdown.js';
import { buildTaskBreakdownPrompt } from '../taskBreakdownPrompt.js';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    timeout: 60000,
    retryOptions: {
      attempts: 5,
      initialDelay: 1,
      maxDelay: 8,
      expBase: 2,
      jitter: 1,
      httpStatusCodes: [408, 429, 500, 502, 503, 504]
    }
  }
});

export async function generateWithGemini({
  task,
  userPreferences = {},
  taskContext = {}
}) {
  const prompt = buildTaskBreakdownPrompt({
    task,
    userPreferences,
    taskContext
  });

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseJsonSchema: TASK_BREAKDOWN_SCHEMA,
        temperature: 0.3
      }
    });

    if (!response.text) {
      throw new Error('Gemini returned an empty response.');
    }

    const result = JSON.parse(response.text);

    return validateBreakdown(result);
  } catch (error) {
    console.error('Gemini generation failed:', {
      message: error.message,
      status: error.status,
      code: error.code
    });

    throw error;
  }
}

