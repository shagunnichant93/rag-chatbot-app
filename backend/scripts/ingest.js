import "dotenv/config";
import fs from "fs";
import path from "path";
import { ingestDocument } from "../src/rag.js";

const DOCS_DIR = path.join(process.cwd(), "docs");

async function main() {
  const files = fs.readdirSync(DOCS_DIR).filter((f) => /\.(txt|md)$/.test(f));
  if (files.length === 0) {
    console.log("No .txt or .md files found in backend/docs");
    return;
  }
  for (const file of files) {
    const text = fs.readFileSync(path.join(DOCS_DIR, file), "utf-8");
    // "public" means every visitor can search these documents
    const count = await ingestDocument(file, text, "public");
    console.log(`Ingested ${file}: ${count} chunk(s)`);
  }
  console.log("Done! Your documents are now stored in Pinecone.");
}

main().catch((err) => {
  console.error("Ingest failed:", err.message);
  process.exit(1);
});