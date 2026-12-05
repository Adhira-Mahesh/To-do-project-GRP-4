import { GoogleGenAI } from '@google/genai';
import OpenAI from 'openai';

const DEFAULT_GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const DEFAULT_GROQ_MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-20b';

/**
 * Extract smart tasks using Google Gemini.
 * Strictly reads GEMINI_API_KEY from process.env (loaded via backend/.env).
 */
export async function extractSmartTasksWithGemini({ systemPrompt, userPrompt }) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const model = DEFAULT_GEMINI_MODEL;

  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY is not configured in backend/.env.');
    err.code = 'MISSING_API_KEY';
    throw err;
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 30000
    }
  });

  const response = await ai.models.generateContent({
    model,
    contents: userPrompt,
    config: {
      systemInstruction: systemPrompt,
      responseMimeType: 'application/json',
      temperature: 0.1
    }
  });

  return {
    model,
    rawText: (response.text || '').trim()
  };
}

/**
 * Extract smart tasks using Groq.
 * Strictly reads GROQ_API_KEY from process.env (loaded via backend/.env).
 */
export async function extractSmartTasksWithGroq({ systemPrompt, userPrompt }) {
  const apiKey = (process.env.GROQ_API_KEY || '').trim();
  const model = DEFAULT_GROQ_MODEL;

  if (!apiKey) {
    const err = new Error('GROQ_API_KEY is not configured in backend/.env.');
    err.code = 'MISSING_API_KEY';
    throw err;
  }

  const client = new OpenAI({
    apiKey,
    baseURL: 'https://api.groq.com/openai/v1'
  });

  const response = await client.chat.completions.create({
    model,
    temperature: 0.1,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ]
  });

  return {
    model,
    rawText: (response.choices?.[0]?.message?.content || '').trim()
  };
}
