import db from "../database/knex.js";
import { askGemini } from "../services/gemini.service.js";
import { askGrok } from "../services/grok.service.js";

export default async function aiRoutes(app) {
  app.post("/ai/prioritize", async (request, reply) => {
    // 1. Check the user is logged in
    try {
      await request.jwtVerify();
    } catch {
      return reply.code(401).send({ error: "Please log in." });
    }

    // 2. Read the user id from the token (tries the common names)
    const userId = request.user.sub ?? request.user.sub ?? request.user.sub;
    console.log("JWT user:", request.user); // temporary: delete once it works

    if (!userId) {
      return reply
        .code(401)
        .send({ error: "Could not read user id from token." });
    }

    // 3. Pick the AI provider sent by the button ("gemini" or "grok")
    const provider = request.body?.provider === "grok" ? "grok" : "gemini";
    const ask = provider === "grok" ? askGrok : askGemini;

    // 4. Get this user's unfinished tasks
    // If your column or status names differ, copy them from taskRoutes.js
    let tasks;
    try {
      tasks = await db("tasks")
        .where({ user_id: userId })
        .whereNot({ status: "completed" });
    } catch (err) {
      request.log.error(err);
      return reply.code(500).send({ error: "Could not read tasks." });
    }

    if (!tasks.length) {
      return reply.code(400).send({ error: "No pending tasks." });
    }

    // 5. Same prompt for both AIs
    const today = new Date().toISOString().slice(0, 10);
    const prompt = `You are a productivity coach. Today is ${today}.
Tasks (JSON): ${JSON.stringify(tasks)}

Pick the top 3 tasks to focus on today with a short reason for each.
Flag overdue and neglected tasks. Warn if there are too many high-priority tasks.
Reply ONLY in JSON, no markdown, in this format:
{"top_tasks":[{"id":0,"title":"","reason":""}],"overdue":[{"id":0,"title":""}],"warnings":[""],"tip":""}`;

    // 6. Call the AI, time it, return the result
    try {
      const start = performance.now();
      const raw = await ask(prompt);
      const seconds = +((performance.now() - start) / 1000).toFixed(2);
      const clean = raw.replace(/```json|```/g, "").trim();
      return { provider, seconds, result: JSON.parse(clean) };
        } catch (err) {
      console.log("=== AI ERROR ===", provider, err);
      return reply
        .code(502)
        .send({ error: `${provider} failed: ${String(err.message).slice(0, 300)}` });
    }
  });
}