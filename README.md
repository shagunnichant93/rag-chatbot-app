# Document Q&A Chatbot (RAG)

Answers questions from documents using LLM, embeddings and retrieval (RAG).

- Frontend: https://rag-chatbot-app-1.onrender.com
- Backend: https://rag-chatbot-app-w3l2.onrender.com/health

## Stack
Node.js, Express, Gemini API (embeddings + LLM), Pinecone (vector DB), HTML/JS frontend, Render hosting.

## How it works
INGEST: documents -> chunks -> embeddings -> Pinecone
ASK: question -> embedding -> top 4 chunks from Pinecone -> Gemini answers using only those chunks

## Run locally
1. Create a Pinecone index (name `rag-chatbot`, dimension 768, cosine)
2. `cd backend && npm install`
3. Copy `.env.example` to `.env` and add your keys
4. `npm run ingest` then `npm start`
5. Open `frontend/index.html`