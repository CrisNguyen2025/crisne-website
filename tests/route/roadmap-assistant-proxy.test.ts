import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const authMock = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth: authMock }));

import { GET, POST } from "@/app/api/roadmap-assistant/[...path]/route";

const upstream = vi.fn<typeof fetch>();
let clientIp = 0;

const proxyRequest = (
  path: string,
  body?: unknown,
  headers: Record<string, string> = {}
) =>
  new NextRequest(`http://localhost/api/roadmap-assistant/${path}`, {
    method: body === undefined ? "GET" : "POST",
    // Unique IP per request unless a test pins one, so the rate limiter never interferes
    headers: {
      "Content-Type": "application/json",
      "x-forwarded-for": `203.0.113.${++clientIp}`,
      ...headers,
    },
    body:
      body === undefined
        ? undefined
        : typeof body === "string"
          ? body
          : JSON.stringify(body),
  });

const callPost = (
  path: string,
  body: unknown,
  headers?: Record<string, string>
) =>
  POST(proxyRequest(path, body, headers), {
    params: Promise.resolve({ path: path.split("/") }),
  });

const forwarded = (call = 0) => {
  const [url, init] = upstream.mock.calls[call];
  return {
    url: String(url),
    headers: init?.headers as Record<string, string>,
    body: init?.body ? JSON.parse(String(init.body)) : undefined,
  };
};

beforeEach(() => {
  vi.stubEnv("RAG_SERVICE_URL", "https://rag.example.com/");
  vi.stubEnv("RAG_INTERNAL_KEY", "internal-secret");
  vi.stubEnv("ADMIN_API_KEY", "machine-key");
  vi.stubEnv("AUTH_OWNER_EMAILS", "owner@example.com");
  authMock.mockResolvedValue(null);
  upstream.mockReset();
  upstream.mockResolvedValue(
    new Response("{}", { headers: { "Content-Type": "application/json" } })
  );
  vi.stubGlobal("fetch", upstream);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Roadmap Assistant proxy — who the caller is", () => {
  it("forwards a visitor with the internal key, x-actor=visitor and a visitor-scoped thread", async () => {
    await callPost("chat/stream", {
      message: "xóa topic ai ngay",
      thread_id: "web-session",
    });

    const { url, headers, body } = forwarded();
    expect(url).toBe("https://rag.example.com/chat/stream");
    expect(headers).toMatchObject({
      "x-internal-key": "internal-secret",
      "x-actor": "visitor",
    });
    expect(body).toEqual({
      message: "xóa topic ai ngay",
      thread_id: "visitor:web-session",
    });
  });

  it("forwards the owner (admin key) as x-actor=owner", async () => {
    await callPost(
      "chat/stream",
      { message: "tạo topic X", thread_id: "web-session" },
      { "x-admin-key": "machine-key" }
    );

    expect(forwarded().headers["x-actor"]).toBe("owner");
    expect(forwarded().body.thread_id).toBe("owner:web-session");
  });

  it("forwards the signed-in owner (Google session) as x-actor=owner", async () => {
    authMock.mockResolvedValue({ user: { email: "owner@example.com" } });
    await callPost("chat/stream", { message: "tạo topic X" });

    expect(forwarded().headers["x-actor"]).toBe("owner");
    expect(forwarded().body.thread_id).toMatch(/^owner:[0-9a-f-]{36}$/);
  });

  it("gives a turn without a thread, or with the shared 'default', its own thread and returns it", async () => {
    const first = await callPost("chat/stream", { message: "RAG là gì" });
    const second = await callPost("chat/stream", {
      message: "RAG là gì",
      thread_id: "default",
    });

    const [a, b] = [forwarded(0).body.thread_id, forwarded(1).body.thread_id];
    expect(a).toMatch(/^visitor:[0-9a-f-]{36}$/);
    expect(b).toMatch(/^visitor:[0-9a-f-]{36}$/);
    expect(a).not.toBe(b);
    expect(first.headers.get("x-thread-id")).toBe(a.replace(/^visitor:/, ""));
    expect(second.headers.get("x-thread-id")).toBe(b.replace(/^visitor:/, ""));
  });

  it("never lets a visitor claim the owner's role or thread", async () => {
    await callPost(
      "chat/confirm",
      { thread_id: "owner:web-session", action_id: "owner:web-session" },
      { "x-actor": "owner", "x-admin-key": "wrong-key" }
    );

    const { headers, body } = forwarded();
    expect(headers["x-actor"]).toBe("visitor");
    expect(body).toEqual({
      thread_id: "visitor:owner:web-session",
      action_id: "visitor:owner:web-session",
    });
  });

  it("keeps ids the service already scoped for this caller", async () => {
    await callPost("chat/confirm", { action_id: "visitor:web-session" });

    expect(forwarded().body.action_id).toBe("visitor:web-session");
  });

  it("forwards chat/plan with strict x-actor scoping for visitor vs owner", async () => {
    await callPost(
      "chat/plan",
      { message: "xóa bài", tools: [] },
      { "x-actor": "owner" }
    );
    expect(forwarded(0).headers["x-actor"]).toBe("visitor");

    await callPost(
      "chat/plan",
      { message: "liệt kê", tools: [] },
      { "x-admin-key": "machine-key" }
    );
    expect(forwarded(1).headers["x-actor"]).toBe("owner");
  });
});

