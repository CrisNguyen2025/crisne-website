// @vitest-environment jsdom
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const pathnameMock = vi.hoisted(() => vi.fn<() => string | null>(() => "/"));

vi.mock("next/navigation", () => ({
  usePathname: () => pathnameMock(),
}));

vi.mock("@/components/floating-bot/FloatingChatBotWrapper", () => ({
  FloatingChatBot: () => <div data-testid="floating-chatbot" />,
}));

vi.mock("@/components/roadmap/RoadmapAssistantChatbotWrapper", () => ({
  RoadmapAssistantChatbot: () => <div data-testid="roadmap-chatbot" />,
}));

import { SiteChatbot } from "@/components/site-chatbot";

describe("SiteChatbot route visibility", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it.each(["/digest", "/digest/nested", "/news", "/share"])(
    "hides all chatbots on %s",
    (path) => {
      pathnameMock.mockReturnValue(path);
      render(<SiteChatbot />);
      expect(screen.queryByTestId("roadmap-chatbot")).toBeNull();
      expect(screen.queryByTestId("floating-chatbot")).toBeNull();
    }
  );

  it.each(["/", "/ai/vector-embeddings"])(
    "renders RoadmapAssistantChatbot on %s",
    (path) => {
      pathnameMock.mockReturnValue(path);
      render(<SiteChatbot />);
      expect(screen.getByTestId("roadmap-chatbot")).toBeTruthy();
      expect(screen.queryByTestId("floating-chatbot")).toBeNull();
    }
  );

  it("renders FloatingChatBot on /portfolio", () => {
    pathnameMock.mockReturnValue("/portfolio");
    render(<SiteChatbot />);
    expect(screen.getByTestId("floating-chatbot")).toBeTruthy();
    expect(screen.queryByTestId("roadmap-chatbot")).toBeNull();
  });
});
