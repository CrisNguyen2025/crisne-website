"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Link2, Loader2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { publicationPath } from "@/lib/publication/paths";

const REVOKE_CONFIRM_RESET_MS = 4_000;
const COPIED_RESET_MS = 2_000;
const PILL = "h-9 rounded-full px-3 text-xs sm:h-8 sm:text-sm";
const MENU_ROW =
  "h-auto w-full justify-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground sm:text-sm cursor-pointer";

interface PublicationControlProps {
  /** Owner API for this item, e.g. `/api/news/<id>/publication`; POST publishes, DELETE revokes. */
  endpoint: string;
  /** Current token when known; undefined means unknown, and Publish returns the existing link if any. */
  initialToken?: string | null;
  /** Presentation mode: standalone pills (default) or rows inside a `role="menu"` overflow popover. */
  variant?: "pill" | "menu";
  /** Role applied to interactive menu rows when `variant="menu"`. */
  itemRole?: "menuitem";
  /** Optional callback notified whenever publish or revoke mutates the active token. */
  onTokenChange?: (token: string | null) => void;
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

interface PublicationViewProps {
  token: string | null;
  isBusy: boolean;
  isCopied: boolean;
  confirmRevoke: boolean;
  itemRole?: "menuitem";
  onPublish: () => void;
  onCopy: (value: string) => void;
  onAskRevoke: () => void;
  onCancelRevoke: () => void;
  onConfirmRevoke: () => void;
}

function PublicationMenuRows({
  token,
  isBusy,
  isCopied,
  confirmRevoke,
  itemRole,
  onPublish,
  onCopy,
  onAskRevoke,
  onCancelRevoke,
  onConfirmRevoke,
}: PublicationViewProps) {
  if (!token) {
    return (
      <Button
        type="button"
        role={itemRole}
        variant="ghost"
        disabled={isBusy}
        onClick={onPublish}
        className={MENU_ROW}
      >
        {isBusy ? (
          <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />
        ) : (
          <Link2 className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        )}
        <span className="flex-1">Publish</span>
      </Button>
    );
  }

  if (confirmRevoke) {
    return (
      <div className="space-y-1.5 rounded-lg bg-muted/60 p-2 motion-safe:animate-in motion-safe:fade-in">
        <p className="text-xs font-medium text-foreground">Thu hồi link chỉ đọc?</p>
        <div className="flex items-center justify-end gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={isBusy}
            onClick={onCancelRevoke}
            className="cursor-pointer"
          >
            Huỷ
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="xs"
            disabled={isBusy}
            onClick={onConfirmRevoke}
            className="gap-1 cursor-pointer"
          >
            {isBusy ? <Loader2 className="size-3 animate-spin" aria-hidden="true" /> : <Undo2 className="size-3" aria-hidden="true" />}
            Xác nhận thu hồi
          </Button>
        </div>
      </div>
    );
  }

  return (
    <>
      <Button
        type="button"
        role={itemRole}
        variant="ghost"
        onClick={() => onCopy(token)}
        className={MENU_ROW}
      >
        {isCopied ? (
          <Check className="size-4 shrink-0 text-[var(--status-known)]" aria-hidden="true" />
        ) : (
          <Copy className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        )}
        <span className="flex-1">{isCopied ? "Đã copy" : "Copy link"}</span>
      </Button>
      <Button
        type="button"
        role={itemRole}
        variant="ghost"
        onClick={onAskRevoke}
        className={`${MENU_ROW} text-muted-foreground hover:text-destructive`}
      >
        <Undo2 className="size-4 shrink-0" aria-hidden="true" />
        <span className="flex-1">Thu hồi</span>
      </Button>
    </>
  );
}

function PublicationPillControls({
  token,
  isBusy,
  isCopied,
  confirmRevoke,
  onPublish,
  onCopy,
  onAskRevoke,
  onCancelRevoke,
  onConfirmRevoke,
}: PublicationViewProps) {
  if (!token) {
    return (
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={isBusy}
        onClick={onPublish}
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
          onClick={onCancelRevoke}
          className={PILL}
        >
          Huỷ
        </Button>
        <Button
          type="button"
          variant="destructive"
          size="sm"
          disabled={isBusy}
          onClick={onConfirmRevoke}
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
        onClick={() => onCopy(token)}
        className={PILL}
      >
        {isCopied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {isCopied ? "Đã copy" : "Copy link"}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onAskRevoke}
        className={`${PILL} text-muted-foreground`}
      >
        <Undo2 aria-hidden="true" />
        Thu hồi
      </Button>
    </span>
  );
}

/**
 * Publish / Copy link / Revoke for one item (ADR-0022). Render it with `key={itemId}` so switching
 * items resets the local state.
 */
export function PublicationControl({
  endpoint,
  initialToken,
  variant = "pill",
  itemRole,
  onTokenChange,
}: PublicationControlProps) {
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
      onTokenChange?.(data.token);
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
      onTokenChange?.(null);
      setConfirmRevoke(false);
      toast("Đã thu hồi link, người có link không còn xem được");
    } catch {
      toast("Không thu hồi được link, thử lại sau", "error");
    } finally {
      setIsBusy(false);
    }
  };

  const viewProps: PublicationViewProps = {
    token,
    isBusy,
    isCopied,
    confirmRevoke,
    itemRole,
    onPublish: () => void handlePublish(),
    onCopy: (value) => void copyLink(value),
    onAskRevoke: () => setConfirmRevoke(true),
    onCancelRevoke: () => setConfirmRevoke(false),
    onConfirmRevoke: () => void handleRevoke(),
  };

  return variant === "menu" ? (
    <PublicationMenuRows {...viewProps} />
  ) : (
    <PublicationPillControls {...viewProps} />
  );
}
