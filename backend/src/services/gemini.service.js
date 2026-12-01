import { GoogleGenAI } from "@google/genai";

export async function askGemini(prompt) {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const response = await ai.models.generateContent({
    model: "gemini-3.5-flash-lite", 
    contents: prompt,
  });
  return response.text;
}