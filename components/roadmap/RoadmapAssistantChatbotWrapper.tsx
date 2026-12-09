"use client";

import dynamic from "next/dynamic";
import { AbotMascot } from "@/roadmap-rag-assistant/sdk/typescript/src/react/components/AbotMascot";
import { SparklesIcon } from "@/roadmap-rag-assistant/sdk/typescript/src/react/icons";
import type { RoadmapAssistantChatbotProps } from "./RoadmapAssistantChatbot";

function AbotLauncherFallback() {
  return (
    <div
      aria-hidden="true"
      className="cbot-launcher-lens pointer-events-none fixed right-4 bottom-[calc(1.25rem+env(safe-area-inset-bottom))] z-50 flex h-11.5 select-none items-center gap-2 rounded-full pl-2.5 pr-4 text-sm font-semibold tracking-tight md:right-6 md:bottom-6"
    >
      <span className="relative z-10 inline-flex items-center gap-2">
        <AbotMascot size={30} interactive={false} />
        <span>Cbot</span>
        <SparklesIcon />
      </span>
    </div>
  );
}

export const RoadmapAssistantChatbot = dynamic<RoadmapAssistantChatbotProps>(
  () =>
    import("./RoadmapAssistantChatbot").then(
      (mod) => mod.RoadmapAssistantChatbot
    ),
  {
    ssr: false,
    loading: () => <AbotLauncherFallback />,
  }
);
