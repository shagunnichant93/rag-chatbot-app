const form = document.getElementById("form");
const input = document.getElementById("input");
const sendBtn = document.getElementById("send");
const messages = document.getElementById("messages");
const statusBar = document.getElementById("status");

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
fetch(window.API_URL + "/health").catch(() => {});

async function ask(question) {
  addMessage(question, "user");
  const thinking = addMessage("Thinking...", "bot");
  sendBtn.disabled = true;
  statusBar.style.display = "block";

  try {
    const res = await fetch(window.API_URL + "/api/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question }),
    });
    const data = await res.json();
    thinking.remove();
    if (!res.ok) {
      addMessage(data.error || "Request failed.", "bot error");
    } else {
      addMessage(data.answer, "bot", data.sources);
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