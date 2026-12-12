// CGent service worker.
// 1. Pass-through fetch handler so Android Chrome treats the app as a full PWA with share_target,
//    while never caching private /news pages or authenticated API responses.
// 2. Bounded Cache API (LRU, max 80 entries) for external news cover images (`destination === "image"`)
//    so covers stay instant across PWA reloads without filling device storage.
// 3. Quick share: answers the share_target POST (/share/quick) itself. It sends the link to /api/ingest
//    right away (kept alive with waitUntil, so closing the window early does not lose it), and returns a
//    tiny static page instead of booting the Next.js app. Links that fail on network/5xx wait in
//    IndexedDB and are retried with Background Sync.

const SHARE_QUICK_PATH = "/share/quick";
const SHARE_STATUS_PATH = "/share/quick/status";
const SHARE_PAGE_PATH = "/share";
const INGEST_PATH = "/api/ingest";
const SOURCES_PATH = "/api/news/sources";
const NEWS_PATH = "/news";
const MAX_SHARE_URL_LENGTH = 2048;
const QUEUE_DB_NAME = "crisne-share";
const QUEUE_STORE = "queue";
const RETRY_SYNC_TAG = "crisne-share-retry";
const MAX_TRACKED_SHARES = 20;
const THUMB_CACHE_PREFIX = "cgent-news-thumb-";
const THUMB_CACHE_NAME = "cgent-news-thumb-v1";
const MAX_CACHED_THUMBS = 80;

/** share id -> Promise<ShareResult>, read by the status endpoint the share page polls once. */
const pendingShares = new Map();

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(Promise.all([self.clients.claim(), pruneStaleThumbCaches()]));
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) {
    if (isCacheableExternalImage(event.request, url)) {
      event.respondWith(handleExternalImageCache(event));
    }
    return;
  }

  if (event.request.method === "POST" && url.pathname === SHARE_QUICK_PATH) {
    event.respondWith(handleQuickShare(event));
    return;
  }
  if (event.request.method !== "GET") return;
  if (url.pathname === SHARE_STATUS_PATH) {
    event.respondWith(handleShareStatus(url));
    return;
  }
  if (url.pathname.startsWith("/api/") || url.pathname === SHARE_PAGE_PATH) return;
  event.respondWith(fetch(event.request));
});

function isCacheableExternalImage(request, url) {
  return (
    request.method === "GET" &&
    request.destination === "image" &&
    (url.protocol === "https:" || url.protocol === "http:")
  );
}

async function handleExternalImageCache(event) {
  if (typeof caches === "undefined") {
    return fetch(event.request);
  }
  let cache = null;
  try {
    cache = await caches.open(THUMB_CACHE_NAME);
    const cached = await cache.match(event.request);
    if (cached) return cached;
  } catch {
    cache = null;
  }

  const response = await fetch(event.request);
  if (cache && response && (response.ok || response.type === "opaque")) {
    event.waitUntil(putThumbWithLru(cache, event.request, response.clone()));
  }
  return response;
}

async function putThumbWithLru(cache, request, response) {
  try {
    await cache.put(request, response);
    const keys = await cache.keys();
    if (keys.length > MAX_CACHED_THUMBS) {
      const excess = keys.length - MAX_CACHED_THUMBS;
      await Promise.all(keys.slice(0, excess).map((key) => cache.delete(key)));
    }
  } catch {
    // Ignore storage quota errors on constrained mobile devices
  }
}

async function pruneStaleThumbCaches() {
  if (typeof caches === "undefined") return;
  try {
    const names = await caches.keys();
    await Promise.all(
      names
        .filter((name) => name.startsWith(THUMB_CACHE_PREFIX) && name !== THUMB_CACHE_NAME)
        .map((name) => caches.delete(name))
    );
  } catch {
    // Ignore cache cleanup errors
  }
}

self.addEventListener("sync", (event) => {
  if (event.tag === RETRY_SYNC_TAG) {
    event.waitUntil(flushQueue());
  }
});

// ---------- URL parsing (mirrors app/(news)/share/page.tsx) ----------

function isSafeHttpUrl(raw) {
  if (raw.length > MAX_SHARE_URL_LENGTH) return false;
  try {
    const parsed = new URL(raw);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
}

/** First plausible http(s) URL in a shared field ("Check this out: https://..." included). */
function extractUrl(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (isSafeHttpUrl(trimmed)) return trimmed;
  const match = trimmed.match(/https?:\/\/[^\s]+/);
  return match && isSafeHttpUrl(match[0]) ? match[0] : null;
}

// ---------- Sending ----------

/**
 * @typedef {{ state: "saved" | "duplicate" | "queued" | "auth" | "rejected" | "unknown", message?: string }} ShareResult
 * @typedef {{ state: "saved" | "duplicate" | "auth" | "rejected" | "offline" | "server-error", message?: string }} SendResult
 */

/** @returns {Promise<SendResult>} */
async function sendToInbox(link) {
  let res;
  try {
    res = await fetch(INGEST_PATH, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: link, origin: "share" }),
    });
  } catch {
    return { state: "offline" };
  }

  const data = await res.json().catch(() => null);
  if (res.status === 401) return { state: "auth" };
  if (res.ok) {
    const result = { state: data && data.status === "duplicate" ? "duplicate" : "saved" };
    if (data && data.tiktokProfile && typeof data.tiktokProfile === "object") {
      result.tiktokProfile = data.tiktokProfile;
    }
    return result;
  }
  if (res.status >= 500) return { state: "server-error" };
  return { state: "rejected", message: data && typeof data.error === "string" ? data.error : undefined };
}

