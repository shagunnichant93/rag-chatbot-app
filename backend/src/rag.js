import "dotenv/config";
import { GoogleGenAI } from "@google/genai";
import { Pinecone } from "@pinecone-database/pinecone";

const EMBED_MODEL = "gemini-embedding-001";
const CHAT_MODEL = process.env.GEMINI_CHAT_MODEL || "gemini-3.5-flash-lite";
const DIMENSION = 768; // Pinecone index dimension must be 768
const TOP_K = 4;

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const pinecone = new Pinecone({ apiKey: process.env.PINECONE_API_KEY });
const index = pinecone.index(process.env.PINECONE_INDEX || "rag-chatbot");

// Split long text into overlapping pieces so ideas are not cut in half
export function chunkText(text, size = 800, overlap = 150) {
  const chunks = [];
  let start = 0;
  while (start < text.length) {
    const piece = text.slice(start, start + size).trim();
    if (piece) chunks.push(piece);
    start += size - overlap;
  }
  return chunks;
}

// Turn texts into embeddings (lists of numbers)
async function embed(texts, taskType) {
  const res = await ai.models.embedContent({
    model: EMBED_MODEL,
    contents: texts,
    config: { outputDimensionality: DIMENSION, taskType },
  });
  return res.embeddings.map((e) => e.values);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// INGEST: chunk a document, embed the chunks, store them in Pinecone
export async function ingestDocument(source, text) {
  const chunks = chunkText(text);
  const safeName = source.replace(/[^a-zA-Z0-9]/g, "-");
  const BATCH = 20;

  for (let i = 0; i < chunks.length; i += BATCH) {
    const batch = chunks.slice(i, i + BATCH);
    const vectors = await embed(batch, "RETRIEVAL_DOCUMENT");
    await index.upsert(
      batch.map((chunk, j) => ({
        id: `${safeName}-${i + j}`,
        values: vectors[j],
        metadata: { source, text: chunk },
      }))
    );
    await sleep(500); // stay friendly to free-tier rate limits
  }
  return chunks.length;
}

// ASK: find the most relevant chunks, then let the LLM answer from them
export async function askQuestion(question) {
  const [queryVector] = await embed([question], "RETRIEVAL_QUERY");

  const result = await index.query({
    vector: queryVector,
    topK: TOP_K,
    includeMetadata: true,
  });

  const matches = result.matches || [];
  if (matches.length === 0) {
    return { answer: "I don't know based on the documents.", sources: [] };
  }

  const context = matches
    .map((m, n) => `[${n + 1}] (from ${m.metadata.source})\n${m.metadata.text}`)
    .join("\n\n");

  const response = await ai.models.generateContent({
    model: CHAT_MODEL,
    contents: `Context:\n${context}\n\nQuestion: ${question}`,
    config: {
      temperature: 0,
      systemInstruction:
        "You answer questions using ONLY the context provided. " +
        'If the answer is not in the context, say "I don\'t know based on the documents." ' +
        "Keep answers short and clear.",
    },
  });

  const sources = matches.map((m) => ({
    source: m.metadata.source,
    score: Number(m.score.toFixed(3)),
    snippet: m.metadata.text.slice(0, 160),
  }));

  return { answer: response.text, sources };
}