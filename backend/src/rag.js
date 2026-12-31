import "dotenv/config";
import { GoogleGenAI } from "@google/genai";
import { Pinecone } from "@pinecone-database/pinecone";

const EMBED_MODEL = "gemini-embedding-001";
const CHAT_MODEL = process.env.GEMINI_CHAT_MODEL || "gemini-3.5-flash-lite";
const DIMENSION = 768; // Pinecone index dimension must be 768
const TOP_K = 4;

// A chunk must be at least this similar to the question (0 to 1) to be used.
// Lower = more lenient, higher = stricter. Set MIN_SCORE in .env to tune it (see README).
const parsedMin = parseFloat(process.env.MIN_SCORE);
export const MIN_SCORE = Number.isFinite(parsedMin) ? Math.min(Math.max(parsedMin, 0), 1) : 0.45;

// Limits for files uploaded by visitors (about 15,000 words)
export const MAX_CHUNKS = 150;

// Documents you ingest yourself (backend/docs) belong to "public" and everyone can search them.
// Each visitor's uploads belong to their own session id and only they can search them.
const PUBLIC = "public";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const pinecone = new Pinecone({ apiKey: process.env.PINECONE_API_KEY });
const index = pinecone.index(process.env.PINECONE_INDEX || "rag-chatbot");

const safeNameOf = (source) => source.replace(/[^a-zA-Z0-9]/g, "-");
const vectorId = (owner, source, i) =>
  owner === PUBLIC ? `${safeNameOf(source)}-${i}` : `${owner}-${safeNameOf(source)}-${i}`;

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
export async function ingestDocument(source, text, owner = PUBLIC) {
  const chunks = chunkText(text);

  if (owner !== PUBLIC && chunks.length > MAX_CHUNKS) {
    const err = new Error("This file has too much text (limit is about 15,000 words).");
    err.isUserError = true;
    throw err;
  }

  const BATCH = 20;
  for (let i = 0; i < chunks.length; i += BATCH) {
    const batch = chunks.slice(i, i + BATCH);
    const vectors = await embed(batch, "RETRIEVAL_DOCUMENT");
    await index.upsert(
      batch.map((chunk, j) => ({
        id: vectorId(owner, source, i + j),
        values: vectors[j],
        metadata: { source, text: chunk, owner },
      }))
    );
    await sleep(500); // stay friendly to free-tier rate limits
  }
  return chunks.length;
}

// DELETE: remove all stored chunks of one document that belongs to this owner
export async function deleteDocument(source, owner) {
  const ids = Array.from({ length: MAX_CHUNKS }, (_, i) => vectorId(owner, source, i));
  await index.deleteMany(ids);
}

const DONT_KNOW = "I don't know based on the documents.";

// True when the bot's answer IS the "I don't know" reply: it starts or ends with that sentence.
// (An answer that only mentions it in the middle of real information keeps its sources.)
const DONT_KNOW_PATTERN = /^\s*i don't know based on the documents|i don't know based on the documents[\s.!]*$/i;
export function isDontKnow(answer) {
  const text = String(answer || "").replace(/[\u2018\u2019]/g, "'").trim();
  return DONT_KNOW_PATTERN.test(text);
}

// ASK: find the most relevant chunks, then let the LLM answer from them
// A visitor can search the public documents plus their own uploads, never other people's.
export async function askQuestion(question, owner) {
  const [queryVector] = await embed([question], "RETRIEVAL_QUERY");
  const owners = owner ? [PUBLIC, owner] : [PUBLIC];

  const result = await index.query({
    vector: queryVector,
    topK: TOP_K,
    includeMetadata: true,
    filter: { owner: { $in: owners } },
  });

  const matches = result.matches || [];

  // Print the scores (not the question) in the server log so you can tune MIN_SCORE
  console.log(`top scores: ${matches.map((m) => m.score.toFixed(3)).join(", ") || "none"} (MIN_SCORE ${MIN_SCORE})`);

  // Keep only chunks that are similar enough to the question
  const relevant = matches.filter((m) => m.score >= MIN_SCORE);
  if (relevant.length === 0) {
    return { answer: DONT_KNOW, sources: [] }; // nothing related found, so no AI call is needed
  }

  const context = relevant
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

  const answer = (response.text || "").trim() || DONT_KNOW;

  // If the bot says it does not know, the matched files did not help, so show no sources
  const sources = isDontKnow(answer)
    ? []
    : relevant.map((m) => ({
        source: m.metadata.source,
        score: Number(m.score.toFixed(3)),
        snippet: m.metadata.text.slice(0, 160),
      }));

  return { answer, sources };
}