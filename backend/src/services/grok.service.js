import OpenAI from "openai";

export async function askGrok(prompt) {
  const client = new OpenAI({
    apiKey: process.env.GROK_API_KEY,
    baseURL: "https://api.groq.com/openai/v1",
  });
  const response = await client.chat.completions.create({
    model: "openai/gpt-oss-20b", 
    messages: [
      { role: "system", content: "You are a helpful task assistant." },
      { role: "user", content: prompt },
    ],
  });
  return response.choices[0].message.content;
}