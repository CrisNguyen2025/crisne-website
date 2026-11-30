"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { AlertCircle, Check } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { NEWS_PATH } from "@/lib/news/paths";
import { buildSharePreview, type SharePreviewMeta } from "@/lib/news/share-preview";
import { cn } from "@/lib/utils";
import { ingestNewsUrl } from "@/logic/news/newsService";

/** Show "Đã lưu" briefly, then hand control back to the app the Owner shared from. */
const CLOSE_DELAY_MS = 700;
/** window.close() is ignored when the window has history; after this the Back hint appears. */
const CLOSE_FALLBACK_MS = 300;

type ShareState =
  | { status: "loading" }
  | { status: "success"; isDuplicate: boolean }
  | { status: "error"; message: string };

interface ShareTargetClientProps {
  url: string;
  title?: string;
  text?: string;
}

function ShareCatEarMark() {
  const gradientId = useId();
  return (
    <svg aria-hidden="true" viewBox="0 0 36 30" fill="none" className="size-9">
      <defs>
        <linearGradient
          id={gradientId}
          gradientUnits="userSpaceOnUse"
          x1="3"
          y1="4"
          x2="32"
          y2="26"
        >
          <stop offset="0" stopColor="#059669" />
          <stop offset="0.55" stopColor="#10b981" />
          <stop offset="1" stopColor="#84cc16" />
        </linearGradient>
      </defs>
      <path
        d="M3.5 11.2L8.2 4.2L13.2 8.8C16 8.2 19.5 8.2 22.3 8.8L27.3 4.2L32 11.2"
        stroke={`url(#${gradientId})`}
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M3.5 18H21.5"
        stroke={`url(#${gradientId})`}
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="M3.5 25.4H13"
        stroke={`url(#${gradientId})`}
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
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

function resolveStatusCopy(
  state: ShareState,
  preview: SharePreviewMeta
): { heading: string; detail: string } {
  if (state.status === "loading") {
    return { heading: "Đang lưu…", detail: "Đang thêm vào hàng đợi…" };
  }
  if (state.status === "success") {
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
  contextLabel,
  heading,
  detail,
}: {
  status: ShareState["status"];
  contextLabel: string;
  heading: string;
  detail: string;
}) {
  const isLoading = status === "loading";
  const isSuccess = status === "success";
  const isError = status === "error";

  return (
    <div className="relative flex flex-1 flex-col items-center justify-center overflow-hidden px-5 pt-[max(1.5rem,env(safe-area-inset-top))] pb-5">
      <div aria-hidden="true" className="share-dot-matrix pointer-events-none absolute inset-0" />

      <div className="relative flex items-center justify-center">
        {isLoading && (
          <>
            <span aria-hidden="true" className="share-sonar-1 pointer-events-none absolute size-24 rounded-full" />
            <span aria-hidden="true" className="share-sonar-2 pointer-events-none absolute size-24 rounded-full" />
          </>
        )}

        <div
          aria-hidden="true"
          className={cn(
            "share-medallion relative flex size-24 items-center justify-center rounded-full border border-border",
            isSuccess && "border-[var(--status-known-border)]",
            isError && "share-medallion-error border-destructive/40"
          )}
        >
          {isLoading && (
            <>
              <span className="share-orbit-beam pointer-events-none absolute -inset-1 rounded-full" />
              <ShareCatEarMark />
            </>
          )}
          {isSuccess && (
            <Check
              className="size-10 text-[var(--status-known)] motion-safe:animate-in motion-safe:zoom-in-50 duration-300"
              strokeWidth={2.75}
            />
          )}
          {isError && <AlertCircle className="size-10 text-destructive" />}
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

export function ShareTargetClient({ url, title, text }: ShareTargetClientProps) {
  const [state, setState] = useState<ShareState>({ status: "loading" });
  const [isCloseBlocked, setIsCloseBlocked] = useState(false);
  const hasFired = useRef(false);
  const closeTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const preview = buildSharePreview(url, title, text);

  const closeWindowSoon = useCallback(() => {
    closeTimers.current.push(
      setTimeout(() => {
        window.close();
        closeTimers.current.push(setTimeout(() => setIsCloseBlocked(true), CLOSE_FALLBACK_MS));
      }, CLOSE_DELAY_MS)
    );
  }, []);

  const submit = useCallback(() => {
    setState({ status: "loading" });
    ingestNewsUrl({ url, origin: "share" })
      .then((result) => {
        setState({ status: "success", isDuplicate: result.status === "duplicate" });
        closeWindowSoon();
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : "Không thêm được vào hàng đợi.";
        setState({ status: "error", message });
      });
  }, [url, closeWindowSoon]);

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

  const copy = resolveStatusCopy(state, preview);
  const labelWithHandle = preview.handle ? `${preview.label} · ${preview.handle}` : preview.label;
  const primaryTitle = preview.caption ?? labelWithHandle;

  return (
    <div className="share-dark-surface flex min-h-dvh flex-col justify-between bg-background text-foreground">
      <ShareOrbitStage
        status={state.status}
        contextLabel={preview.contextLabel}
        heading={copy.heading}
        detail={copy.detail}
      />

      <div className="mx-auto w-full max-w-md px-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-8">
        <section className="share-glass-dock relative overflow-hidden rounded-3xl border border-border p-4 backdrop-blur-md motion-safe:animate-in motion-safe:slide-in-from-bottom-6 motion-safe:fade-in duration-300">
          <div
            aria-hidden="true"
            className={cn(
              "share-dock-hairline",
              state.status === "loading" && "share-dock-hairline-active",
              state.status === "success" && "share-dock-hairline-done",
              state.status === "error" && "share-dock-hairline-error"
            )}
          />

          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className={cn(
                "flex size-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--status-known-bg)] text-[var(--status-known)]",
                state.status === "error" && "bg-destructive/15 text-destructive"
              )}
            >
              {state.status === "loading" && <ShareCaptureEqualizer />}
              {state.status === "success" && <Check className="size-4" strokeWidth={2.5} />}
              {state.status === "error" && <AlertCircle className="size-4" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-foreground">{primaryTitle}</p>
              <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">{url}</p>
            </div>
          </div>

          <div className="mt-3.5 flex gap-2">
            {state.status === "error" && (
              <Button
                type="button"
                variant="outline"
                onClick={submit}
                className="h-11 flex-1 rounded-2xl text-sm font-medium cursor-pointer"
              >
                Thử lại
              </Button>
            )}
            <Link
              href={NEWS_PATH}
              aria-disabled={state.status === "loading"}
              className="flex h-11 flex-1 items-center justify-center rounded-2xl bg-primary text-sm font-semibold text-primary-foreground transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-[0.98] aria-disabled:pointer-events-none aria-disabled:opacity-45"
            >
              {state.status === "success" ? "Mở ngay" : "Về News"}
            </Link>
          </div>

          {isCloseBlocked && (
            <p className="mt-2.5 text-center text-xs text-pretty text-muted-foreground">
              Đã xong · vuốt Back để quay lại
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
