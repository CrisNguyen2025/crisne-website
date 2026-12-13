"use client";

import React, { useMemo, useState } from "react";
import { Cpu, Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import {
  buildTechstackSourceSuggestions,
  type TechstackSourceSuggestion,
} from "@/lib/news/techstack-watch";
import type { NewsSourceDto } from "@/lib/news/schemas";
import * as newsService from "@/logic/news/newsService";

interface TechstackSourceSuggestionsProps {
  detectedTech: readonly string[];
  existingSources: readonly NewsSourceDto[];
  onAdded: () => void;
}

/**
 * One-tap `github_release` News Source suggestions seeded from Owner's cached GitHub Connector dependencies.
 */
export function TechstackSourceSuggestions({
  detectedTech,
  existingSources,
  onAdded,
}: TechstackSourceSuggestionsProps) {
  const { toast } = useToast();
  const [busyRepo, setBusyRepo] = useState<string | null>(null);
  const [addedRepos, setAddedRepos] = useState<Set<string>>(() => new Set());

  const suggestions = useMemo(
    () =>
      buildTechstackSourceSuggestions(detectedTech, existingSources).filter(
        (s) => !addedRepos.has(s.repoSlug)
      ),
    [addedRepos, detectedTech, existingSources]
  );

  if (suggestions.length === 0) return null;

  const handleFollow = async (suggestion: TechstackSourceSuggestion) => {
    if (busyRepo) return;
    setBusyRepo(suggestion.repoSlug);
    try {
      await newsService.createNewsSource({
        feedUrl: suggestion.feedUrl,
        name: suggestion.name,
        enabled: true,
        sourceType: "github_release",
        crawlSince: new Date().toISOString(),
        lazySummarize: false,
      });
      setAddedRepos((prev) => new Set(prev).add(suggestion.repoSlug));
      onAdded();
      toast(`Đã theo dõi release ${suggestion.tech}`, "success");
    } catch (error) {
      toast(
        error instanceof Error
          ? error.message
          : "Không thể thêm nguồn GitHub Release.",
        "error"
      );
    } finally {
      setBusyRepo(null);
    }
  };

  return (
    <div
      data-testid="techstack-source-suggestions"
      className="space-y-2.5 rounded-2xl border border-border bg-card p-3.5"
    >
      <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
        <Cpu
          className="size-3.5 shrink-0 text-[var(--editorial-accent)]"
          aria-hidden="true"
        />
        <span>Gợi ý theo dõi từ GitHub Repo</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {suggestions.slice(0, 6).map((suggestion) => {
          const isBusy = busyRepo === suggestion.repoSlug;
          return (
            <Button
              key={suggestion.repoSlug}
              type="button"
              variant="outline"
              size="xs"
              disabled={Boolean(busyRepo)}
              data-testid={`techstack-suggest-${suggestion.repoSlug}`}
              onClick={() => void handleFollow(suggestion)}
              className="h-7 cursor-pointer gap-1 rounded-full bg-background px-2.5 text-xs"
            >
              {isBusy ? (
                <Loader2 className="size-3 animate-spin" aria-hidden="true" />
              ) : (
                <Plus className="size-3" aria-hidden="true" />
              )}
              <span>{suggestion.tech}</span>
            </Button>
          );
        })}
      </div>
    </div>
  );
}
