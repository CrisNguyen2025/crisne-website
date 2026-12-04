"use client";

import React, { useState } from "react";
import { Check, Copy, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";

export function PublicationShareActions({
  title,
  markdown,
}: {
  title: string;
  markdown: string;
}) {
  const [copiedMd, setCopiedMd] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const handleCopyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(markdown);
      setCopiedMd(true);
      window.setTimeout(() => setCopiedMd(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted contexts
    }
  };

  const handleShare = async () => {
    const shareUrl = typeof window !== "undefined" ? window.location.href : "";
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ title, url: shareUrl });
        return;
      } catch {
        // User cancelled or share unsupported; fall back to copying link
      }
    }
    try {
      if (shareUrl) {
        await navigator.clipboard.writeText(shareUrl);
        setCopiedLink(true);
        window.setTimeout(() => setCopiedLink(false), 1800);
      }
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => void handleCopyMarkdown()}
        className="h-8 gap-1.5 px-2.5 text-xs font-medium cursor-pointer"
      >
        {copiedMd ? (
          <Check className="size-3.5 text-[var(--status-known)]" aria-hidden="true" />
        ) : (
          <Copy className="size-3.5" aria-hidden="true" />
        )}
        <span>{copiedMd ? "Đã sao chép Markdown" : "Copy Markdown"}</span>
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => void handleShare()}
        className="h-8 gap-1.5 px-2.5 text-xs font-medium cursor-pointer"
      >
        {copiedLink ? (
          <Check className="size-3.5 text-[var(--status-known)]" aria-hidden="true" />
        ) : (
          <Share2 className="size-3.5" aria-hidden="true" />
        )}
        <span>{copiedLink ? "Đã chép link" : "Chia sẻ"}</span>
      </Button>
    </div>
  );
}
