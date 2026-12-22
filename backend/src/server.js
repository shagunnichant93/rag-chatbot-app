import "dotenv/config";
import express from "express";
import cors from "cors";
import multer from "multer";
import rateLimit from "express-rate-limit";
import path from "path";
// Import the library file directly (the package root runs a debug script in ES modules)
import pdfParse from "pdf-parse/lib/pdf-parse.js";
import { askQuestion, ingestDocument, deleteDocument } from "./rag.js";

const app = express();
const PORT = process.env.PORT || 5000;

app.set("trust proxy", 1); // needed behind Render's proxy so rate limits see the real IP
const FRONTEND_URL = (process.env.FRONTEND_URL || "*").trim().replace(/\/+$/, "");
app.use(cors({ origin: FRONTEND_URL }));
app.use(express.json({ limit: "10kb" }));

// ---------- Helpers ----------
// The browser creates a random id and sends it in a header; it keeps each visitor's uploads separate.
function getSessionId(req) {
  const id = req.get("x-session-id") || "";
  return /^[a-zA-Z0-9-]{16,64}$/.test(id) ? id : null;
}

const askLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many questions. Please wait a few minutes." },
});

const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many uploads. Please try again later." },
});

const upload = multer({
  storage: multer.memoryStorage(), // file stays in memory, nothing is written to disk
  limits: { fileSize: 2 * 1024 * 1024, files: 1 }, // 2 MB
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if ([".txt", ".md", ".pdf"].includes(ext)) return cb(null, true);
    const err = new Error("Only .txt, .md and .pdf files are allowed.");
    err.isUserError = true;
    cb(err);
  },
});

// ---------- Routes ----------
app.get("/", (req, res) => res.send("RAG chatbot API is running"));
app.get("/health", (req, res) => res.json({ status: "ok" }));

// Ask a question
app.post("/api/ask", askLimiter, async (req, res) => {
  const question = (req.body?.question || "").trim();
  if (!question) return res.status(400).json({ error: "Question is required." });
  if (question.length > 500)
    return res.status(400).json({ error: "Question is too long (max 500 characters)." });

  try {
    const result = await askQuestion(question, getSessionId(req));
    res.json(result);
  } catch (err) {
    console.error("ask error:", err.message);
    res.status(500).json({ error: "Something went wrong while answering. Please try again." });
  }
});

// Upload a document (.txt, .md or .pdf) and index it for this visitor
app.post("/api/upload", uploadLimiter, upload.single("file"), async (req, res) => {
  const owner = getSessionId(req);
  if (!owner) return res.status(400).json({ error: "Missing session id." });
  if (!req.file) return res.status(400).json({ error: "Please choose a file." });

  try {
    const fileName = path.basename(req.file.originalname).slice(0, 100);
    const ext = path.extname(fileName).toLowerCase();

    let text;
    if (ext === ".pdf") {
      const data = await pdfParse(req.file.buffer);
      text = data.text;
    } else {
      text = req.file.buffer.toString("utf-8");
    }
    text = (text || "").trim();

    if (!text) {
      return res
        .status(400)
        .json({ error: "No readable text found. Scanned PDFs and images are not supported." });
    }

    await deleteDocument(fileName, owner); // clear older chunks if this file was uploaded before
    const chunks = await ingestDocument(fileName, text, owner);
    res.json({ fileName, chunks });
  } catch (err) {
    if (err.isUserError) return res.status(400).json({ error: err.message });
    console.error("upload error:", err.message);
    res.status(500).json({ error: "Could not process the file. Please try again." });
  }
});

// Delete one of this visitor's uploaded documents
app.delete("/api/documents", async (req, res) => {
  const owner = getSessionId(req);
  if (!owner) return res.status(400).json({ error: "Missing session id." });

  const fileName = path.basename(String(req.body?.fileName || ""));
  if (!fileName) return res.status(400).json({ error: "fileName is required." });

  try {
    await deleteDocument(fileName, owner);
    res.json({ deleted: fileName });
  } catch (err) {
    console.error("delete error:", err.message);
    res.status(500).json({ error: "Could not delete the document." });
  }
});

// Handles upload errors (file too large, wrong type) and anything unexpected
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    const msg = err.code === "LIMIT_FILE_SIZE" ? "File too large (max 2 MB)." : "Upload failed.";
    return res.status(400).json({ error: msg });
  }
  if (err.isUserError) return res.status(400).json({ error: err.message });
  console.error("server error:", err.message);
  res.status(500).json({ error: "Server error." });
});


app.listen(PORT, () => console.log(`Server running on port ${PORT}`));