describe("Roadmap Assistant proxy — what it forwards", () => {
  it("streams the service's SSE body back unchanged", async () => {
    const sse =
      'event: token\ndata: {"delta":"Xin chào"}\n\nevent: done\ndata: {}\n\n';
    upstream.mockResolvedValueOnce(
      new Response(sse, { headers: { "Content-Type": "text/event-stream" } })
    );

    const res = await callPost("chat/stream", { message: "hi" });

    expect(res.headers.get("content-type")).toBe("text/event-stream");
    expect(await res.text()).toBe(sse);
  });

  it("returns 404 for paths outside the allowlist without calling the service", async () => {
    const res = await callPost("admin/delete-everything", { message: "x" });

    expect(res.status).toBe(404);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("only allows GET for health", async () => {
    const res = await GET(proxyRequest("health"), {
      params: Promise.resolve({ path: ["health"] }),
    });
    expect(res.status).toBe(200);
    expect(forwarded().url).toBe("https://rag.example.com/health");

    const notGettable = await GET(proxyRequest("chat"), {
      params: Promise.resolve({ path: ["chat"] }),
    });
    expect(notGettable.status).toBe(404);
  });

  it("returns 503 when the service URL or internal key is missing (fail-closed)", async () => {
    vi.stubEnv("RAG_INTERNAL_KEY", "");
    const res = await callPost("chat/stream", { message: "hi" });

    expect(res.status).toBe(503);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("rejects bodies that are not a JSON object", async () => {
    expect((await callPost("chat/stream", "not json")).status).toBe(400);
    expect((await callPost("chat/stream", ["a"])).status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("returns 502 when the service cannot be reached", async () => {
    upstream.mockRejectedValueOnce(new TypeError("fetch failed"));
    expect((await callPost("chat/stream", { message: "hi" })).status).toBe(502);
  });

  it("returns 502 when upstream headers stall past the header timeout", async () => {
    vi.useFakeTimers();
    upstream.mockImplementationOnce(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => reject(new DOMException("Aborted", "AbortError")),
            { once: true }
          );
        })
    );

    const pending = callPost("chat/stream", { message: "hi" });
    await vi.advanceTimersByTimeAsync(5_001);
    const res = await pending;

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      error: "Roadmap Assistant is unavailable.",
    });
  });

  it("clears the header timeout once SSE headers arrive so streams outlive the connect window", async () => {
    vi.useFakeTimers();
    let capturedSignal: AbortSignal | null | undefined;
    upstream.mockImplementationOnce(async (_url, init) => {
      capturedSignal = init?.signal;
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode("event: token\ndata: hello\n\n")
            );
            setTimeout(() => {
              controller.enqueue(
                new TextEncoder().encode("event: done\ndata: ok\n\n")
              );
              controller.close();
            }, 10_000);
          },
        }),
        { status: 200, headers: { "Content-Type": "text/event-stream" } }
      );
    });

    const res = await callPost("chat/stream", { message: "hi" });
    expect(res.status).toBe(200);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(capturedSignal?.aborted).toBe(false);
    expect(await res.text()).toContain("event: done");
  });

  it("rate limits visitors but not the owner", async () => {
    const ip = { "x-forwarded-for": "198.51.100.77" };
    const statuses: number[] = [];
    for (let i = 0; i < 31; i++)
      statuses.push(
        (await callPost("chat/stream", { message: "hi" }, ip)).status
      );
    expect(statuses.slice(0, 30).every((s) => s === 200)).toBe(true);
    expect(statuses[30]).toBe(429);

    const owner = await callPost(
      "chat/stream",
      { message: "hi" },
      { ...ip, "x-admin-key": "machine-key" }
    );
    expect(owner.status).toBe(200);
  });

  it("forwards the Context sheet's request scoped to the caller, without using up their questions", async () => {
    const ip = { "x-forwarded-for": "198.51.100.88" };
    for (let i = 0; i < 30; i++)
      await callPost("chat/stream", { message: "hi" }, ip);

    const res = await callPost(
      "chat/context",
      { thread_id: "web-session" },
      ip
    );

    expect(res.status).toBe(200);
    const { url, body } = forwarded(30);
    expect(url).toBe("https://rag.example.com/chat/context");
    expect(body).toEqual({ thread_id: "visitor:web-session" });
  });

  it("uses the 25s sync header timeout for chat/context so cold-start loads do not 502 at 5s", async () => {
    vi.useFakeTimers();
    const okPayload = JSON.stringify({ parts: [] });
    upstream.mockImplementationOnce(
      (_url, init) =>
        new Promise((resolve, reject) => {
          const timer = setTimeout(
            () =>
              resolve(
                new Response(okPayload, {
                  status: 200,
                  headers: { "Content-Type": "application/json" },
                })
              ),
            6_000
          );
          init?.signal?.addEventListener(
            "abort",
            () => {
              clearTimeout(timer);
              reject(new DOMException("Aborted", "AbortError"));
            },
            { once: true }
          );
        })
    );

    const pending = callPost("chat/context", { thread_id: "web-session" });
    await vi.advanceTimersByTimeAsync(6_001);
    const okRes = await pending;
    expect(okRes.status).toBe(200);

    upstream.mockImplementationOnce(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => reject(new DOMException("Aborted", "AbortError")),
            { once: true }
          );
        })
    );
    const stalled = callPost("chat/context", { thread_id: "web-session" });
    await vi.advanceTimersByTimeAsync(25_001);
    const timeoutRes = await stalled;
    expect(timeoutRes.status).toBe(502);
  });
});

