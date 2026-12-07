/**
 * Fastify JSON Schemas for /api/ai endpoints
 */

export const generateAiSchema = {
  description: 'Generate an AI response using Google Gemini or Groq',
  tags: ['AI'],
  body: {
    type: 'object',
    required: ['prompt', 'provider'],
    properties: {
      prompt: {
        type: 'string',
        minLength: 1,
        maxLength: 10000,
        description: 'User prompt text for AI generation'
      },
      provider: {
        type: 'string',
        enum: ['gemini', 'groq'],
        description: 'Selected AI provider: gemini or groq'
      }
    },
    additionalProperties: false
  },
  response: {
    200: {
      type: 'object',
      properties: {
        text: { type: 'string' },
        responseTime: { type: 'number' },
        provider: { type: 'string' }
      }
    }
  }
};
