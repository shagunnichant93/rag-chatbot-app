// Uses your laptop's backend when testing locally, and the deployed backend online.

const isLocal =
  location.protocol === "file:" ||
  location.hostname === "localhost" ||
  location.hostname === "127.0.0.1";

window.API_URL = isLocal
  ? "http://localhost:5000"
  : "https://rag-chatbot-app-w3l2.onrender.com";