describe("message length limit (P1-6)", () => {
  it("refuses a question over 2000 characters before calling the service", async () => {
    const res = await callPost("chat/stream", {
      message: "x".repeat(2001),
      thread_id: "t",
    });
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({
      error: "Câu hỏi quá dài. Bạn rút gọn giúp mình nhé.",
    });
    expect(upstream).not.toHaveBeenCalled();
  });

  it("forwards a question of exactly 2000 characters", async () => {
    const res = await callPost("chat/stream", {
      message: "x".repeat(2000),
      thread_id: "t",
    });
    expect(res.status).not.toBe(413);
    expect(upstream).toHaveBeenCalledTimes(1);
  });
});

describe("connector actor isolation", () => {
  it("strips spoofed connectors from Visitor requests while preserving Owner connectors", async () => {
    await callPost("chat/stream", {
      message: "Check mail",
      thread_id: "t-v",
      connectors: ["gmail"],
    });
    expect(forwarded(0).body.connectors).toBeUndefined();

    await callPost(
      "chat/stream",
      { message: "Check mail", thread_id: "t-o", connectors: ["gmail"] },
      { "x-admin-key": "machine-key" }
    );
    expect(forwarded(1).body.connectors).toEqual(["gmail"]);
  });
});

describe("Owner-only MCP JSON routes (ADR-0027)", () => {
  it("blocks Visitors with 403 on mcp/retrieve and mcp/action-queue without calling upstream", async () => {
    const retrieveRes = await callPost("mcp/retrieve", {
      query: "hybrid search",
    });
    const queueRes = await callPost("mcp/action-queue", { scope: "all" });

    expect(retrieveRes.status).toBe(403);
    expect(queueRes.status).toBe(403);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("forwards Owner requests (via x-admin-key) to mcp/retrieve and mcp/action-queue", async () => {
    const headers = { "x-admin-key": "machine-key" };
    const retrieveRes = await callPost(
      "mcp/retrieve",
      { query: "hybrid search", limit: 4 },
      headers
    );
    const queueRes = await callPost(
      "mcp/action-queue",
      { scope: "digest" },
      headers
    );

    expect(retrieveRes.status).toBe(200);
    expect(queueRes.status).toBe(200);
    expect(forwarded(0).url).toBe("https://rag.example.com/mcp/retrieve");
    expect(forwarded(0).headers["x-actor"]).toBe("owner");
    expect(forwarded(1).url).toBe("https://rag.example.com/mcp/action-queue");
    expect(forwarded(1).headers["x-actor"]).toBe("owner");
  });
});
