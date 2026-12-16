// @vitest-environment jsdom
import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { triggerAbotPrompt } from "@/lib/roadmap/abot-trigger";
import { RoadmapChatbotWidget } from "@/roadmap-rag-assistant/sdk/typescript/src/react/RoadmapChatbotWidget";
import { getWelcomeSuggestions } from "@/roadmap-rag-assistant/sdk/typescript/src/react/welcome";

const BASE = "/api/roadmap-assistant";

function sseStream(events: Array<{ event: string; data: unknown }>) {
  const payload = events
    .map((e) => `event: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`)
    .join("");
  return new Response(
    new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode(payload));
        c.close();
      },
    }),
    { status: 200, headers: { "Content-Type": "text/event-stream" } }
  );
}

describe("Mobile 1-tap /digest button (Owner-only, keyboard-safe)", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.__cbotPendingPrompt = null;
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    window.__cbotPendingPrompt = null;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("hides /digest controls from Visitors across Composer, + menu, and Welcome suggestions", () => {
    expect(getWelcomeSuggestions(undefined, false).some((s) => s.prompt === "/digest")).toBe(false);
    expect(getWelcomeSuggestions(undefined, true).some((s) => s.prompt === "/digest")).toBe(true);

    render(<RoadmapChatbotWidget baseUrl={BASE} initialOpen canWrite={false} />);
    expect(screen.queryByTestId("composer-digest-btn")).toBeNull();

    fireEvent.click(screen.getByTestId("composer-add-context-btn"));
    expect(screen.queryByTestId("add-context-digest-item")).toBeNull();
  });

  it("sends /digest in 1 tap from composer-toolbar without opening mobile keyboard, and hides pill while typing", async () => {
    const sentMessages: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/chat/stream")) {
          const body = JSON.parse(String(init?.body ?? "{}")) as { message?: string };
          sentMessages.push(body.message ?? "");
          return sseStream([
            {
              event: "done",
              data: { message: "🗓️ Bản tin ôn tập hôm nay: 2 bài đến hạn" },
            },
          ]);
        }
        return new Response("{}", { status: 404 });
      })
    );

    render(<RoadmapChatbotWidget baseUrl={BASE} initialOpen canWrite />);

    const textarea = screen.getByPlaceholderText("Hỏi Cbot…") as HTMLTextAreaElement;
    const focusSpy = vi.spyOn(textarea, "focus");
    const blurSpy = vi.spyOn(textarea, "blur");

    // Typing hides the Digest pill to preserve mobile horizontal space; clearing restores it
    fireEvent.change(textarea, { target: { value: "Đang gõ dở" } });
    expect(screen.queryByTestId("composer-digest-btn")).toBeNull();

    fireEvent.change(textarea, { target: { value: "" } });
    const digestBtn = screen.getByTestId("composer-digest-btn");
    focusSpy.mockClear();
    blurSpy.mockClear();

    fireEvent.click(digestBtn);

    await screen.findByText(/Bản tin ôn tập hôm nay: 2 bài đến hạn/);
    expect(sentMessages).toEqual(["/digest"]);
    expect(focusSpy).not.toHaveBeenCalled();
    expect(blurSpy).toHaveBeenCalled();
  });

  it("opens a closed Cbot drawer and runs /digest when triggerAbotPrompt('/digest') fires via external prompt bridge", async () => {
    const sentMessages: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/chat/stream")) {
          const body = JSON.parse(String(init?.body ?? "{}")) as { message?: string };
          sentMessages.push(body.message ?? "");
          return sseStream([
            { event: "done", data: { message: "🗓️ Digest từ nút Home mobile" } },
          ]);
        }
        return new Response("{}", { status: 404 });
      })
    );

    // Queue before mount (simulating tap while next/dynamic chunk is still loading)
    triggerAbotPrompt("/digest");
    render(<RoadmapChatbotWidget baseUrl={BASE} initialOpen={false} canWrite />);

    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    await screen.findByText("🗓️ Digest từ nút Home mobile");
    expect(sentMessages).toEqual(["/digest"]);
  });
});
