import "dotenv/config";
import { Pinecone } from "@pinecone-database/pinecone";

const pinecone = new Pinecone({ apiKey: process.env.PINECONE_API_KEY });
const name = process.env.PINECONE_INDEX || "rag-chatbot";

async function main() {
  const existing = await pinecone.listIndexes();
  if (existing.indexes?.some((i) => i.name === name)) {
    console.log(`Index "${name}" already exists. Nothing to do.`);
    return;
  }
  console.log(`Creating index "${name}" (this takes up to a minute)...`);
  await pinecone.createIndex({
    name,
    dimension: 768,
    metric: "cosine",
    spec: { serverless: { cloud: "aws", region: "us-east-1" } },
    waitUntilReady: true,
  });
  console.log("Index created and ready.");
}

main().catch((err) => {
  console.error("Create index failed:", err.message);
  process.exit(1);
});