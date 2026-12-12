import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NEWS_BRAND_ICON_512_SRC, NEWS_BRAND_ICON_SRC } from "@/lib/pwa/brand-assets";

const ORIGIN = "https://crisne.test";
const SW_SOURCE = readFileSync(path.join(process.cwd(), "public", "sw.js"), "utf8");

type Listener = (event: unknown) => void;

/** Just enough of IndexedDB for the share retry queue: one store keyed by `url`. */
function createFakeIndexedDB() {
  const stores = new Map<string, Map<string, { url: string }>>();
  const later = (fn: () => void) => setTimeout(fn, 0);
  return {
    stores,
    open() {
      const req: Record<string, unknown> & {
        onupgradeneeded?: () => void;
        onsuccess?: () => void;
      } = {};
      later(() => {
        req.result = {
          createObjectStore: (name: string) => stores.set(name, new Map()),
          transaction: (name: string) => {
            const store = stores.get(name)!;
            const tx: { oncomplete?: () => void; objectStore: () => unknown } = {
              objectStore: () => ({
                put: (value: { url: string }) => ({ result: store.set(value.url, value) && undefined }),
                getAll: () => ({ result: [...store.values()] }),
                delete: (key: string) => ({ result: store.delete(key) && undefined }),
              }),
            };
            later(() => tx.oncomplete?.());
            return tx;
          },
          close: () => {},
        };
        if (!stores.has("queue")) req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    },
  };
}

function loadServiceWorker({ withIndexedDB = true } = {}) {
  const listeners = new Map<string, Listener>();
  const fetchMock = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>();
  const syncRegister = vi.fn(async () => {});
  const indexedDB = createFakeIndexedDB();

  const self = {
    location: { origin: ORIGIN },
    crypto: globalThis.crypto,
    registration: { sync: { register: syncRegister } },
    clients: { claim: vi.fn() },
    skipWaiting: vi.fn(),
    addEventListener: (type: string, fn: Listener) => listeners.set(type, fn),
  };
  const context = vm.createContext({
    self,
    fetch: fetchMock,
    Request,
    Response,
    URL,
    URLSearchParams,
    FormData,
    JSON,
    setTimeout,
    ...(withIndexedDB ? { indexedDB } : {}),
  });
  vm.runInContext(SW_SOURCE, context);

  const dispatchFetch = async (request: Request) => {
    let response: Promise<Response> | undefined;
    const lifetime: Promise<unknown>[] = [];
    listeners.get("fetch")!({
      request,
      respondWith: (value: Promise<Response>) => {
        response = Promise.resolve(value);
      },
      waitUntil: (value: Promise<unknown>) => lifetime.push(value),
    });
    const res = response ? await response : undefined;
    await Promise.allSettled(lifetime);
    return res;
  };

  const share = (fields: Record<string, string>) => {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.set(key, value);
    return dispatchFetch(new Request(`${ORIGIN}/share/quick`, { method: "POST", body: form }));
  };

  const bootOf = async (res: Response | undefined) => {
    const html = await res!.text();
    const match = html.match(/var boot = (\{.*?\});/);
    return {
      html,
      boot: JSON.parse(match![1]) as {
        id: string | null;
        link: string | null;
        caption: string | null;
      },
    };
  };

  const statusOf = async (id: string) => {
    const res = await dispatchFetch(new Request(`${ORIGIN}/share/quick/status?id=${encodeURIComponent(id)}`));
    return (await res!.json()) as { state: string; message?: string };
  };

  const runSync = async () => {
    let done: Promise<unknown> = Promise.resolve();
    listeners.get("sync")!({ tag: "crisne-share-retry", waitUntil: (p: Promise<unknown>) => (done = p) });
    return done;
  };

  return { fetchMock, syncRegister, indexedDB, dispatchFetch, share, bootOf, statusOf, runSync };
}

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("public/sw.js quick share", () => {
  let sw: ReturnType<typeof loadServiceWorker>;

  beforeEach(() => {
    sw = loadServiceWorker();
  });

  it("answers the share POST with a static page and sends the link to /api/ingest as origin=share", async () => {
    sw.fetchMock.mockResolvedValue(json({ status: "queued" }, 202));

    const res = await sw.share({ url: "https://www.tiktok.com/@a/video/1", title: "Video" });
    expect(res!.headers.get("Content-Type")).toContain("text/html");
    const { boot, html } = await sw.bootOf(res);
    expect(boot.link).toBe("https://www.tiktok.com/@a/video/1");
    expect(html).toContain("<title>Lưu vào CGent</title>");
    expect(html).toContain("Đang lưu");
    expect(html).toContain('<meta name="theme-color" content="#07080C">');
    expect(html).toContain(NEWS_BRAND_ICON_SRC);
    expect(html).toContain(`${NEWS_BRAND_ICON_512_SRC} 2x`);
    expect(html).toContain("orbit-beam");
    expect(html).toContain("confirm-ring");
    expect(html).toContain("hairline-fill");
    expect(html).toContain("mark-slot");
    expect(html).toContain("Đã thêm vào hàng đợi · Quay lại TikTok được ngay");
    expect(html).toContain("function cancelClose()");
    expect(html).toContain('body.setAttribute("data-state", "opening")');
    expect(html).not.toContain("@media (prefers-color-scheme: dark)");
    expect(html).not.toContain("_next");
    expect(SW_SOURCE).toContain('const QUEUE_DB_NAME = "crisne-share"');
    expect(SW_SOURCE).toContain('const RETRY_SYNC_TAG = "crisne-share-retry"');

    expect(sw.fetchMock).toHaveBeenCalledWith(
      "/api/ingest",
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
        body: JSON.stringify({ url: "https://www.tiktok.com/@a/video/1", origin: "share" }),
      })
    );
    expect(await sw.statusOf(boot.id!)).toEqual({ state: "saved" });
  });

  it("pulls the link out of the text field (TikTok puts it there) and keeps caption", async () => {
    sw.fetchMock.mockResolvedValue(json({ status: "queued" }, 202));

    const { boot } = await sw.bootOf(
      await sw.share({ text: "Xem video này https://vt.tiktok.com/ZSabc/ nhé" })
    );
    expect(boot.link).toBe("https://vt.tiktok.com/ZSabc/");
    expect(boot.caption).toBe("Xem video này nhé");

    const yt = await sw.bootOf(
      await sw.share({
        url: "https://youtube.com/shorts/abc123?si=xyz",
        title: "React Compiler Deep Dive - YouTube",
      })
    );
    expect(yt.boot.caption).toBe("React Compiler Deep Dive");
  });

  it("reports duplicates", async () => {
    sw.fetchMock.mockResolvedValue(json({ status: "duplicate" }, 200));
    const { boot } = await sw.bootOf(await sw.share({ url: "https://example.com/a" }));
    expect(await sw.statusOf(boot.id!)).toEqual({ state: "duplicate" });
  });

  it("asks to sign in when the session cookie is gone", async () => {
    sw.fetchMock.mockResolvedValue(json({ error: "Unauthorized" }, 401));
    const { boot } = await sw.bootOf(await sw.share({ url: "https://example.com/a" }));
    expect(await sw.statusOf(boot.id!)).toEqual({ state: "auth" });
    expect(sw.indexedDB.stores.get("queue")?.size ?? 0).toBe(0);
  });

  it("passes the server's reason through when the URL is rejected", async () => {
    sw.fetchMock.mockResolvedValue(json({ error: "Domain không được phép", code: "blocked" }, 400));
    const { boot } = await sw.bootOf(await sw.share({ url: "https://example.com/a" }));
    expect(await sw.statusOf(boot.id!)).toEqual({ state: "rejected", message: "Domain không được phép" });
  });

  it("does not call the API when the share has no http(s) link", async () => {
    const { boot } = await sw.bootOf(await sw.share({ text: "chỉ có chữ thôi" }));
    expect(boot).toMatchObject({ id: null, link: null });
    expect(sw.fetchMock).not.toHaveBeenCalled();
  });

  it("keeps the link in IndexedDB when offline and sends it on Background Sync", async () => {
    sw.fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const { boot } = await sw.bootOf(await sw.share({ url: "https://example.com/offline" }));

    expect(await sw.statusOf(boot.id!)).toEqual({ state: "queued", message: "offline" });
    expect(sw.syncRegister).toHaveBeenCalledWith("crisne-share-retry");
    expect([...sw.indexedDB.stores.get("queue")!.keys()]).toEqual(["https://example.com/offline"]);

    sw.fetchMock.mockReset();
    sw.fetchMock.mockResolvedValue(json({ status: "queued" }, 202));
    await sw.runSync();
    expect(sw.indexedDB.stores.get("queue")!.size).toBe(0);
    expect(sw.fetchMock).toHaveBeenCalledWith("/api/ingest", expect.objectContaining({ method: "POST" }));
  });

  it("queues on 5xx and keeps it while the server is still failing", async () => {
    sw.fetchMock.mockResolvedValue(json({ error: "boom" }, 503));
    const { boot } = await sw.bootOf(await sw.share({ url: "https://example.com/busy" }));
    expect(await sw.statusOf(boot.id!)).toEqual({ state: "queued", message: "server" });

    await expect(sw.runSync()).rejects.toThrow(/still waiting/);
    expect(sw.indexedDB.stores.get("queue")!.size).toBe(1);
  });

  it("reports a rejected share when offline and IndexedDB is unavailable", async () => {
    const noDb = loadServiceWorker({ withIndexedDB: false });
    noDb.fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const { boot } = await noDb.bootOf(await noDb.share({ url: "https://example.com/a" }));
    expect((await noDb.statusOf(boot.id!)).state).toBe("rejected");
  });

  it("embeds the link and caption safely in the page (no </script> break-out, no $& expansion)", async () => {
    sw.fetchMock.mockResolvedValue(json({ status: "queued" }, 202));
    const link = "https://example.com/?q=</script><script>alert(1)</script>&x=$&";

    const { html, boot } = await sw.bootOf(
      await sw.share({ url: link, title: "Title </script><script>alert(2)</script> $&" })
    );
    expect(boot.link).toBe(link);
    expect(boot.caption).toContain("Title");
    expect(html).not.toContain("<script>alert(1)");
    expect(html).not.toContain("<script>alert(2)");
    expect(html).toContain("$&");
  });

  it("answers unknown share ids with state unknown", async () => {
    expect(await sw.statusOf("missing")).toEqual({ state: "unknown" });
  });

  it("leaves API calls and other origins to the network", async () => {
    expect(await sw.dispatchFetch(new Request(`${ORIGIN}/api/news`))).toBeUndefined();
    expect(await sw.dispatchFetch(new Request("https://other.test/share/quick", { method: "POST" }))).toBeUndefined();
    expect(await sw.dispatchFetch(new Request(`${ORIGIN}/share?url=x`))).toBeUndefined();
  });

  it("forwards tiktokProfile in status response and embeds TikTok source choice UI in static share HTML", async () => {
    const tiktokProfile = {
      handle: "@trihuynh.dev2026",
      profileUrl: "https://www.tiktok.com/@trihuynh.dev2026",
      existingSourceId: null,
      existingSourceName: null,
      existingSourceEnabled: false,
      existingAutoDeepSummarize: false,
    };
    sw.fetchMock.mockResolvedValue(json({ status: "queued", tiktokProfile }, 202));

    const res = await sw.share({ url: "https://vt.tiktok.com/ZSrABC123/" });
    const { boot, html } = await sw.bootOf(res);

    expect(html).toContain('id="source-box"');
    expect(html).toContain('id="btn-video-only"');
    expect(html).toContain('id="btn-follow-source"');
    expect(html).toContain("function renderTikTokSourceChoice(profile)");
    expect((boot as Record<string, unknown>).sourcesPath).toBe("/api/news/sources");
    expect(await sw.statusOf(boot.id!)).toEqual({ state: "saved", tiktokProfile });
  });
});
