"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, Check, Loader2, Rss, StickyNote, X } from "lucide-react";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { NEWS_CONTENT_TYPE_TAGS } from "@/lib/news/content-type";
import { NEWS_PATH } from "@/lib/news/paths";
import { normalizeTagList, type ShareTikTokProfileDto } from "@/lib/news/schemas";
import { buildSharePreview, type SharePreviewMeta } from "@/lib/news/share-preview";
import {
  NEWS_BRAND_ICON_SRC,
  NEWS_BRAND_ICON_SRCSET,
} from "@/lib/pwa/brand-assets";
import { cn } from "@/lib/utils";
import {
  followTikTokNewsSource,
  ingestNewsUrl,
  updateNewsItem,
} from "@/logic/news/newsService";

/** Show "Đã lưu" briefly, then hand control back to the app the Owner shared from. */
const CLOSE_DELAY_MS = 700;
const FOLLOW_CLOSE_DELAY_MS = 900;
/** window.close() is ignored when the window has history; after this the Back hint appears. */
const CLOSE_FALLBACK_MS = 300;
const MAX_SHARE_TAGS = 5;

type ShareState =
  | { status: "loading" }
  | {
      status: "success";
      isDuplicate: boolean;
      itemId: string | null;
      initialTags: string[];
      tiktokProfile: ShareTikTokProfileDto | null;
    }
  | { status: "error"; message: string };

type SourceFollowStatus = "idle" | "saving" | "followed" | "error";

function isActivelyFollowed(profile: ShareTikTokProfileDto | null): boolean {
  return Boolean(
    profile &&
      profile.existingSourceId &&
      profile.existingSourceEnabled &&
      profile.existingAutoDeepSummarize
  );
}

interface ShareTargetClientProps {
  url: string;
  title?: string;
  text?: string;
}

