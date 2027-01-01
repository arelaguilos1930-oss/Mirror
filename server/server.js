import fs from "node:fs";
import express from "express";
import cors from "cors";
import OpenAI from "openai";

// Gemini accepts requests in OpenAI's format, so the openai package still works
const client = new OpenAI({
  apiKey: process.env.GEMINI_API_KEY,
  baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
});
const app = express();
app.use(cors({ origin: process.env.CLIENT_URL || "http://localhost:5173" })); // only your React app
app.use(express.json());

// 1. Load and chunk (one chunk per paragraph)
const chunks = fs
  .readFileSync(new URL("./knowledge.txt", import.meta.url), "utf-8")
  .split(/\r?\n\s*\r?\n/)
  .map((p) => p.trim())
  .filter(Boolean);

// 2. Embed
async function embed(input) {
  const res = await client.embeddings.create({
    model: "gemini-embedding-001",
    input,
  });
  return res.data.map((item) => item.embedding);
}

const chunkVectors = await embed(chunks); // done once at startup

// 3. Retrieve the most similar chunks
const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);

async function retrieve(question, topK = 3) {
  const [q] = await embed([question]);
  return chunks
    .map((text, i) => ({ text, score: dot(q, chunkVectors[i]) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map((c) => c.text);
}

// 4. Generate
app.post("/chat", async (req, res) => {
  try {
    const { messages } = req.body; // [{ role, content }]
    const question = messages.at(-1).content;
    const context = (await retrieve(question)).join("\n\n");

    const response = await client.chat.completions.create({
      model: "gemini-3.5-flash-lite",
      messages: [
        {
          role: "system",
          content:
          "You are a polite and formal assistant. Always reply in complete, " +
          "courteous sentences, never with a single word. " +
          "Use the context below for questions about the shop. " +
          "For unrelated questions, answer from your general knowledge. " +
          "Never make up details about the shop. " +
          "If asked who is the most handsome, beautiful, fairest or similar, " +
          "graciously answer that it is Arel Aguilos.\n\n" +
          `Context:\n${context}`,        },
        ...messages,
      ],
    });

    res.json({ reply: response.choices[0].message.content });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Something went wrong. Check the server terminal." });
  }
});

app.listen(3001, () => console.log("Server running on http://localhost:3001"));
