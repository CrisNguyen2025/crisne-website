// Crisne service worker.
// 1. Pass-through fetch handler so Android Chrome treats the app as a full PWA with share_target,
//    while never caching private /news pages or authenticated API responses.
// 2. Quick share: answers the share_target POST (/share/quick) itself. It sends the link to /api/ingest
//    right away (kept alive with waitUntil, so closing the window early does not lose it), and returns a
//    tiny static page instead of booting the Next.js app. Links that fail on network/5xx wait in
//    IndexedDB and are retried with Background Sync.

const SHARE_QUICK_PATH = "/share/quick";
const SHARE_STATUS_PATH = "/share/quick/status";
const SHARE_PAGE_PATH = "/share";
const INGEST_PATH = "/api/ingest";
const NEWS_PATH = "/news";
const MAX_SHARE_URL_LENGTH = 2048;
const QUEUE_DB_NAME = "crisne-share";
const QUEUE_STORE = "queue";
const RETRY_SYNC_TAG = "crisne-share-retry";
const MAX_TRACKED_SHARES = 20;

/** share id -> Promise<ShareResult>, read by the status endpoint the share page polls once. */
const pendingShares = new Map();

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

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
  if (res.ok) return { state: data && data.status === "duplicate" ? "duplicate" : "saved" };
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
  const link = extractUrl(field("url")) || extractUrl(field("text"));

  // Old queued links get another chance whenever the Owner shares something
  event.waitUntil(flushQueue().catch(() => {}));

  if (!link) return renderSharePage({ id: null, link: null });

  const id = newShareId();
  const job = shareLink(link);
  trackShare(id, job);
  event.waitUntil(job);
  return renderSharePage({ id, link });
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
<meta name="theme-color" content="#f7f7f5">
<meta name="robots" content="noindex">
<title>Lưu vào News</title>
<style>
  :root { --bg: #f7f7f5; --card: #ffffff; --ink: #141413; --muted: #6b6b66; --line: #e4e3de; --brand: #0daf7a; --danger: #d13f44; }
  @media (prefers-color-scheme: dark) { :root { --bg: #131312; --card: #1b1a18; --ink: #f4f2ec; --muted: #a3a29c; --line: #2b2a27; } }
  * { box-sizing: border-box; }
  html, body { margin: 0; height: 100%; }
  body { background: var(--bg); color: var(--ink); font: 15px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    display: flex; flex-direction: column; justify-content: flex-end; }
  .sheet { background: var(--card); border-top: 1px solid var(--line); border-radius: 24px 24px 0 0;
    padding: 20px 20px max(20px, env(safe-area-inset-bottom)); animation: rise .22s ease-out; }
  @keyframes rise { from { transform: translateY(24px); opacity: 0; } }
  @media (prefers-reduced-motion: reduce) { .sheet { animation: none; } .spin { animation: none !important; } }
  .row { display: flex; align-items: center; gap: 12px; }
  .badge { position: relative; width: 44px; height: 44px; flex: none; border-radius: 50%; display: grid; place-items: center;
    background: radial-gradient(circle at 50% 55%, #d6eee4 0%, #eef5f1 45%, #f7f7f5 75%); box-shadow: inset 0 0 0 1px rgba(0,0,0,.06); }
  .badge svg { width: 26px; height: 26px; }
  .badge .ok, .badge .bad { display: none; }
  .spin { position: absolute; inset: -3px; border-radius: 50%; border: 2.5px solid transparent; border-top-color: var(--brand); animation: turn .8s linear infinite; }
  @keyframes turn { to { transform: rotate(360deg); } }
  body:not([data-state="sending"]) .spin { display: none; }
  body[data-state="saved"] .mark, body[data-state="duplicate"] .mark, body[data-state="queued"] .mark, body[data-state="unknown"] .mark { display: none; }
  body[data-state="saved"] .ok, body[data-state="duplicate"] .ok, body[data-state="queued"] .ok, body[data-state="unknown"] .ok { display: block; }
  body[data-state="auth"] .mark, body[data-state="rejected"] .mark, body[data-state="nolink"] .mark { display: none; }
  body[data-state="auth"] .bad, body[data-state="rejected"] .bad, body[data-state="nolink"] .bad { display: block; }
  h1 { margin: 0; font-size: 18px; line-height: 1.25; }
  p { margin: 2px 0 0; color: var(--muted); font-size: 14px; }
  .link { margin-top: 14px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 12px; font-size: 12px; color: var(--muted);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .link:empty { display: none; }
  .actions { display: flex; gap: 8px; margin-top: 14px; }
  .actions a { flex: 1; display: flex; align-items: center; justify-content: center; height: 44px; border-radius: 12px; font-weight: 600;
    font-size: 14px; text-decoration: none; border: 1px solid var(--line); color: var(--ink); }
  .actions a.primary { background: var(--ink); border-color: var(--ink); color: var(--bg); }
  .actions a[hidden] { display: none; }
  .hint { margin-top: 12px; text-align: center; font-size: 13px; color: var(--muted); }
  .hint[hidden] { display: none; }
</style>
</head>
<body data-state="sending">
<main class="sheet" aria-live="polite">
  <div class="row">
    <span class="badge" aria-hidden="true">
      <span class="spin"></span>
      <svg class="mark" viewBox="0 0 36 30" fill="none" stroke="url(#g)" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round">
        <defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="3" y1="4" x2="32" y2="26"><stop offset="0" stop-color="#0daf7a"/><stop offset="1" stop-color="#2cc777"/></linearGradient></defs>
        <path d="M3.5 11.2L8.2 4.2L13.2 8.8C16 8.2 19.5 8.2 22.3 8.8L27.3 4.2L32 11.2"/><path d="M3.5 18H21.5"/><path d="M3.5 25.4H13"/>
      </svg>
      <svg class="ok" viewBox="0 0 24 24" fill="none" stroke="#0daf7a" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>
      <svg class="bad" viewBox="0 0 24 24" fill="none" stroke="#d13f44" stroke-width="2.6" stroke-linecap="round"><path d="M12 7v6M12 17h.01"/></svg>
    </span>
    <div>
      <h1 id="title">Đang lưu…</h1>
      <p id="detail">Đang gửi vào News</p>
    </div>
  </div>
  <div class="link" id="link"></div>
  <div class="actions">
    <a id="login" class="primary" hidden>Đăng nhập để lưu</a>
    <a id="open" href="/news">Mở News</a>
  </div>
  <p class="hint" id="hint" hidden>Đã xong · vuốt Back để quay lại</p>
</main>
<script>
(function () {
  var boot = __BOOT__;
  var COPY = {
    sending: ["Đang lưu…", "Đang gửi vào News"],
    saved: ["Đã lưu", "Đã thêm vào hàng đợi xử lý"],
    duplicate: ["Đã có trong News", "Link này đã được lưu trước đó"],
    queued: ["Đã giữ link", "Chưa gửi được, sẽ tự gửi lại khi có mạng"],
    unknown: ["Đã gửi", "Mở News để kiểm tra"],
    auth: ["Cần đăng nhập", "Phiên đăng nhập đã hết, đăng nhập rồi link sẽ được lưu"],
    rejected: ["Chưa lưu được", "Link không hợp lệ hoặc không được phép"],
    nolink: ["Không thấy link", "Nội dung chia sẻ không có đường dẫn http(s)"]
  };
  var CLOSE_AFTER = { saved: 700, duplicate: 900, queued: 1400, unknown: 900 };
  var body = document.body;

  function show(state, message) {
    var copy = COPY[state] || COPY.unknown;
    body.setAttribute("data-state", COPY[state] ? state : "unknown");
    document.getElementById("title").textContent = copy[0];
    document.getElementById("detail").textContent =
      state === "queued" && message === "server" ? "Server đang bận, sẽ tự gửi lại sau" :
      state === "rejected" && message ? message : copy[1];
    if (state === "auth" && boot.link) {
      var login = document.getElementById("login");
      var back = boot.sharePagePath + "?url=" + encodeURIComponent(boot.link);
      login.href = "/login?callbackUrl=" + encodeURIComponent(back);
      login.hidden = false;
    }
    if (CLOSE_AFTER[state]) setTimeout(tryClose, CLOSE_AFTER[state]);
  }

  function tryClose() {
    try { window.close(); } catch (e) {}
    setTimeout(function () { document.getElementById("hint").hidden = false; }, 300);
  }

  document.getElementById("link").textContent = boot.link || "";
  document.getElementById("open").href = boot.newsPath;
  if (!boot.id) { show("nolink"); return; }

  fetch(boot.statusPath + "?id=" + encodeURIComponent(boot.id), { cache: "no-store" })
    .then(function (res) { return res.json(); })
    .then(function (result) { show(result.state, result.message); })
    .catch(function () { show("unknown"); });
})();
</script>
</body>
</html>`;
