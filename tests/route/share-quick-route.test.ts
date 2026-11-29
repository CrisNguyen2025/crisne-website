import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST } from "@/app/(news)/share/quick/route";

const formRequest = (fields: Record<string, string>) => {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return new NextRequest("http://localhost:3334/share/quick", { method: "POST", body: form });
};

describe("POST /share/quick (share target fallback without service worker)", () => {
  it("turns the multipart share into a 303 GET /share with the same fields", async () => {
    const res = await POST(
      formRequest({
        url: "https://www.tiktok.com/@a/video/1",
        title: "Video",
        text: "Xem nè https://www.tiktok.com/@a/video/1",
      })
    );

    expect(res.status).toBe(303);
    const location = new URL(res.headers.get("location") ?? "");
    expect(location.pathname).toBe("/share");
    expect(location.searchParams.get("url")).toBe("https://www.tiktok.com/@a/video/1");
    expect(location.searchParams.get("title")).toBe("Video");
    expect(location.searchParams.get("text")).toBe("Xem nè https://www.tiktok.com/@a/video/1");
  });

  it("drops empty fields", async () => {
    const res = await POST(formRequest({ url: "  ", text: "https://example.com/a" }));
    const location = new URL(res.headers.get("location") ?? "");
    expect(location.searchParams.has("url")).toBe(false);
    expect(location.searchParams.get("text")).toBe("https://example.com/a");
  });

  it("falls back to plain /share when the body is not form data", async () => {
    const res = await POST(
      new NextRequest("http://localhost:3334/share/quick", {
        method: "POST",
        body: "{not form}",
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(res.status).toBe(303);
    expect(new URL(res.headers.get("location") ?? "").pathname).toBe("/share");
    expect(new URL(res.headers.get("location") ?? "").search).toBe("");
  });

  it("redirects a direct GET to /share", () => {
    const res = GET(new NextRequest("http://localhost:3334/share/quick"));
    expect(res.status).toBe(303);
    expect(new URL(res.headers.get("location") ?? "").pathname).toBe("/share");
  });
});
