import "dotenv/config";
import express from "express";
import cors from "cors";
import { askQuestion } from "./rag.js";

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors({ origin: process.env.FRONTEND_URL || "*" }));
app.use(express.json({ limit: "10kb" }));

app.get("/", (req, res) => res.send("RAG chatbot API is running"));
app.get("/health", (req, res) => res.json({ status: "ok" }));

app.post("/api/ask", async (req, res) => {
  const question = (req.body?.question || "").trim();
  if (!question) return res.status(400).json({ error: "Question is required." });
  if (question.length > 500)
    return res.status(400).json({ error: "Question is too long (max 500 characters)." });

  try {
    const result = await askQuestion(question);
    res.json(result);
  } catch (err) {
    console.error("ask error:", err.message);
    res.status(500).json({ error: "Something went wrong while answering. Please try again." });
  }
});

app.listen(PORT, () => console.log(`Server running on port ${PORT}`));