const form = document.getElementById("form");
const input = document.getElementById("input");
const sendBtn = document.getElementById("send");
const messages = document.getElementById("messages");
const statusBar = document.getElementById("status");

const fileInput = document.getElementById("fileInput");
const uploadBtn = document.getElementById("uploadBtn");
const uploadMsg = document.getElementById("uploadMsg");
const docsList = document.getElementById("docs");

const API = window.API_URL;
const MAX_FILE_SIZE = 2 * 1024 * 1024;

// A random id for this browser. It keeps your uploads private to you.
function getSessionId() {
  let id = localStorage.getItem("sessionId");
  if (!id) {
    id =
      (window.crypto && crypto.randomUUID && crypto.randomUUID()) ||
      Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
    localStorage.setItem("sessionId", id);
  }
  return id;
}
const SESSION_ID = getSessionId();
const authHeaders = (extra = {}) => ({ "x-session-id": SESSION_ID, ...extra });

// ---------- Chat ----------
function addMessage(text, type, sources) {
  const div = document.createElement("div");
  div.className = "msg " + type;
  div.textContent = text;
  if (sources && sources.length) {
    const names = [...new Set(sources.map((s) => s.source))].join(", ");
    const small = document.createElement("div");
    small.className = "sources";
    small.textContent = "Sources: " + names;
    div.appendChild(small);
  }
  messages.appendChild(div);
  messages.scrollTop = messages.scrollHeight;
  return div;
}

// Wake up the backend (free hosting sleeps when idle)
fetch(API + "/health").catch(() => {});

async function ask(question) {
  addMessage(question, "user");
  const thinking = addMessage("Thinking...", "bot");
  sendBtn.disabled = true;
  statusBar.style.display = "block";

  try {
    const res = await fetch(API + "/api/ask", {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ question }),
    });
    const data = await res.json();
    thinking.remove();
    if (!res.ok) {
      addMessage(data.error || "Request failed.", "bot error");
    } else {
      // Do not show "Sources:" when the bot says it does not know
      const reply = (data.answer || "").replace(/[\u2018\u2019]/g, "'").trim();
      const dontKnow = /^\s*i don't know based on the documents|i don't know based on the documents[\s.!]*$/i.test(reply);
      addMessage(data.answer, "bot", dontKnow ? [] : data.sources);
    }
  } catch (err) {
    thinking.remove();
    addMessage("Cannot reach the server. Please try again in a minute.", "bot error");
  } finally {
    sendBtn.disabled = false;
    statusBar.style.display = "none";
    input.focus();
  }
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  const q = input.value.trim();
  if (!q) return;
  input.value = "";
  ask(q);
});

document.querySelectorAll(".hint").forEach((el) =>
  el.addEventListener("click", () => ask(el.textContent))
);

// ---------- My uploaded documents ----------
function loadDocs() {
  try {
    return JSON.parse(localStorage.getItem("docs") || "[]");
  } catch {
    return [];
  }
}
let docs = loadDocs();

function saveDocs() {
  localStorage.setItem("docs", JSON.stringify(docs));
}

function showUploadMsg(text, isError = false) {
  uploadMsg.textContent = text;
  uploadMsg.className = "upload-msg" + (isError ? " error" : "");
}

function renderDocs() {
  docsList.innerHTML = "";
  docs.forEach((d) => {
    const li = document.createElement("li");

    const label = document.createElement("span");
    label.className = "doc-name";
    label.textContent = d.name;
    const meta = document.createElement("span");
    meta.className = "doc-meta";
    meta.textContent = `${d.chunks} chunk(s)`;
    label.appendChild(meta);

    const del = document.createElement("button");
    del.type = "button";
    del.className = "btn-del";
    del.textContent = "Remove";
    del.addEventListener("click", () => removeDoc(d.name, del));

    li.appendChild(label);
    li.appendChild(del);
    docsList.appendChild(li);
  });
}

async function removeDoc(name, button) {
  button.disabled = true;
  try {
    const res = await fetch(API + "/api/documents", {
      method: "DELETE",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ fileName: name }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      showUploadMsg(data.error || "Could not remove the document.", true);
      button.disabled = false;
      return;
    }
    docs = docs.filter((d) => d.name !== name);
    saveDocs();
    renderDocs();
    showUploadMsg(`Removed "${name}".`);
  } catch {
    showUploadMsg("Cannot reach the server. Please try again.", true);
    button.disabled = false;
  }
}

uploadBtn.addEventListener("click", async () => {
  const file = fileInput.files[0];
  if (!file) return showUploadMsg("Choose a .txt, .md or .pdf file first.", true);
  if (file.size > MAX_FILE_SIZE) return showUploadMsg("File is too large (max 2 MB).", true);

  const formData = new FormData();
  formData.append("file", file);

  uploadBtn.disabled = true;
  statusBar.style.display = "block";
  showUploadMsg("Uploading and indexing... this can take a few seconds.");

  try {
    const res = await fetch(API + "/api/upload", {
      method: "POST",
      headers: authHeaders(), // do not set Content-Type here, the browser sets it for file uploads
      body: formData,
    });
    const data = await res.json();
    if (!res.ok) {
      showUploadMsg(data.error || "Upload failed.", true);
      return;
    }
    docs = docs.filter((d) => d.name !== data.fileName);
    docs.push({ name: data.fileName, chunks: data.chunks });
    saveDocs();
    renderDocs();
    fileInput.value = "";
    showUploadMsg(`Indexed "${data.fileName}". You can now ask questions about it.`);
  } catch {
    showUploadMsg("Cannot reach the server. Please try again in a minute.", true);
  } finally {
    uploadBtn.disabled = false;
    statusBar.style.display = "none";
  }
});

renderDocs();