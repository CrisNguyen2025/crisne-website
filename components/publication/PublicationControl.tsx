"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Link2, Loader2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { publicationPath } from "@/lib/publication/paths";

const REVOKE_CONFIRM_RESET_MS = 4_000;
const COPIED_RESET_MS = 2_000;
const PILL = "h-9 rounded-full px-3 text-xs sm:h-8 sm:text-sm";

interface PublicationControlProps {
  /** Owner API for this item, e.g. `/api/news/<id>/publication`; POST publishes, DELETE revokes. */
  endpoint: string;
  /** Current token when known; undefined means unknown, and Publish returns the existing link if any. */
  initialToken?: string | null;
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Publish / Copy link / Revoke for one item (ADR-0022). Render it with `key={itemId}` so switching
 * items resets the local state.
 */
export function PublicationControl({ endpoint, initialToken }: PublicationControlProps) {
  const { toast } = useToast();
  const [token, setToken] = useState<string | null>(initialToken ?? null);
  const [isBusy, setIsBusy] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  useEffect(() => {
    if (!confirmRevoke || isBusy) return;
    const timer = window.setTimeout(() => setConfirmRevoke(false), REVOKE_CONFIRM_RESET_MS);
    return () => window.clearTimeout(timer);
  }, [confirmRevoke, isBusy]);

  useEffect(() => {
    if (!isCopied) return;
    const timer = window.setTimeout(() => setIsCopied(false), COPIED_RESET_MS);
    return () => window.clearTimeout(timer);
  }, [isCopied]);

  const copyLink = async (value: string) => {
    const url = `${window.location.origin}${publicationPath(value)}`;
    if (await copyToClipboard(url)) {
      setIsCopied(true);
      toast("Đã copy link chỉ đọc");
    } else {
      toast(`Không copy được, link: ${url}`, "error");
    }
  };

  const handlePublish = async () => {
    setIsBusy(true);
    try {
      const res = await fetch(endpoint, { method: "POST" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { token: string };
      setToken(data.token);
      await copyLink(data.token);
    } catch {
      toast("Không tạo được link, thử lại sau", "error");
    } finally {
      setIsBusy(false);
    }
  };

  const handleRevoke = async () => {
    setIsBusy(true);
    try {
      const res = await fetch(endpoint, { method: "DELETE" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setToken(null);
      setConfirmRevoke(false);
      toast("Đã thu hồi link, người có link không còn xem được");
    } catch {
      toast("Không thu hồi được link, thử lại sau", "error");
    } finally {
      setIsBusy(false);
    }
  };

  if (!token) {
    return (
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={isBusy}
        onClick={handlePublish}
        className={PILL}
      >
        {isBusy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Link2 aria-hidden="true" />}
        Publish
      </Button>
    );
  }

  if (confirmRevoke) {
    return (
      <span className="inline-flex items-center gap-1.5 motion-safe:animate-in motion-safe:fade-in">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isBusy}
          onClick={() => setConfirmRevoke(false)}
          className={PILL}
        >
          Huỷ
        </Button>
        <Button
          type="button"
          variant="destructive"
          size="sm"
          disabled={isBusy}
          onClick={handleRevoke}
          className={PILL}
        >
          {isBusy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Undo2 aria-hidden="true" />}
          Xác nhận thu hồi
        </Button>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5">
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => copyLink(token)}
        className={PILL}
      >
        {isCopied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {isCopied ? "Đã copy" : "Copy link"}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => setConfirmRevoke(true)}
        className={`${PILL} text-muted-foreground`}
      >
        <Undo2 aria-hidden="true" />
        Thu hồi
      </Button>
    </span>
  );
}
