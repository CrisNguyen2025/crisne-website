/**
 * Client-side decoded thumbnail LRU cache & asymmetric preload queue for News covers.
 * Keeping decoded HTMLImageElement instances alive in a bounded Map avoids browser
 * bitmap eviction and lets NewsReaderPanel render cached covers at opacity-100 on frame 0.
 */

export type ThumbPreloadPriority = "high" | "low";

export interface ThumbPreloadEntry {
  url: string;
  priority: ThumbPreloadPriority;
}

const MAX_DECODED_ENTRIES = 48;
const MAX_FAILED_ENTRIES = 64;
const MAX_CONCURRENT_PRELOADS = 3;
const INITIAL_FEED_WARM_COUNT = 3;

const decodedImages = new Map<string, HTMLImageElement | null>();
const failedUrls = new Set<string>();
const inflightUrls = new Map<string, Promise<boolean>>();
const pendingQueue: ThumbPreloadEntry[] = [];
let activePreloads = 0;

function isSaveDataEnabled(): boolean {
  if (typeof navigator === "undefined") return false;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return Boolean(conn?.saveData);
}

function storeDecodedImage(url: string, img: HTMLImageElement | null) {
  failedUrls.delete(url);
  if (decodedImages.has(url)) {
    decodedImages.delete(url);
  }
  decodedImages.set(url, img);

  while (decodedImages.size > MAX_DECODED_ENTRIES) {
    const oldestKey = decodedImages.keys().next().value;
    if (oldestKey === undefined) break;
    decodedImages.delete(oldestKey);
  }
}

export function isThumbReady(url: string | undefined): boolean {
  if (!url || !decodedImages.has(url)) return false;
  const cached = decodedImages.get(url) ?? null;
  // Refresh LRU recency on hit
  decodedImages.delete(url);
  decodedImages.set(url, cached);
  return true;
}

export function isThumbFailed(url: string | undefined): boolean {
  return Boolean(url && failedUrls.has(url));
}

export function markThumbLoaded(url: string | undefined, img?: HTMLImageElement | null): void {
  if (!url) return;
  storeDecodedImage(url, img ?? null);
}

export function markThumbFailed(url: string | undefined): void {
  if (!url) return;
  decodedImages.delete(url);
  failedUrls.add(url);
  while (failedUrls.size > MAX_FAILED_ENTRIES) {
    const oldest = failedUrls.values().next().value;
    if (oldest === undefined) break;
    failedUrls.delete(oldest);
  }
}

function loadAndDecodeImage(url: string, priority: ThumbPreloadPriority): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") {
      resolve(false);
      return;
    }
    const img = new window.Image();
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    if (priority === "low" && "fetchPriority" in img) {
      (img as HTMLImageElement & { fetchPriority?: string }).fetchPriority = "low";
    }

    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      if (ok) {
        storeDecodedImage(url, img);
      } else {
        markThumbFailed(url);
      }
      resolve(ok);
    };

    img.onload = () => {
      if (typeof img.decode === "function") {
        img.decode().then(
          () => finish(true),
          () => finish(true)
        );
      } else {
        finish(true);
      }
    };
    img.onerror = () => finish(false);
    img.src = url;

    if (img.complete && img.naturalWidth > 0) {
      finish(true);
    }
  });
}

function pumpPreloadQueue(): void {
  while (activePreloads < MAX_CONCURRENT_PRELOADS && pendingQueue.length > 0) {
    const next = pendingQueue.shift();
    if (!next) break;
    if (decodedImages.has(next.url) || failedUrls.has(next.url) || inflightUrls.has(next.url)) {
      continue;
    }
    activePreloads += 1;
    const task = loadAndDecodeImage(next.url, next.priority).finally(() => {
      inflightUrls.delete(next.url);
      activePreloads = Math.max(0, activePreloads - 1);
      pumpPreloadQueue();
    });
    inflightUrls.set(next.url, task);
  }
}

/**
 * Enqueue thumbnail URLs for background preload + decode with high-priority items first.
 * Skips silently on SSR or when the device signals `Save-Data`.
 */
export function preloadNewsThumbnails(entries: ReadonlyArray<ThumbPreloadEntry>): void {
  if (typeof window === "undefined" || isSaveDataEnabled() || entries.length === 0) return;

  const highToPrepend: ThumbPreloadEntry[] = [];
  const lowToAppend: ThumbPreloadEntry[] = [];

  for (const entry of entries) {
    const { url, priority } = entry;
    if (!url || decodedImages.has(url) || failedUrls.has(url) || inflightUrls.has(url)) {
      continue;
    }
    const existingIdx = pendingQueue.findIndex((queued) => queued.url === url);
    if (existingIdx >= 0) {
      if (priority === "high" && pendingQueue[existingIdx].priority === "low") {
        pendingQueue.splice(existingIdx, 1);
        highToPrepend.push({ url, priority: "high" });
      }
      continue;
    }
    if (priority === "high") {
      highToPrepend.push(entry);
    } else {
      lowToAppend.push(entry);
    }
  }

  if (highToPrepend.length > 0) {
    pendingQueue.unshift(...highToPrepend);
  }
  if (lowToAppend.length > 0) {
    pendingQueue.push(...lowToAppend);
  }

  pumpPreloadQueue();
}

/**
 * Build asymmetric preload window `[-1, +3]` around the active index,
 * or warm the top 3 feed items when no item is open yet (`activeIndex < 0`).
 */
export function buildThumbPreloadWindow(
  items: ReadonlyArray<{ thumbnailUrl?: string | null }>,
  activeIndex: number,
  toSafeHref: (raw: string) => string | undefined
): ThumbPreloadEntry[] {
  if (items.length === 0) return [];

  const result: ThumbPreloadEntry[] = [];
  const seen = new Set<string>();
  const pushAt = (idx: number, priority: ThumbPreloadPriority) => {
    if (idx < 0 || idx >= items.length) return;
    const raw = items[idx]?.thumbnailUrl;
    if (!raw) return;
    const safe = toSafeHref(raw);
    if (!safe || seen.has(safe)) return;
    seen.add(safe);
    result.push({ url: safe, priority });
  };

  if (activeIndex < 0) {
    for (let i = 0; i < Math.min(INITIAL_FEED_WARM_COUNT, items.length); i += 1) {
      pushAt(i, "low");
    }
    return result;
  }

  // High priority: immediately reachable TikTok vertical swipe targets (next, then prev)
  pushAt(activeIndex + 1, "high");
  pushAt(activeIndex - 1, "high");
  // Low priority: next two upcoming items along the forward reading direction
  pushAt(activeIndex + 2, "low");
  pushAt(activeIndex + 3, "low");
  return result;
}

export function resetThumbnailCacheForTest(): void {
  decodedImages.clear();
  failedUrls.clear();
  inflightUrls.clear();
  pendingQueue.length = 0;
  activePreloads = 0;
}
