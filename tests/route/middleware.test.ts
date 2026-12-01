import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const authMock = vi.hoisted(() =>
  vi.fn((handler: (req: NextRequest & { auth?: { user?: { email?: string } } | null }) => unknown) => {
    return async (req: NextRequest & { auth?: { user?: { email?: string } } | null }) => {
      return handler(req);
    };
  })
);

vi.mock("@/auth", () => ({ auth: authMock }));

import middleware, { config } from "@/middleware";

const createRequest = (
  pathname: string,
  options: {
    headers?: Record<string, string>;
    auth?: { user?: { email?: string } } | null;
  } = {}
) => {
  const req = new NextRequest(`http://localhost:3334${pathname}`, {
    headers: options.headers,
  }) as NextRequest & { auth?: { user?: { email?: string } } | null };
  req.auth = options.auth ?? null;
  return req;
};

describe("Private App Middleware Auth Guard", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DEV_OWNER_BYPASS", "false");
    vi.stubEnv("AUTH_OWNER_EMAILS", "owner@example.com");
    vi.stubEnv("ADMIN_API_KEY", "secret");
  });

  it("redirects unauthenticated page requests to /login with callbackUrl", async () => {
    const req = createRequest("/");
    const res = (await middleware(req, {} as never)) as Response;
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost:3334/login?callbackUrl=%2F");
  });

  it("returns 401 JSON for unauthenticated API requests", async () => {
    const req = createRequest("/api/v1/roadmaps");
    const res = (await middleware(req, {} as never)) as Response;
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
  });

  it("lets the share target POST fallback through without a session so the shared link is not dropped", async () => {
    const res = (await middleware(createRequest("/share/quick"), {} as never)) as Response;
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });

  it("still guards the GET /share page and anything under /share/quick", async () => {
    for (const pathname of ["/share?url=https%3A%2F%2Fexample.com", "/share/quick/status"]) {
      const res = (await middleware(createRequest(pathname), {} as never)) as Response;
      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toContain("/login?callbackUrl=");
    }
  });

  it("allows unauthenticated access to /login", async () => {
    const req = createRequest("/login");
    const res = (await middleware(req, {} as never)) as Response;
    expect(res.headers.get("location")).toBeNull();
  });

  it("redirects authenticated owner away from /login to /", async () => {
    const req = createRequest("/login", {
      auth: { user: { email: "owner@example.com" } },
    });
    const res = (await middleware(req, {} as never)) as Response;
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost:3334/");
  });

  it("allows requests with valid x-admin-key machine header", async () => {
    const req = createRequest("/api/v1/roadmaps", {
      headers: { "x-admin-key": "secret" },
    });
    const res = (await middleware(req, {} as never)) as Response;
    expect(res.headers.get("location")).toBeNull();
    expect(res.status).not.toBe(401);
  });

  it("rejects requests with invalid x-admin-key header", async () => {
    const req = createRequest("/api/v1/roadmaps", {
      headers: { "x-admin-key": "wrong" },
    });
    const res = (await middleware(req, {} as never)) as Response;
    expect(res.status).toBe(401);
  });

  it("rejects unauthenticated requests carrying arbitrary x-internal-key header", async () => {
    const req = createRequest("/api/roadmap-assistant/chat", {
      headers: { "x-internal-key": "internal" },
    });
    const res = (await middleware(req, {} as never)) as Response;
    expect(res.status).toBe(401);
  });

  it("allows access to public health check", async () => {
    const req = createRequest("/api/roadmap-assistant/health");
    const res = (await middleware(req, {} as never)) as Response;
    expect(res.headers.get("location")).toBeNull();
    expect(res.status).not.toBe(401);
  });

  it("forwards /api/news/cron with case-insensitive Bearer header or vercel-cron user-agent to route handler", async () => {
    const bearerRes = (await middleware(
      createRequest("/api/news/cron", {
        headers: { authorization: "bearer some-token" },
      }),
      {} as never
    )) as Response;
    expect(bearerRes.status).not.toBe(401);

    const uaRes = (await middleware(
      createRequest("/api/news/cron", {
        headers: { "user-agent": "vercel-cron/1.0" },
      }),
      {} as never
    )) as Response;
    expect(uaRes.status).not.toBe(401);

    const anonRes = (await middleware(createRequest("/api/news/cron"), {} as never)) as Response;
    expect(anonRes.status).toBe(401);
  });

  it("allows access to pages when authenticated as owner", async () => {
    const req = createRequest("/roadmaps/ai", {
      auth: { user: { email: "owner@example.com" } },
    });
    const res = (await middleware(req, {} as never)) as Response;
    expect(res.headers.get("location")).toBeNull();
  });

  it("allows access in development when DEV_OWNER_BYPASS=true", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("DEV_OWNER_BYPASS", "true");
    const req = createRequest("/");
    const res = (await middleware(req, {} as never)) as Response;
    expect(res.headers.get("location")).toBeNull();
  });

  it("preserves full query string in callbackUrl when redirecting /share", async () => {
    const req = createRequest("/share?url=https%3A%2F%2Fyoutube.com%2Fwatch%3Fv%3Dabc&title=Test");
    const res = (await middleware(req, {} as never)) as Response;
    expect(res.status).toBe(307);
    const location = res.headers.get("location");
    expect(location).toBeTruthy();
    const locationUrl = new URL(location!);
    expect(locationUrl.pathname).toBe("/login");
    const callbackUrl = locationUrl.searchParams.get("callbackUrl");
    expect(callbackUrl).toBe("/share?url=https%3A%2F%2Fyoutube.com%2Fwatch%3Fv%3Dabc&title=Test");
  });

  it("redirects signed-out requests for /news pages to /login (ADR-0019: no public News)", async () => {
    for (const path of ["/news", "/news/sources", "/news/nextjs-cache-components-explained"]) {
      const req = createRequest(path);
      const res = (await middleware(req, {} as never)) as Response;
      expect(res.status).toBe(307);
      const locationUrl = new URL(res.headers.get("location")!);
      expect(locationUrl.pathname).toBe("/login");
      expect(locationUrl.searchParams.get("callbackUrl")).toBe(path);
    }
  });

  it("lets the Owner open /news", async () => {
    const req = createRequest("/news", { auth: { user: { email: "owner@example.com" } } });
    const res = (await middleware(req, {} as never)) as Response;
    expect(res.headers.get("location")).toBeNull();
  });

  it("lets signed-out Visitors open a Publication link /p/<token> (ADR-0022)", async () => {
    const res = (await middleware(
      createRequest("/p/AbCdEfGhIjKlMnOpQrStUvWxYz012345"),
      {} as never
    )) as Response;
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });

  it("still guards paths that only look like the Publication prefix", async () => {
    for (const path of ["/p", "/portfolio", "/pxyz", "/news"]) {
      const res = (await middleware(createRequest(path), {} as never)) as Response;
      expect(res.status).toBe(307);
      expect(new URL(res.headers.get("location")!).pathname).toBe("/login");
    }
    const apiRes = (await middleware(createRequest("/api/p/abc"), {} as never)) as Response;
    expect(apiRes.status).toBe(401);
  });

  describe("matcher", () => {
    // Next.js anchors each matcher pattern to the whole pathname
    const runsMiddleware = (pathname: string) =>
      config.matcher.some((pattern) => new RegExp(`^${pattern}$`).test(pathname));

    it("keeps the PWA manifest, service worker, and icons public so Chrome can install the app", () => {
      expect(runsMiddleware("/manifest.webmanifest")).toBe(false);
      expect(runsMiddleware("/sw.js")).toBe(false);
      expect(runsMiddleware("/pwa-icon-192.png")).toBe(false);
      expect(runsMiddleware("/pwa-icon-512.png")).toBe(false);
      expect(runsMiddleware("/pwa-icon-maskable-512.png")).toBe(false);
    });

    it("still guards private pages and the share target", () => {
      expect(runsMiddleware("/news")).toBe(true);
      expect(runsMiddleware("/share")).toBe(true);
      expect(runsMiddleware("/api/news")).toBe(true);
    });
  });
});
