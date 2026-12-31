# Document Q&A Chatbot (RAG)

A chatbot that answers questions **only from documents**, using an LLM, embeddings and retrieval (RAG). Visitors can also upload their own `.txt`, `.md` or `.pdf` file and ask questions about it.

- Live app: https://rag-chatbot-app-frontend.vercel.app/
- Live API health check: https://rag-chatbot-app-w3l2.onrender.com/health

> The free backend sleeps after 15 minutes without traffic, so the first request can take about a minute.

## Features

- Answers come only from your documents, with the source files shown
- Says "I don't know based on the documents." (and shows no sources) when the answer is not there
- Similarity score threshold: clearly unrelated questions are rejected before the AI is called
- Upload `.txt`, `.md` and text-based `.pdf` files (max 2 MB) and remove them again
- Each visitor's uploads are private to their browser
- Rate limits protect the free API quotas

## How it works

```
INGEST (sample docs or an upload):
  file -> text -> overlapping chunks -> embeddings (Gemini) -> Pinecone (tagged with an owner)

ASK:
  question -> embedding -> Pinecone top 4 chunks (public docs + this visitor's uploads)
  -> drop chunks scoring below MIN_SCORE -> Gemini answers using only the remaining chunks
  -> answer + sources (no sources if the bot says it does not know)
```

## Tech stack

Node.js 20+, Express, Multer (uploads), pdf-parse (PDF text), Google Gemini API (embeddings and answers), Pinecone (vector database), plain HTML/CSS/JavaScript frontend. Hosted on Render (backend) and Vercel (frontend).

## Project structure

```
backend/
  src/server.js             Express API: /health, /api/ask, /api/upload, /api/documents
  src/rag.js                chunking, embeddings, Pinecone search, score threshold, answer
  scripts/create-index.js   creates the Pinecone index (run once)
  scripts/ingest.js         loads backend/docs into Pinecone
  docs/                     sample documents
  .env.example              list of settings (copy it to .env)
frontend/
  index.html, app.js, config.js
```

## Setup (run it on your laptop)

Use Git Bash on Windows, or any terminal on Mac and Linux.

### 1. Install the tools

- **Node.js 20 or newer.** Check with `node -v`
- **Git.** Check with `git --version`
- A free **Google account** and a free **Pinecone account**

### 2. Get the code and install packages

```bash
git clone https://github.com/YOUR-USERNAME/rag-chatbot-app.git
cd rag-chatbot-app/backend
npm install
```

You should see "added ... packages" and no red errors.

### 3. Get your two API keys

1. **Gemini key.** Open https://aistudio.google.com and sign in. Click **Get API key**, then **Create API key**, and copy it.
2. **Pinecone key.** Open https://app.pinecone.io and sign up. Open **API keys** in the menu and copy the default key.

### 4. Create your `.env` file

Still inside the `backend` folder:

```bash
cp .env.example .env
```

Open `backend/.env` in an editor and replace the two placeholder keys with your real ones. The other lines can stay as they are. Rules: no quotes, no spaces around `=`, save the file.

> `.env` holds secrets. It is git-ignored, so never commit it or paste it anywhere.

### 5. Create the Pinecone index (once)

```bash
npm run create-index
```

Expected: `Index created and ready.` (it takes up to a minute). It makes an index named `rag-chatbot` with 768 dimensions and cosine similarity.

### 6. Load the sample documents (once)

```bash
npm run ingest
```

Expected: `Ingested company.txt: 1 chunk(s)` and `Done!`

### 7. Start the backend

```bash
npm start
```

Expected: `Server running on port 5000`. Open http://localhost:5000/health and you should see `{"status":"ok"}`. Keep this terminal open.

### 8. Open the frontend

Open `frontend/index.html` in your browser (double-click it). Opened from your computer, it talks to `http://localhost:5000` automatically.

### 9. Try it

- Ask "What is the return policy?" and you should get an answer with "Sources: company.txt".
- Ask "What is the capital of Mars?" and you should get "I don't know based on the documents." with no sources.
- Upload a `.txt` file, then ask something that is in it.