/** @returns {Promise<ShareResult>} */
async function shareLink(link) {
  const sent = await sendToInbox(link);
  if (sent.state !== "offline" && sent.state !== "server-error") return sent;

  const stored = await enqueue(link);
  if (!stored) return { state: "rejected", message: "Không gửi được và không lưu tạm được link." };
  await requestRetry();
  return { state: "queued", message: sent.state === "offline" ? "offline" : "server" };
}

// ---------- Retry queue (IndexedDB + Background Sync) ----------

function openQueue() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(QUEUE_DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(QUEUE_STORE, { keyPath: "url" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withQueue(mode, run) {
  const db = await openQueue();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(QUEUE_STORE, mode);
    const request = run(tx.objectStore(QUEUE_STORE));
    tx.oncomplete = () => {
      db.close();
      resolve(request ? request.result : undefined);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

async function enqueue(link) {
  if (typeof indexedDB === "undefined") return false;
  try {
    await withQueue("readwrite", (store) => store.put({ url: link, queuedAt: Date.now() }));
    return true;
  } catch {
    return false;
  }
}

async function requestRetry() {
  try {
    if (self.registration && self.registration.sync) {
      await self.registration.sync.register(RETRY_SYNC_TAG);
    }
  } catch {
    // Background Sync unsupported: the next quick share flushes the queue instead
  }
}

/** Sends every queued link. Rejects while some are still undeliverable so Background Sync retries later. */
async function flushQueue() {
  if (typeof indexedDB === "undefined") return;
  const queued = (await withQueue("readonly", (store) => store.getAll())) || [];
  let pending = 0;
  for (const entry of queued) {
    const sent = await sendToInbox(entry.url);
    if (sent.state === "offline" || sent.state === "server-error" || sent.state === "auth") {
      pending += 1;
      continue;
    }
    await withQueue("readwrite", (store) => store.delete(entry.url));
  }
  if (pending > 0) throw new Error(`${pending} shared link(s) still waiting`);
}

// ---------- Quick share handlers ----------

function newShareId() {
  if (self.crypto && typeof self.crypto.randomUUID === "function") return self.crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function trackShare(id, job) {
  pendingShares.set(id, job);
  while (pendingShares.size > MAX_TRACKED_SHARES) {
    pendingShares.delete(pendingShares.keys().next().value);
  }
}

function stripPlatformTitleSuffix(text) {
  const suffixes = ["youtube", "tiktok", "facebook", "instagram"];
  const seps = { "-": 1, "|": 1, "•": 1, "·": 1 };
  const lower = text.toLowerCase();
  for (const suffix of suffixes) {
    if (!lower.endsWith(suffix)) continue;
    let i = text.length - suffix.length - 1;
    while (i >= 0 && text[i] === " ") i -= 1;
    if (i >= 0 && seps[text[i]]) {
      i -= 1;
      while (i >= 0 && text[i] === " ") i -= 1;
      if (i >= 0) return text.slice(0, i + 1);
    }
  }
  return text;
}

function extractCaption(title, text) {
  const candidates = [title, text];
  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue;
    const joined = candidate
      .split(/\s+/)
      .filter((token) => token.length > 0 && !/^https?:\/\//i.test(token))
      .join(" ")
      .trim();
    const cleaned = stripPlatformTitleSuffix(joined);
    if (cleaned.length < 3) continue;
    return cleaned.length > 120 ? `${cleaned.slice(0, 119).trimEnd()}…` : cleaned;
  }
  return null;
}

async function handleQuickShare(event) {
  let form = null;
  try {
    form = await event.request.formData();
  } catch {
    form = null;
  }
  const field = (name) => {
    const value = form ? form.get(name) : null;
    return typeof value === "string" ? value : null;
  };
  const title = field("title");
  const text = field("text");
  const link = extractUrl(field("url")) || extractUrl(text);
  const caption = link ? extractCaption(title, text) : null;

  // Old queued links get another chance whenever the Owner shares something
  event.waitUntil(flushQueue().catch(() => {}));

  if (!link) return renderSharePage({ id: null, link: null, caption: null });

  const id = newShareId();
  const job = shareLink(link);
  trackShare(id, job);
  event.waitUntil(job);
  return renderSharePage({ id, link, caption });
}

async function handleShareStatus(url) {
  const job = pendingShares.get(url.searchParams.get("id") || "");
  /** @type {ShareResult} */
  const result = job ? await job.catch(() => ({ state: "unknown" })) : { state: "unknown" };
  return new Response(JSON.stringify(result), {
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

// ---------- Static share page ----------

function renderSharePage(boot) {
  const bootJson = JSON.stringify({
    ...boot,
    statusPath: SHARE_STATUS_PATH,
    sharePagePath: SHARE_PAGE_PATH,
    sourcesPath: SOURCES_PATH,
    newsPath: NEWS_PATH,
  }).replace(/</g, "\\u003c");

  // Function replacer: a shared URL may contain "$&" or "$1", which a string replacement would expand
  return new Response(SHARE_PAGE_HTML.replace("__BOOT__", () => bootJson), {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

const SHARE_PAGE_HTML = `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#07080C">
<meta name="robots" content="noindex">
<title>Lưu vào CGent</title>
<style>
  :root {
    color-scheme: dark;
    --bg: #07080c;
    --card: #0f131d;
    --glass: rgba(15, 19, 29, 0.92);
    --ink: #f8fafc;
    --muted: #94a3b8;
    --line: rgba(148, 163, 184, 0.18);
    --btn-muted: #161c2a;
    --brand: #0ea5e9;
    --brand-bright: #38bdf8;
    --brand-sky: #7dd3fc;
    --brand-soft: rgba(56, 189, 248, 0.14);
    --brand-border: rgba(56, 189, 248, 0.36);
    --ok: #10b981;
    --ok-soft: rgba(16, 185, 129, 0.15);
    --ok-border: rgba(16, 185, 129, 0.38);
    --warn: #f59e0b;
    --warn-soft: rgba(245, 158, 11, 0.16);
    --danger: #f87171;
    --danger-soft: rgba(248, 113, 113, 0.15);
  }
  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  html, body {
    margin: 0;
    height: 100%;
    background: var(--bg);
    color: var(--ink);
    overscroll-behavior: none;
  }
  body {
    font: 15px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    min-height: 100dvh;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    touch-action: manipulation;
  }
  .stage {
    position: relative;
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: max(24px, env(safe-area-inset-top)) 20px 20px;
    overflow: hidden;
    user-select: none;
  }
  .dots {
    position: absolute;
    inset: 0;
    pointer-events: none;
    background-image: radial-gradient(rgba(56, 189, 248, 0.16) 1px, transparent 1px);
    background-size: 18px 18px;
    mask-image: radial-gradient(circle at 50% 44%, rgba(0, 0, 0, 0.85) 0%, transparent 68%);
    -webkit-mask-image: radial-gradient(circle at 50% 44%, rgba(0, 0, 0, 0.85) 0%, transparent 68%);
  }
  .orbit-wrap {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .sonar {
    position: absolute;
    width: 96px;
    height: 96px;
    border-radius: 50%;
    pointer-events: none;
    border: 1.5px solid rgba(56, 189, 248, 0.34);
    animation: sonar 1.9s cubic-bezier(0.16, 1, 0.3, 1) infinite;
    transition: opacity 220ms ease-out;
  }
  .sonar-2 {
    border-color: rgba(14, 165, 233, 0.28);
    animation-delay: 0.95s;
  }
  .confirm-ring {
    position: absolute;
    width: 96px;
    height: 96px;
    border-radius: 50%;
    pointer-events: none;
    border: 2px solid var(--ok);
    opacity: 0;
    transform: scale(0.92);
  }
  body[data-state="saved"] .confirm-ring,
  body[data-state="duplicate"] .confirm-ring,
  body[data-state="unknown"] .confirm-ring {
    animation: confirmBurst 480ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
  }
  .medallion {
    position: relative;
    width: 96px;
    height: 96px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    border: 1px solid var(--line);
    background: radial-gradient(circle, rgba(56, 189, 248, 0.14) 0%, var(--card) 72%);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 16px 36px -14px rgba(14, 165, 233, 0.3);
    transition: border-color 240ms ease-out, box-shadow 260ms ease-out;
  }
  body[data-state="saved"] .medallion,
  body[data-state="duplicate"] .medallion,
  body[data-state="unknown"] .medallion {
    border-color: var(--ok-border);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 16px 36px -14px rgba(16, 185, 129, 0.32);
  }
  body[data-state="queued"] .medallion { border-color: rgba(245, 158, 11, 0.42); }
  body[data-state="auth"] .medallion,
  body[data-state="rejected"] .medallion,
  body[data-state="nolink"] .medallion {
    border-color: rgba(248, 113, 113, 0.42);
    background: radial-gradient(circle, rgba(248, 113, 113, 0.14) 0%, var(--card) 72%);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06), 0 14px 32px -14px rgba(248, 113, 113, 0.28);
  }
  .orbit-beam {
    position: absolute;
    inset: -4px;
    border-radius: 50%;
    pointer-events: none;
    background: conic-gradient(from 0deg, transparent 0deg, transparent 225deg, rgba(14, 165, 233, 0.82) 320deg, #38bdf8 360deg);
    -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 2px));
    mask: radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 2px));
    animation: turn 1.15s linear infinite;
    transition: opacity 220ms ease-out;
  }
  .medallion .mark-slot, .medallion .ok, .medallion .wait, .medallion .bad {
    grid-area: 1 / 1;
    transition: opacity 240ms cubic-bezier(0.22, 1, 0.36, 1), transform 280ms cubic-bezier(0.34, 1.56, 0.64, 1);
  }
  .medallion .mark-slot {
    width: 76px;
    height: 76px;
    border-radius: 50%;
    overflow: hidden;
    display: block;
    opacity: 1;
    transform: scale(1);
    background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 128 128' fill='none'%3E%3Ccircle cx='64' cy='64' r='64' fill='%2307080C'/%3E%3Ccircle cx='64' cy='64' r='63.25' stroke='%2338BDF8' stroke-opacity='0.38' stroke-width='1.5'/%3E%3Cpath d='M92.47 36.57A41 41 0 1 0 92.47 91.43L80.95 81.06A25.5 25.5 0 1 1 80.95 46.94Z' fill='%23E2E8F0' fill-opacity='0.88'/%3E%3Cpath d='M96 59L103 68C101.6 76.2 97.6 83.2 91.8 88.2L85.4 81.8C89.4 77.8 92.1 73.2 93.2 68Z' fill='%230284C7'/%3E%3Cpath d='M64 59H96L103 68H73Z' fill='%2338BDF8'/%3E%3C/svg%3E") center / contain no-repeat;
  }
  .medallion .mark {
    width: 76px;
    height: 76px;
    border-radius: 50%;
    object-fit: contain;
    display: block;
  }
  .medallion svg { width: 36px; height: 36px; }
  .medallion .ok, .medallion .wait, .medallion .bad { width: 40px; height: 40px; opacity: 0; transform: scale(0.82); pointer-events: none; }
  .medallion .ok path { stroke-dasharray: 28; stroke-dashoffset: 28; }
  body[data-state="saved"] .medallion .ok path,
  body[data-state="duplicate"] .medallion .ok path,
  body[data-state="unknown"] .medallion .ok path {
    animation: checkDraw 280ms cubic-bezier(0.22, 1, 0.36, 1) 40ms forwards;
  }
  body:not([data-state="sending"]):not([data-state="opening"]) .orbit-beam,
  body:not([data-state="sending"]):not([data-state="opening"]) .sonar {
    opacity: 0;
    animation-play-state: paused;
  }
  body[data-state="saved"] .mark-slot,
  body[data-state="duplicate"] .mark-slot,
  body[data-state="unknown"] .mark-slot,
  body[data-state="queued"] .mark-slot,
  body[data-state="auth"] .mark-slot,
  body[data-state="rejected"] .mark-slot,
  body[data-state="nolink"] .mark-slot { opacity: 0; transform: scale(0.84); }
  body[data-state="saved"] .ok,
  body[data-state="duplicate"] .ok,
  body[data-state="unknown"] .ok { opacity: 1; transform: scale(1); }
  body[data-state="queued"] .wait { opacity: 1; transform: scale(1); }
  body[data-state="auth"] .bad,
  body[data-state="rejected"] .bad,
  body[data-state="nolink"] .bad { opacity: 1; transform: scale(1); }

  .hero-copy {
    position: relative;
    margin-top: 24px;
    max-width: 280px;
    text-align: center;
  }
  .ctx-label {
    margin: 0;
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--brand-bright);
  }
  body[data-state="queued"] .ctx-label { color: var(--warn); }
  body[data-state="auth"] .ctx-label,
  body[data-state="rejected"] .ctx-label,
  body[data-state="nolink"] .ctx-label { color: var(--danger); }

  h1 {
    margin: 6px 0 0;
    font-family: Georgia, "Times New Roman", serif;
    font-style: italic;
    font-size: 26px;
    font-weight: 600;
    line-height: 1.2;
    color: var(--ink);
  }
  .detail {
    margin: 6px 0 0;
    font-size: 13px;
    line-height: 1.45;
    color: var(--muted);
  }

  .dock-wrap {
    width: 100%;
    max-width: 28rem;
    margin: 0 auto;
    padding: 0 14px max(16px, env(safe-area-inset-bottom));
  }
  @media (min-width: 640px) {
    .dock-wrap { padding-bottom: 32px; }
  }
  .dock {
    position: relative;
    overflow: hidden;
    border-radius: 24px;
    border: 1px solid var(--line);
    background: var(--glass);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    padding: 16px;
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06), 0 18px 40px -18px rgba(0, 0, 0, 0.55);
    animation: rise 260ms cubic-bezier(0.22, 1, 0.36, 1) both;
  }
  .hairline {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 2.5px;
    overflow: hidden;
    background: rgba(56, 189, 248, 0.14);
  }
  .hairline::after {
    content: "";
    position: absolute;
    inset: 0;
    width: 45%;
    background: linear-gradient(90deg, transparent, var(--brand-bright), var(--brand-sky), transparent);
    animation: beam 1.05s ease-in-out infinite;
  }
  body:not([data-state="sending"]):not([data-state="opening"]) .hairline::after { display: none; }
  .hairline-fill {
    position: absolute;
    inset: 0;
    transform-origin: left center;
    transform: scaleX(0);
    opacity: 0;
  }
  body[data-state="saved"] .hairline-fill,
  body[data-state="duplicate"] .hairline-fill,
  body[data-state="unknown"] .hairline-fill {
    background: linear-gradient(90deg, var(--ok), var(--brand-sky));
    opacity: 1;
    transform: scaleX(1);
    animation: drain var(--close-ms, 700ms) linear forwards;
  }
  body[data-state="queued"] .hairline-fill {
    background: var(--warn);
    opacity: 1;
    transform: scaleX(1);
    animation: drain var(--close-ms, 1400ms) linear forwards;
  }
  body[data-close-cancelled="true"] .hairline-fill {
    animation: none;
    transform: scaleX(1);
    transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  body[data-state="auth"] .hairline,
  body[data-state="rejected"] .hairline,
  body[data-state="nolink"] .hairline { background: var(--danger); }

  .capture-row { display: flex; align-items: center; gap: 12px; }
  .capture-row[hidden] { display: none; }
  .capture-badge {
    width: 40px;
    height: 40px;
    flex: none;
    border-radius: 14px;
    background: var(--brand-soft);
    color: var(--brand);
    display: grid;
    place-items: center;
  }
  body[data-state="saved"] .capture-badge,
  body[data-state="duplicate"] .capture-badge,
  body[data-state="unknown"] .capture-badge { background: var(--ok-soft); color: var(--ok); }
  body[data-state="queued"] .capture-badge { background: var(--warn-soft); color: var(--warn); }
  body[data-state="auth"] .capture-badge,
  body[data-state="rejected"] .capture-badge,
  body[data-state="nolink"] .capture-badge { background: var(--danger-soft); color: var(--danger); }
  .capture-badge svg { width: 16px; height: 16px; display: none; }
  .eq { display: flex; align-items: flex-end; gap: 3px; height: 16px; }
  .eq span { width: 2.5px; border-radius: 999px; background: currentColor; transform-origin: bottom center; }
  .eq span:nth-child(1) { height: 12px; animation: eq .72s ease-in-out infinite; }
  .eq span:nth-child(2) { height: 16px; animation: eq .54s ease-in-out .15s infinite; }
  .eq span:nth-child(3) { height: 10px; animation: eq .82s ease-in-out .08s infinite; }
  .eq span:nth-child(4) { height: 14px; animation: eq .62s ease-in-out .24s infinite; }
  body:not([data-state="sending"]):not([data-state="opening"]) .eq { display: none; }
  body[data-state="saved"] .capture-badge .c-ok,
  body[data-state="duplicate"] .capture-badge .c-ok,
  body[data-state="unknown"] .capture-badge .c-ok { display: block; }
  body[data-state="queued"] .capture-badge .c-wait { display: block; }
  body[data-state="auth"] .capture-badge .c-bad,
  body[data-state="rejected"] .capture-badge .c-bad,
  body[data-state="nolink"] .capture-badge .c-bad { display: block; }

  .capture-meta { min-width: 0; flex: 1; }
  .preview-title {
    margin: 0;
    font-size: 14px;
    font-weight: 500;
    color: var(--ink);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .link {
    margin: 2px 0 0;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12px;
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .source-box {
    margin-top: 12px;
    padding: 12px;
    border-radius: 16px;
    border: 1px solid var(--line);
    background: rgba(22, 28, 42, 0.72);
  }
  .source-box[hidden] { display: none; }
  .source-box.done {
    border-color: var(--ok-border);
    background: var(--ok-soft);
    color: var(--ok);
    font-size: 12px;
    font-weight: 600;
  }
  .source-title {
    margin: 0;
    font-size: 13px;
    font-weight: 600;
    color: var(--ink);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .source-box.done .source-title { color: var(--ok); font-size: 12px; }
  .source-sub { margin: 3px 0 0; font-size: 12px; color: var(--muted); line-height: 1.4; }
  .source-sub[hidden] { display: none; }
  .source-error { margin: 6px 0 0; font-size: 12px; color: var(--danger); }
  .source-error[hidden] { display: none; }
  .source-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 10px; }
  .source-actions[hidden] { display: none; }
  .source-actions button {
    height: 40px;
    border-radius: 12px;
    border: 1px solid var(--line);
    background: var(--btn-muted);
    color: var(--ink);
    font: 600 12px/1 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    padding: 0 10px;
    cursor: pointer;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .source-actions button:disabled { opacity: 0.55; cursor: default; }
  .source-actions button.primary { background: var(--brand); border-color: var(--brand); color: #07080c; }
  .actions { display: flex; gap: 8px; margin-top: 14px; }
  .capture-row[hidden] + .actions { margin-top: 0; }
  .actions a {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    height: 44px;
    border-radius: 14px;
    font-weight: 600;
    font-size: 13px;
    text-decoration: none;
    background: var(--btn-muted);
    border: 1px solid var(--line);
    color: var(--ink);
    transition: opacity 160ms ease, transform 140ms cubic-bezier(0.22, 1, 0.36, 1), background-color 160ms ease;
  }
  .actions a:active { transform: scale(0.97); }
  .actions a.primary { background: var(--brand); border-color: var(--brand); color: #07080c; }
  .actions a.dimmed { opacity: 0.45; }
  .actions a[hidden] { display: none; }
  .hint-slot { margin-top: 10px; min-height: 20px; display: flex; align-items: center; justify-content: center; }
  .hint { margin: 0; text-align: center; font-size: 12px; color: var(--muted); opacity: 1; transition: opacity .2s ease-out; }
  .hint[hidden] { display: block; visibility: hidden; opacity: 0; }

  @keyframes turn { to { transform: rotate(360deg); } }
  @keyframes sonar { 0% { transform: scale(0.8); opacity: 0.5; } 100% { transform: scale(1.7); opacity: 0; } }
  @keyframes confirmBurst { 0% { transform: scale(0.92); opacity: 0.65; } 100% { transform: scale(1.42); opacity: 0; } }
  @keyframes checkDraw { to { stroke-dashoffset: 0; } }
  @keyframes drain { from { transform: scaleX(1); } to { transform: scaleX(0); } }
  @keyframes eq { 0%, 100% { transform: scaleY(0.32); } 50% { transform: scaleY(1); } }
  @keyframes beam { 0% { transform: translateX(-60%); } 100% { transform: translateX(160%); } }
  @keyframes rise { from { transform: translate3d(0, 14px, 0) scale(0.985); opacity: 0; } to { transform: translate3d(0, 0, 0) scale(1); opacity: 1; } }
  @media (prefers-reduced-motion: reduce) {
    .dock, .orbit-beam, .sonar, .confirm-ring, .hairline::after, .hairline-fill, .eq span, .medallion svg, .medallion .ok path {
      animation: none !important;
      stroke-dashoffset: 0 !important;
    }
  }
</style>
</head>
<body data-state="sending">
<div class="stage">
  <div class="dots" aria-hidden="true"></div>
  <div class="orbit-wrap">
    <span class="sonar" aria-hidden="true"></span>
    <span class="sonar sonar-2" aria-hidden="true"></span>
    <span class="confirm-ring" aria-hidden="true"></span>
    <span class="medallion" aria-hidden="true">
      <span class="orbit-beam"></span>
      <span class="mark-slot"><img class="mark" src="/pwa-icon-192.png?v=8" srcset="/pwa-icon-192.png?v=8 1x, /pwa-icon-512.png?v=8 2x" alt="" width="76" height="76" decoding="sync" onerror="this.style.opacity='0'"></span>
      <svg class="ok" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>
      <svg class="wait" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
      <svg class="bad" viewBox="0 0 24 24" fill="none" stroke="#f87171" stroke-width="2.6" stroke-linecap="round"><path d="M12 7v6M12 17h.01"/></svg>
    </span>
  </div>
  <div class="hero-copy" aria-live="polite">
    <p class="ctx-label" id="ctx">Lưu liên kết</p>
    <h1 id="title">Đang lưu…</h1>
    <p class="detail" id="detail">Đang thêm vào hàng đợi…</p>
  </div>
</div>
<main class="dock-wrap">
  <section class="dock">
    <div class="hairline" aria-hidden="true"><span class="hairline-fill"></span></div>
    <div class="capture-row" id="preview" hidden>
      <span class="capture-badge" aria-hidden="true">
        <span class="eq"><span></span><span></span><span></span><span></span></span>
        <svg class="c-ok" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>
        <svg class="c-wait" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
        <svg class="c-bad" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 7v6M12 17h.01"/></svg>
      </span>
      <div class="capture-meta">
        <p class="preview-title" id="preview-title"></p>
        <p class="link" id="link"></p>
      </div>
    </div>
    <div class="source-box" id="source-box" hidden>
      <p class="source-title" id="source-title"></p>
      <p class="source-sub" id="source-sub"></p>
      <p class="source-error" id="source-error" hidden></p>
      <div class="source-actions" id="source-actions">
        <button type="button" id="btn-video-only">Chỉ video này</button>
        <button type="button" id="btn-follow-source" class="primary">+ Cả kênh</button>
      </div>
    </div>
    <div class="actions">
      <a id="login" class="primary" hidden>Đăng nhập để lưu</a>
      <a id="open" class="dimmed" href="/news">Về News</a>
    </div>
    <div class="hint-slot"><p class="hint" id="hint" hidden>Đã xong · vuốt Back để quay lại</p></div>
  </section>
</main>
<script>
(function () {
  var boot = __BOOT__;
  var COPY = {
    sending: ["Đang lưu…", "Đang thêm vào hàng đợi…"],
    opening: ["Đang mở News…", "Đang chuyển vào hộp tin…"],
    saved: ["Đã lưu", "Đã thêm vào hàng đợi · Quay lại TikTok được ngay"],
    duplicate: ["Đã có trong News", "Bài này đã có trong hàng đợi."],
    queued: ["Đã giữ link", "Chưa gửi được, sẽ tự gửi lại khi có mạng"],
    unknown: ["Đã gửi", "Mở News để kiểm tra"],
    auth: ["Cần đăng nhập", "Phiên đăng nhập đã hết, đăng nhập rồi link sẽ được lưu"],
    rejected: ["Chưa lưu được", "Link không hợp lệ hoặc không được phép"],
    nolink: ["Không thấy link", "Nội dung chia sẻ không có đường dẫn http(s)"]
  };
  var CLOSE_AFTER = { saved: 700, duplicate: 900, queued: 1400, unknown: 900 };
  var body = document.body;
  var closeTimer = null;
  var hintTimer = null;
  var closeCancelled = false;

  function cancelClose() {
    closeCancelled = true;
    body.setAttribute("data-close-cancelled", "true");
    if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
    if (hintTimer) { clearTimeout(hintTimer); hintTimer = null; }
  }

  function triggerHaptic(pattern) {
    try {
      if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      if (navigator && typeof navigator.vibrate === "function") navigator.vibrate(pattern);
    } catch (e) {}
  }

  function formatDisplayUrl(raw) {
    try {
      var u = new URL(raw);
      var drop = { si: 1, feature: 1, fbclid: 1, igshid: 1, is_from_webapp: 1, sender_device: 1, _r: 1, _t: 1, share_app_id: 1, ref: 1, ref_src: 1, s: 1 };
      var keys = [];
      u.searchParams.forEach(function (_, k) { keys.push(k); });
      for (var i = 0; i < keys.length; i++) {
        var kl = keys[i].toLowerCase();
        if (drop[kl] || kl.indexOf("utm_") === 0) u.searchParams.delete(keys[i]);
      }
      var h = u.hostname.replace(/^(?:www|m)\\./i, "");
      var p = u.pathname === "/" ? "" : u.pathname;
      while (p.length > 0 && p.charAt(p.length - 1) === "/") p = p.slice(0, -1);
      return h + p + u.search;
    } catch (e) {
      return raw || "";
    }
  }

  function describeLink(raw) {
    var out = { label: "Liên kết", platform: "", host: raw || "", displayUrl: raw || "", handle: "" };
    if (!raw) return out;
    out.displayUrl = formatDisplayUrl(raw);
    try {
      var u = new URL(raw);
      var host = u.hostname.replace(/^www\\./, "");
      out.host = host;
      var parts = u.pathname.split("/").filter(Boolean);
      var seg = parts[0] || "";
      var lowerPath = u.pathname.toLowerCase();
      if (host === "tiktok.com" || host.endsWith(".tiktok.com")) {
        out.platform = "TikTok";
        out.label = lowerPath.indexOf("/photo/") !== -1 ? "Bài ảnh TikTok" : "Video TikTok";
        if (seg.charAt(0) === "@" && seg.length > 1) out.handle = seg;
      } else if (host === "youtube.com" || host.endsWith(".youtube.com") || host === "youtu.be") {
        out.platform = "YouTube";
        out.label = lowerPath.indexOf("/shorts/") === 0 ? "YouTube Shorts" : lowerPath.indexOf("/live/") === 0 ? "YouTube Live" : "Video YouTube";
        if (seg.charAt(0) === "@" && seg.length > 1) out.handle = seg;
      } else if (host === "facebook.com" || host.endsWith(".facebook.com") || host === "fb.watch") {
        out.platform = "Facebook";
        var isReel = lowerPath.indexOf("/reel/") === 0 || lowerPath.indexOf("/reels/") === 0 || lowerPath.indexOf("/share/r/") === 0;
        out.label = isReel ? "Facebook Reel" : "Video Facebook";
        var fbReserved = { watch: 1, share: 1, reel: 1, reels: 1, videos: 1, groups: 1, stories: 1, events: 1, photo: 1 };
        if (parts[1] && parts[1].toLowerCase() === "videos" && seg && !fbReserved[seg.toLowerCase()]) {
          out.handle = seg;
        }
      } else if (host === "instagram.com" || host.endsWith(".instagram.com")) {
        out.platform = "Instagram";
        out.label = (lowerPath.indexOf("/reel/") === 0 || lowerPath.indexOf("/reels/") === 0) ? "Instagram Reel" : "Bài Instagram";
      } else {
        out.label = "Bài viết";
      }
    } catch (e) {}
    return out;
  }

  var info = describeLink(boot.link);

  function show(state, message, tiktokProfile) {
    var safeState = COPY[state] ? state : "unknown";
    var copy = COPY[safeState];
    if (CLOSE_AFTER[safeState]) {
      body.style.setProperty("--close-ms", CLOSE_AFTER[safeState] + "ms");
    }
    body.setAttribute("data-state", safeState);
    if (safeState === "saved" || safeState === "duplicate") {
      triggerHaptic(14);
    } else if (safeState === "auth" || safeState === "rejected" || safeState === "nolink") {
      triggerHaptic([12, 45, 12]);
    }
    document.getElementById("title").textContent = copy[0];
    var detail =
      safeState === "queued" && message === "server" ? "Server đang bận, sẽ tự gửi lại sau" :
      safeState === "rejected" && message ? message :
      safeState === "saved" && info.platform ? "Đã thêm vào hàng đợi · Quay lại " + info.platform + " được ngay" :
      safeState === "saved" && !info.platform ? "Đã thêm vào hàng đợi xử lý." :
      copy[1];
    document.getElementById("detail").textContent = detail;

    var open = document.getElementById("open");
    if (safeState === "auth" && boot.link) {
      var login = document.getElementById("login");
      var back = boot.sharePagePath + "?url=" + encodeURIComponent(boot.link);
      login.href = "/login?callbackUrl=" + encodeURIComponent(back);
      login.hidden = false;
      open.className = "";
      open.textContent = "Về News";
    } else if (safeState !== "sending") {
      open.className = "primary";
      open.textContent = (safeState === "saved" || safeState === "duplicate" || safeState === "unknown") ? "Mở ngay" : "Về News";
    }

    var shouldHoldClose = false;
    if ((safeState === "saved" || safeState === "duplicate") && tiktokProfile && tiktokProfile.handle) {
      document.getElementById("ctx").textContent = "TikTok · " + tiktokProfile.handle;
      shouldHoldClose = renderTikTokSourceChoice(tiktokProfile);
    }

    if (shouldHoldClose) {
      cancelClose();
    } else if (!closeCancelled && CLOSE_AFTER[safeState]) {
      closeTimer = setTimeout(tryClose, CLOSE_AFTER[safeState]);
    }
  }

  function tryCloseImmediate() {
    if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
    if (hintTimer) { clearTimeout(hintTimer); hintTimer = null; }
    try { window.close(); } catch (e) {}
    hintTimer = setTimeout(function () {
      document.getElementById("hint").hidden = false;
    }, 300);
  }

  function renderTikTokSourceChoice(profile) {
    var box = document.getElementById("source-box");
    var titleEl = document.getElementById("source-title");
    var subEl = document.getElementById("source-sub");
    var errEl = document.getElementById("source-error");
    var actionsEl = document.getElementById("source-actions");
    var videoOnlyBtn = document.getElementById("btn-video-only");
    var followBtn = document.getElementById("btn-follow-source");
    if (!box || !titleEl || !subEl || !actionsEl || !videoOnlyBtn || !followBtn) return false;

    var alreadyAuto = Boolean(
      profile.existingSourceId && profile.existingSourceEnabled && profile.existingAutoDeepSummarize
    );
    box.hidden = false;
    if (alreadyAuto) {
      box.className = "source-box done";
      titleEl.textContent = "Đang tự động theo dõi " + profile.handle;
      subEl.hidden = true;
      actionsEl.hidden = true;
      return false;
    }

    var needsEnable = Boolean(profile.existingSourceId);
    box.className = "source-box";
    titleEl.textContent = needsEnable
      ? "Bật tự tóm tắt cho " + profile.handle + "?"
      : "Lưu thêm nguồn " + profile.handle + "?";
    subEl.hidden = false;
    subEl.textContent = "Video mới đăng từ lúc lưu sẽ tự crawl theo lịch và tóm tắt về News.";
    actionsEl.hidden = false;
    followBtn.textContent = needsEnable ? "Bật tự tóm tắt" : "+ Cả kênh " + profile.handle;

    videoOnlyBtn.onclick = function () {
      tryCloseImmediate();
    };
    followBtn.onclick = function () {
      videoOnlyBtn.disabled = true;
      followBtn.disabled = true;
      errEl.hidden = true;
      var endpoint = needsEnable
        ? boot.sourcesPath + "/" + encodeURIComponent(profile.existingSourceId)
        : boot.sourcesPath;
      var method = needsEnable ? "PATCH" : "POST";
      var payload = needsEnable
        ? { enabled: true, autoDeepSummarize: true, lazySummarize: false }
        : {
            name: "TikTok " + profile.handle,
            feedUrl: profile.profileUrl,
            domain: "tiktok.com",
            sourceType: "tiktok_profile",
            enabled: true,
            maxItemsPerScan: 5,
            fetchIntervalDays: 1,
            fetchHour: 7,
            autoDeepSummarize: true,
            lazySummarize: false
          };
      fetch(endpoint, {
        method: method,
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      })
        .then(function (res) {
          if (res.ok || res.status === 409) return { ok: true };
          return res.json().catch(function () { return {}; }).then(function (d) {
            return { ok: false, error: (d && d.error) || "Không thể lưu nguồn TikTok." };
          });
        })
        .then(function (outcome) {
          if (!outcome.ok) {
            videoOnlyBtn.disabled = false;
            followBtn.disabled = false;
            errEl.textContent = outcome.error;
            errEl.hidden = false;
            triggerHaptic([12, 45, 12]);
            return;
          }
          box.className = "source-box done";
          titleEl.textContent = "Đã lưu & tự động theo dõi " + profile.handle;
          subEl.hidden = true;
          actionsEl.hidden = true;
          document.getElementById("title").textContent = "Đã theo dõi " + profile.handle;
          document.getElementById("detail").textContent = "Video mới đăng từ lúc này sẽ tự crawl & tóm tắt về News.";
          triggerHaptic(14);
          closeCancelled = false;
          body.removeAttribute("data-close-cancelled");
          body.style.setProperty("--close-ms", "900ms");
          closeTimer = setTimeout(tryClose, 900);
        })
        .catch(function () {
          videoOnlyBtn.disabled = false;
          followBtn.disabled = false;
          errEl.textContent = "Lỗi kết nối khi lưu nguồn TikTok.";
          errEl.hidden = false;
          triggerHaptic([12, 45, 12]);
        });
    };
    return true;
  }

  function tryClose() {
    if (closeCancelled) return;
    try { window.close(); } catch (e) {}
    hintTimer = setTimeout(function () {
      if (!closeCancelled) document.getElementById("hint").hidden = false;
    }, 300);
  }

  var dockEl = document.querySelector(".dock");
  if (dockEl) {
    dockEl.addEventListener("pointerdown", cancelClose);
    dockEl.addEventListener("keydown", cancelClose);
  }
  var openEl = document.getElementById("open");
  if (openEl) {
    openEl.addEventListener("click", function () {
      cancelClose();
      body.setAttribute("data-state", "opening");
      document.getElementById("title").textContent = COPY.opening[0];
      document.getElementById("detail").textContent = COPY.opening[1];
      openEl.textContent = COPY.opening[0];
    });
  }
  var loginEl = document.getElementById("login");
  if (loginEl) {
    loginEl.addEventListener("click", cancelClose);
  }

  document.getElementById("ctx").textContent =
    info.handle ? info.platform + " · " + info.handle :
    info.platform ? "Lưu từ " + info.platform : "Lưu liên kết";

  if (boot.link) {
    var labelWithHandle = info.handle ? info.label + " · " + info.handle : info.label;
    document.getElementById("preview").hidden = false;
    document.getElementById("preview-title").textContent = boot.caption || labelWithHandle;
    document.getElementById("link").textContent = info.displayUrl || boot.link;
  }

  document.getElementById("open").href = boot.newsPath;
  if (!boot.id) { show("nolink"); return; }

  fetch(boot.statusPath + "?id=" + encodeURIComponent(boot.id), { cache: "no-store" })
    .then(function (res) { return res.json(); })
    .then(function (result) { show(result.state, result.message, result.tiktokProfile); })
    .catch(function () { show("unknown"); });
})();
</script>
</body>
</html>`;
