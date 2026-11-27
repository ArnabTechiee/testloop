// Shared helpers for TestLoop pages.

const LOGO = `<svg viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <rect width="32" height="32" rx="8" fill="#0f766e"/>
  <path d="M22.5 11.5A8 8 0 1 0 24 16" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/>
  <path d="M24.5 8.5v4h-4" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M12.5 16.2l2.4 2.4 4.6-4.8" stroke="#8fd3c9" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

function getKey() {
  try { return localStorage.getItem("tl_key"); } catch { return null; }
}
function setKey(k) {
  try { k ? localStorage.setItem("tl_key", k) : localStorage.removeItem("tl_key"); } catch {}
}
function logout() {
  setKey(null);
  location.href = "/";
}

async function api(path, options = {}) {
  const headers = { "content-type": "application/json", ...(options.headers || {}) };
  const key = getKey();
  if (key) headers["x-api-key"] = key;
  const res = await fetch(path, { ...options, headers });
  if (res.status === 401 && !path.startsWith("/api/public")) {
    setKey(null);
    location.href = "/?expired=1";
    throw new Error("Not logged in");
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

let toastTimer;
function toast(msg) {
  let el = document.getElementById("toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "toast";
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2200);
}

async function copyText(text, label = "Copied") {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  toast(label);
}

function timeAgo(iso) {
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
}

function fmtDuration(sec) {
  if (sec === null || sec === undefined) return "—";
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function barClass(pct) {
  if (pct === null || pct === undefined) return "";
  if (pct < 50) return "low";
  if (pct < 75) return "mid";
  return "";
}

function renderTopbar(rightHtml = "") {
  const el = document.getElementById("topbar");
  if (!el) return;
  el.className = "topbar";
  el.innerHTML = `<a class="brand" href="/">${LOGO}<span>TestLoop</span></a><div class="right">${rightHtml}</div>`;
}