## Settings (`backend/.env`)

| Name | Required | What it does |
|---|---|---|
| `GEMINI_API_KEY` | Yes | Key from Google AI Studio |
| `PINECONE_API_KEY` | Yes | Key from Pinecone |
| `PINECONE_INDEX` | Yes | Index name, `rag-chatbot` |
| `GEMINI_CHAT_MODEL` | No | Model that writes answers. Names change, see aistudio.google.com if you get "model not found" |
| `MIN_SCORE` | No | Similarity threshold from 0 to 1. Default `0.45`. `0` turns it off |
| `FRONTEND_URL` | No | Website allowed to call the API. `*` locally. Online: your exact frontend address, https, no trailing slash |
| `PORT` | No | Local port, default 5000 (Render sets its own) |

## Tuning `MIN_SCORE`

Pinecone gives every chunk a similarity score. Chunks below `MIN_SCORE` are ignored. If none are left, the bot answers "I don't know" without calling the AI, which is faster and saves quota. If `MIN_SCORE` is too high, good questions get rejected. If it is too low, the filter does nothing.

1. Put `MIN_SCORE=0` in `backend/.env` and restart `npm start`. The filter is now off.
2. Ask about 5 questions whose answers ARE in your documents and 5 that are NOT, such as "What is the capital of Mars?".
3. After each question, the terminal prints a line like `top scores: 0.71, 0.64, 0.52, 0.41`. Write down the **first** number.
4. Choose a value between the highest score of the off-topic questions and the lowest score of the on-topic ones. If the two groups overlap, choose the lower value, because the AI already refuses well.
5. Set that value as `MIN_SCORE` in `backend/.env`, and in Render under **Environment**, then restart.

A question on the same topic whose answer is missing (for example "Who is the CEO?" when no document names one) still scores high. The instructions given to the AI handle that case.

## API

| Method | Endpoint | Description |
|---|---|---|
| GET | `/health` | Health check |
| POST | `/api/ask` | Body `{ "question": "..." }`, returns `{ answer, sources }` |
| POST | `/api/upload` | Form-data field `file` (.txt, .md, .pdf, max 2 MB). Header `x-session-id` required |
| DELETE | `/api/documents` | Body `{ "fileName": "..." }`. Header `x-session-id` required |

## Deploy

**Backend on Render** (free)
1. **New**, then **Web Service**, and pick this repo.
2. Root Directory `backend`, Build Command `npm install`, Start Command `npm start`, Instance type **Free**.
3. Under **Environment**, add the settings from the table above (not `PORT`). Set `FRONTEND_URL` to your frontend address.
4. When it says **Live**, open `/health`.

**Frontend on Vercel** (free)
1. **Add New**, then **Project**, and pick this repo.
2. Root Directory `frontend`, Framework Preset **Other**, build command empty.
3. In `frontend/config.js`, set the online address to your Render backend URL, then push.

Every `git push` to `main` redeploys both.

## Troubleshooting

| Problem | Fix |
|---|---|
| `ERR_CONNECTION_REFUSED` on localhost | The backend is not running. Run `npm start` in `backend` |
| CORS error in the browser | `FRONTEND_URL` must exactly equal your frontend address (https, no trailing `/`) |
| `API key not valid` | Check `GEMINI_API_KEY` in `.env`, with no quotes or spaces |
| Index not found, or a dimension error | Delete the index in Pinecone and run `npm run create-index` |
| Sample questions answer "I don't know" | Run `npm run ingest`, or lower `MIN_SCORE` |
| Good questions answer "I don't know" | `MIN_SCORE` is too high. See "Tuning MIN_SCORE" |
| "Model not found" | Set `GEMINI_CHAT_MODEL` to a current model name |
| "Could not process the file" | Open Render, then **Logs**, and read the line starting `upload error:` |

## Limitations

- Scanned PDFs and images are not supported (no OCR)
- Uploads belong to a browser: clearing site data loses access to earlier uploads
- Free hosting sleeps when idle, and free API limits can change