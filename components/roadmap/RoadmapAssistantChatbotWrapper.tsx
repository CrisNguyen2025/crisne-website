"use client";

import dynamic from "next/dynamic";
import { Sparkles } from "lucide-react";
import { AbotMascot } from "@/roadmap-rag-assistant/sdk/typescript/src/react/components/AbotMascot";
import type { RoadmapAssistantChatbotProps } from "./RoadmapAssistantChatbot";

function AbotLauncherFallback() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed right-4 bottom-[calc(1.25rem+env(safe-area-inset-bottom))] z-50 flex h-11 select-none items-center gap-2 rounded-full border border-border/30 bg-foreground pl-2.5 pr-4 text-sm font-medium tracking-normal text-background shadow-lg md:right-6 md:bottom-6"
    >
      <AbotMascot size={30} interactive={false} />
      <span>Abot</span>
      <Sparkles className="size-3.5 text-steel-light" aria-hidden="true" />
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