function triggerShareHaptic(pattern: number | number[]) {
  try {
    if (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore vibration unsupported or restricted contexts
  }
}

function ShareBrandMark({ visible }: { visible: boolean }) {
  return (
    /* eslint-disable-next-line @next/next/no-img-element -- static small PWA icon rendered inside share medallion */
    <img
      src={NEWS_BRAND_ICON_SRC}
      srcSet={NEWS_BRAND_ICON_SRCSET}
      alt=""
      aria-hidden="true"
      width={76}
      height={76}
      decoding="sync"
      className={cn(
        "share-medallion-layer size-19 rounded-full object-contain",
        visible ? "scale-100 opacity-100" : "pointer-events-none scale-90 opacity-0"
      )}
    />
  );
}

function ShareCaptureEqualizer() {
  return (
    <span aria-hidden="true" className="share-eq">
      <span className="share-eq-bar share-eq-bar-1" />
      <span className="share-eq-bar share-eq-bar-2" />
      <span className="share-eq-bar share-eq-bar-3" />
      <span className="share-eq-bar share-eq-bar-4" />
    </span>
  );
}

function resolveOpenActionLabel(state: ShareState, isOpening: boolean): string {
  if (isOpening) return "Đang mở News…";
  return state.status === "success" ? "Mở ngay" : "Về News";
}

function resolveStatusCopy(
  state: ShareState,
  preview: SharePreviewMeta,
  isOpening: boolean,
  sourceFollowStatus: SourceFollowStatus
): { heading: string; detail: string } {
  if (isOpening) {
    return { heading: "Đang mở News…", detail: "Đang chuyển vào hộp tin…" };
  }
  if (state.status === "loading") {
    return { heading: "Đang lưu…", detail: "Đang thêm vào hàng đợi…" };
  }
  if (state.status === "success") {
    if (sourceFollowStatus === "followed" && state.tiktokProfile) {
      return {
        heading: `Đã theo dõi ${state.tiktokProfile.handle}`,
        detail: "Video mới đăng từ lúc này sẽ tự crawl & tóm tắt về News.",
      };
    }
    if (state.isDuplicate) {
      return {
        heading: "Đã có trong News",
        detail: "Bài này đã có trong hàng đợi.",
      };
    }
    const detail =
      preview.platform === "web"
        ? "Đã thêm vào hàng đợi xử lý."
        : `Đã thêm vào hàng đợi · Quay lại ${preview.platformName} được ngay`;
    return { heading: "Đã lưu", detail };
  }
  return { heading: "Chưa lưu được", detail: state.message };
}

function ShareOrbitStage({
  status,
  isOpening,
  contextLabel,
  heading,
  detail,
}: {
  status: ShareState["status"];
  isOpening: boolean;
  contextLabel: string;
  heading: string;
  detail: string;
}) {
  const isLoading = status === "loading" || isOpening;
  const isSuccess = status === "success" && !isOpening;
  const isError = status === "error" && !isOpening;

  return (
    <div className="relative flex flex-1 flex-col items-center justify-center overflow-hidden px-5 pt-[max(1.5rem,env(safe-area-inset-top))] pb-5">
      <div aria-hidden="true" className="share-dot-matrix pointer-events-none absolute inset-0" />

      <div className="relative flex items-center justify-center">
        <span
          aria-hidden="true"
          className={cn(
            "share-sonar-1 pointer-events-none absolute size-24 rounded-full",
            !isLoading && "share-wave-muted"
          )}
        />
        <span
          aria-hidden="true"
          className={cn(
            "share-sonar-2 pointer-events-none absolute size-24 rounded-full",
            !isLoading && "share-wave-muted"
          )}
        />
        {isSuccess && (
          <span
            aria-hidden="true"
            className="share-confirm-ring pointer-events-none absolute size-24 rounded-full"
          />
        )}

        <div
          aria-hidden="true"
          className={cn(
            "share-medallion relative flex size-24 items-center justify-center rounded-full border border-border",
            isSuccess && "share-medallion-success border-[var(--status-known-border)]",
            isError && "share-medallion-error border-destructive/40"
          )}
        >
          <span
            className={cn(
              "share-orbit-beam pointer-events-none absolute -inset-1 rounded-full",
              !isLoading && "share-wave-muted"
            )}
          />
          <ShareBrandMark visible={isLoading} />
          <Check
            className={cn(
              "share-medallion-layer share-check-pop absolute size-10 text-[var(--status-known)]",
              isSuccess ? "scale-100 opacity-100" : "pointer-events-none scale-90 opacity-0"
            )}
            strokeWidth={2.75}
          />
          <AlertCircle
            className={cn(
              "share-medallion-layer absolute size-10 text-destructive",
              isError ? "scale-100 opacity-100" : "pointer-events-none scale-90 opacity-0"
            )}
          />
        </div>
      </div>

      <div aria-live="polite" className="relative mt-6 max-w-xs text-center">
        <p
          className={cn(
            "text-xs font-semibold uppercase text-[var(--editorial-accent)]",
            isError && "text-destructive"
          )}
        >
          {contextLabel}
        </p>
        <h1 className="mt-1.5 font-news-brand text-2xl font-semibold italic leading-tight text-balance text-foreground">
          {heading}
        </h1>
        <p className="mt-1.5 text-sm text-pretty text-muted-foreground">{detail}</p>
      </div>
    </div>
  );
}

function ShareQuickNoteComposer({
  itemId,
  initialTags,
}: {
  itemId: string;
  initialTags: string[];
}) {
  const [note, setNote] = useState("");
  const [selectedTags, setSelectedTags] = useState<string[]>(() =>
    normalizeTagList(initialTags, MAX_SHARE_TAGS)
  );
  const [customTag, setCustomTag] = useState("");
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const toggleTag = (tag: string) => {
    setSaveStatus("idle");
    setSelectedTags((prev) =>
      prev.includes(tag)
        ? prev.filter((t) => t !== tag)
        : normalizeTagList([...prev, tag], MAX_SHARE_TAGS)
    );
  };

  const commitCustomTag = () => {
    const cleaned = customTag.replace(/^#+/, "").trim().toLowerCase();
    if (!cleaned) return;
    setSelectedTags((prev) => normalizeTagList([...prev, cleaned], MAX_SHARE_TAGS));
    setCustomTag("");
    setSaveStatus("idle");
  };

  const handleSave = async () => {
    const cleanCustom = customTag.replace(/^#+/, "").trim().toLowerCase();
    const finalTags = cleanCustom
      ? normalizeTagList([...selectedTags, cleanCustom], MAX_SHARE_TAGS)
      : selectedTags;
    if (cleanCustom) {
      setSelectedTags(finalTags);
      setCustomTag("");
    }
    setSaveStatus("saving");
    setErrorMsg(null);
    try {
      await updateNewsItem(itemId, {
        personalNote: note.trim() || null,
        ...(finalTags.length > 0 ? { tags: finalTags } : {}),
      });
      setSaveStatus("saved");
    } catch (err: unknown) {
      setSaveStatus("error");
      setErrorMsg(err instanceof Error ? err.message : "Không lưu được ghi chú.");
    }
  };

  return (
    <div className="mt-3 space-y-2.5 rounded-2xl border border-border bg-secondary/60 p-3 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-1 duration-200">
      <input
        type="text"
        autoFocus
        value={note}
        maxLength={500}
        onChange={(e) => {
          setNote(e.target.value);
          if (saveStatus === "saved") setSaveStatus("idle");
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void handleSave();
          }
        }}
        aria-label="Ghi chú nhanh"
        placeholder="Ghi chú nhanh (VD: xem benchmark 04:20)…"
        className="h-9 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
      />

      <div className="flex flex-wrap items-center gap-1.5">
        {NEWS_CONTENT_TYPE_TAGS.map((ct) => {
          const active = selectedTags.includes(ct.tag);
          return (
            <Button
              key={ct.tag}
              type="button"
              size="xs"
              variant={active ? "default" : "outline"}
              aria-pressed={active}
              onClick={() => toggleTag(ct.tag)}
              className="h-6 rounded-full px-2 text-xs cursor-pointer"
            >
              {ct.label}
            </Button>
          );
        })}
        {selectedTags
          .filter((tag) => !NEWS_CONTENT_TYPE_TAGS.some((ct) => ct.tag === tag))
          .map((tag) => (
            <Button
              key={tag}
              type="button"
              size="xs"
              variant="secondary"
              onClick={() => toggleTag(tag)}
              aria-label={`Bỏ tag ${tag}`}
              className="h-6 gap-1 rounded-full px-2 text-xs cursor-pointer"
            >
              <span>#{tag}</span>
              <X className="size-3" aria-hidden="true" />
            </Button>
          ))}
        {selectedTags.length < MAX_SHARE_TAGS && (
          <input
            type="text"
            value={customTag}
            maxLength={32}
            onChange={(e) => setCustomTag(e.target.value)}
            onBlur={commitCustomTag}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === ",") {
                e.preventDefault();
                commitCustomTag();
              }
            }}
            aria-label="Thêm tag"
            placeholder="+ #tag"
            className="h-6 w-20 rounded-full border border-input bg-background px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
          />
        )}
      </div>

      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          {saveStatus === "saved" && "Đã đính kèm vào bài tin"}
          {saveStatus === "error" && (errorMsg ?? "Không lưu được ghi chú.")}
        </span>
        <Button
          type="button"
          size="xs"
          disabled={saveStatus === "saving"}
          onClick={() => void handleSave()}
          className="h-7 gap-1 rounded-full px-3 text-xs font-semibold cursor-pointer"
        >
          {saveStatus === "saving" && <Loader2 className="size-3 animate-spin" aria-hidden="true" />}
          <span>{saveStatus === "saved" ? "Đã lưu ghi chú" : "Lưu ghi chú"}</span>
        </Button>
      </div>
    </div>
  );
}

function ShareSourceChoicePanel({
  profile,
  followStatus,
  errorMessage,
  onKeepVideoOnly,
  onFollowSource,
}: {
  profile: ShareTikTokProfileDto;
  followStatus: SourceFollowStatus;
  errorMessage: string | null;
  onKeepVideoOnly: () => void;
  onFollowSource: () => void;
}) {
  const alreadyFollowed = isActivelyFollowed(profile) || followStatus === "followed";

  if (alreadyFollowed) {
    return (
      <div className="mt-3 flex items-center gap-2 rounded-2xl border border-[var(--status-known-border)] bg-[var(--status-known-bg)] px-3 py-2 text-xs font-medium text-[var(--status-known)]">
        <Check className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 truncate">
          {followStatus === "followed"
            ? `Đã lưu & tự động theo dõi ${profile.handle}`
            : `Đang tự động theo dõi ${profile.handle}`}
        </span>
      </div>
    );
  }

  const isExistingNeedsEnable = Boolean(profile.existingSourceId);
  const isSaving = followStatus === "saving";

  return (
    <div className="mt-3 space-y-2.5 rounded-2xl border border-border bg-secondary/60 p-3">
      <div className="flex items-start gap-2">
        <Rss
          className="mt-0.5 size-4 shrink-0 text-[var(--editorial-accent)]"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold text-foreground">
            {isExistingNeedsEnable
              ? `Bật tự tóm tắt cho ${profile.handle}?`
              : `Lưu thêm nguồn ${profile.handle}?`}
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Video mới đăng từ lúc lưu sẽ tự crawl theo lịch và tóm tắt về News.
          </p>
        </div>
      </div>

      {followStatus === "error" && errorMessage && (
        <p className="text-xs text-destructive">{errorMessage}</p>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={isSaving}
          onClick={onKeepVideoOnly}
          className="h-10 rounded-xl text-xs font-medium cursor-pointer"
        >
          Chỉ video này
        </Button>
        <Button
          type="button"
          variant="default"
          disabled={isSaving}
          onClick={onFollowSource}
          className="h-10 gap-1.5 rounded-xl text-xs font-semibold cursor-pointer"
        >
          {isSaving && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
          <span className="truncate">
            {isExistingNeedsEnable ? "Bật tự tóm tắt" : `+ Cả kênh ${profile.handle}`}
          </span>
        </Button>
      </div>
    </div>
  );
}

export function ShareTargetClient({ url, title, text }: ShareTargetClientProps) {
  const [state, setState] = useState<ShareState>({ status: "loading" });
  const [isCloseBlocked, setIsCloseBlocked] = useState(false);
  const [isCloseCancelled, setIsCloseCancelled] = useState(false);
  const [isOpening, setIsOpening] = useState(false);
  const [isNoteOpen, setIsNoteOpen] = useState(false);
  const [followStatus, setFollowStatus] = useState<SourceFollowStatus>("idle");
  const [followError, setFollowError] = useState<string | null>(null);
  const hasFired = useRef(false);
  const autoCloseCancelledRef = useRef(false);
  const closeTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const preview = buildSharePreview(url, title, text);

  const cancelAutoClose = useCallback(() => {
    autoCloseCancelledRef.current = true;
    setIsCloseCancelled(true);
    closeTimers.current.forEach(clearTimeout);
    closeTimers.current = [];
  }, []);

  const attemptWindowCloseNow = useCallback(() => {
    closeTimers.current.forEach(clearTimeout);
    closeTimers.current = [];
    window.close();
    closeTimers.current.push(
      setTimeout(() => {
        setIsCloseBlocked(true);
      }, CLOSE_FALLBACK_MS)
    );
  }, []);

  const closeWindowSoon = useCallback((delayMs = CLOSE_DELAY_MS) => {
    if (autoCloseCancelledRef.current) return;
    closeTimers.current.push(
      setTimeout(() => {
        if (autoCloseCancelledRef.current) return;
        window.close();
        closeTimers.current.push(
          setTimeout(() => {
            if (!autoCloseCancelledRef.current) {
              setIsCloseBlocked(true);
            }
          }, CLOSE_FALLBACK_MS)
        );
      }, delayMs)
    );
  }, []);

  const submit = useCallback(() => {
    autoCloseCancelledRef.current = false;
    setIsCloseCancelled(false);
    setFollowStatus("idle");
    setFollowError(null);
    setState({ status: "loading" });
    ingestNewsUrl({ url, origin: "share" })
      .then((result) => {
        const savedItem = "item" in result ? result.item : null;
        const tiktokProfile = "tiktokProfile" in result ? (result.tiktokProfile ?? null) : null;
        setState({
          status: "success",
          isDuplicate: result.status === "duplicate",
          itemId: savedItem?.id ?? null,
          initialTags: savedItem?.tags ?? [],
          tiktokProfile,
        });
        triggerShareHaptic(14);
        if (tiktokProfile && !isActivelyFollowed(tiktokProfile)) {
          cancelAutoClose();
        } else {
          closeWindowSoon();
        }
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : "Không thêm được vào hàng đợi.";
        setState({ status: "error", message });
        triggerShareHaptic([12, 45, 12]);
      });
  }, [url, cancelAutoClose, closeWindowSoon]);

  const handleFollowSource = useCallback(async () => {
    if (state.status !== "success" || !state.tiktokProfile) return;
    cancelAutoClose();
    setFollowStatus("saving");
    setFollowError(null);
    try {
      await followTikTokNewsSource(state.tiktokProfile);
      setFollowStatus("followed");
      triggerShareHaptic(14);
      autoCloseCancelledRef.current = false;
      setIsCloseCancelled(false);
      closeWindowSoon(FOLLOW_CLOSE_DELAY_MS);
    } catch (err: unknown) {
      setFollowStatus("error");
      setFollowError(err instanceof Error ? err.message : "Không thể lưu nguồn TikTok.");
      triggerShareHaptic([12, 45, 12]);
    }
  }, [state, cancelAutoClose, closeWindowSoon]);

  useEffect(() => {
    if (hasFired.current) return;
    hasFired.current = true;
    submit();
  }, [submit]);

  useEffect(
    () => () => {
      closeTimers.current.forEach(clearTimeout);
    },
    []
  );

  const resolvedHandle =
    (state.status === "success" ? state.tiktokProfile?.handle : null) ?? preview.handle;
  const contextLabel =
    resolvedHandle && preview.platform === "tiktok"
      ? `${preview.platformName} · ${resolvedHandle}`
      : preview.contextLabel;
  const copy = resolveStatusCopy(state, preview, isOpening, followStatus);
  const labelWithHandle = resolvedHandle ? `${preview.label} · ${resolvedHandle}` : preview.label;
  const primaryTitle = preview.caption ?? labelWithHandle;

  return (
    <div
      data-opening={isOpening ? "true" : undefined}
      className="share-brand-surface flex min-h-dvh flex-col justify-between bg-background text-foreground"
    >
      <ShareOrbitStage
        status={state.status}
        isOpening={isOpening}
        contextLabel={contextLabel}
        heading={copy.heading}
        detail={copy.detail}
      />

      <div className="mx-auto w-full max-w-md px-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-8">
        <section
          onPointerDown={cancelAutoClose}
          onKeyDown={cancelAutoClose}
          onFocus={cancelAutoClose}
          className="share-glass-dock relative overflow-hidden rounded-3xl border border-border p-4 backdrop-blur-md motion-safe:animate-in motion-safe:slide-in-from-bottom-4 motion-safe:fade-in duration-300"
        >
          <div
            aria-hidden="true"
            className={cn(
              "share-dock-hairline",
              (state.status === "loading" || isOpening) && "share-dock-hairline-active",
              state.status === "success" &&
                !isOpening &&
                (isCloseCancelled ? "share-dock-hairline-done" : "share-dock-hairline-drain"),
              state.status === "error" && !isOpening && "share-dock-hairline-error"
            )}
          />

          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className={cn(
                "flex size-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--editorial-accent-soft)] text-[var(--editorial-accent)] transition-colors duration-200",
                state.status === "success" && !isOpening && "bg-[var(--status-known-bg)] text-[var(--status-known)]",
                state.status === "error" && !isOpening && "bg-destructive/15 text-destructive"
              )}
            >
              {(state.status === "loading" || isOpening) && <ShareCaptureEqualizer />}
              {state.status === "success" && !isOpening && <Check className="size-4" strokeWidth={2.5} />}
              {state.status === "error" && !isOpening && <AlertCircle className="size-4" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-foreground">{primaryTitle}</p>
              <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                {preview.displayUrl}
              </p>
            </div>
          </div>

          {state.status === "success" && state.tiktokProfile && (
            <ShareSourceChoicePanel
              profile={state.tiktokProfile}
              followStatus={followStatus}
              errorMessage={followError}
              onKeepVideoOnly={attemptWindowCloseNow}
              onFollowSource={() => void handleFollowSource()}
            />
          )}

          {state.status === "success" && state.itemId && isNoteOpen && (
            <ShareQuickNoteComposer
              itemId={state.itemId}
              initialTags={state.initialTags}
            />
          )}

          <div className="mt-3.5 flex gap-2">
            {state.status === "error" && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  cancelAutoClose();
                  submit();
                }}
                className="h-11 flex-1 rounded-2xl text-sm font-medium cursor-pointer"
              >
                Thử lại
              </Button>
            )}
            {state.status === "success" && state.itemId && (
              <Button
                type="button"
                variant="outline"
                aria-expanded={isNoteOpen}
                onClick={() => {
                  cancelAutoClose();
                  setIsNoteOpen((prev) => !prev);
                }}
                className="h-11 gap-1.5 rounded-2xl px-3.5 text-sm font-medium cursor-pointer"
              >
                <StickyNote className="size-4" aria-hidden="true" />
                <span>{isNoteOpen ? "Ẩn ghi chú" : "+ Ghi chú / Tag"}</span>
              </Button>
            )}
            <Link
              href={NEWS_PATH}
              prefetch={true}
              aria-disabled={state.status === "loading"}
              onClick={() => {
                cancelAutoClose();
                setIsOpening(true);
              }}
              className={cn(
                buttonVariants({ variant: "default" }),
                "h-11 flex-1 rounded-2xl text-sm font-semibold active:scale-[0.98] aria-disabled:pointer-events-none aria-disabled:opacity-45"
              )}
            >
              {resolveOpenActionLabel(state, isOpening)}
            </Link>
          </div>

          <div className="mt-2.5 flex min-h-5 items-center justify-center">
            {isCloseBlocked && (
              <p className="text-center text-xs text-pretty text-muted-foreground motion-safe:animate-in motion-safe:fade-in duration-200">
                Đã xong · vuốt Back để quay lại
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
