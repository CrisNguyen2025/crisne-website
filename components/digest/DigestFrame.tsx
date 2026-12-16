"use client";

import { type ReactNode, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  DIGEST_TONE_CLASS,
  DigestStairs,
  type DigestStairTile,
} from "./DigestStairs";

export interface DigestRow extends DigestStairTile {
  title: string;
  detail: string;
  when: string;
  isCurrent: boolean;
}

export const DIGEST_MAIN_BUTTON =
  "h-14 w-full shrink-0 rounded-full text-base font-semibold cursor-pointer";
export const DIGEST_TEXT_BUTTON =
  "h-11 rounded-xl px-1 text-base font-normal cursor-pointer";

/** Khung chung: điện thoại một cột, từ `lg` là cầu thang bên trái, việc đang làm bên phải. */
export function DigestFrame({
  label,
  actions,
  headline,
  otherCounts,
  rows,
  isSession = false,
  notice,
  onDismissNotice,
  children,
}: {
  label: string;
  actions?: ReactNode;
  headline?: string;
  otherCounts: number[] | null;
  rows: DigestRow[];
  isSession?: boolean;
  notice?: string | null;
  onDismissNotice?: () => void;
  children: ReactNode;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!isSession) headingRef.current?.focus({ preventScroll: true });
  }, [headline, isSession]);

  return (
    <div
      className={cn(
        "flex w-full flex-col bg-background text-foreground lg:h-dvh lg:flex-row lg:overflow-hidden",
        isSession ? "h-dvh overflow-hidden" : "min-h-dvh"
      )}
    >
      <aside className="flex shrink-0 flex-col px-5 pt-[env(safe-area-inset-top)] lg:w-md lg:overflow-y-auto lg:bg-muted/50 lg:px-9 lg:py-6">
        <header className="flex h-14 shrink-0 items-center justify-between gap-3">
          <span className="text-base font-semibold">{label}</span>
          <div className="flex min-w-0 items-center gap-1">{actions}</div>
        </header>
        {headline && (
          <h1
            ref={headingRef}
            tabIndex={-1}
            className={cn(
              "mt-3 text-3xl font-semibold tracking-tight whitespace-pre-line outline-none",
              isSession && "hidden lg:block"
            )}
          >
            {headline}
          </h1>
        )}
        {otherCounts && (
          <div
            className={cn(
              "mx-auto flex w-full justify-center lg:mt-5 lg:block",
              isSession
                ? "mt-1 max-lg:[@media(max-height:500px)]:hidden"
                : "mt-5"
            )}
          >
            <DigestStairs
              otherCounts={otherCounts}
              tiles={rows}
              isCompact={isSession}
            />
          </div>
        )}
        {rows.length > 0 && (
          <ul
            aria-label="Các bài trong lượt"
            className={cn(
              "mt-5 divide-y divide-border border-t border-border",
              isSession && "hidden lg:block"
            )}
          >
            {rows.map((row) => (
              <li
                key={row.id}
                aria-current={row.isCurrent ? "true" : undefined}
                className="flex min-h-15 items-center gap-3 py-2"
              >
                <span
                  className={cn(
                    "flex size-6 shrink-0 items-center justify-center rounded-md text-xs font-semibold",
                    DIGEST_TONE_CLASS[row.tone]
                  )}
                >
                  {row.number}
                </span>
                <span className="min-w-0 flex-1">
                  <span
                    className={cn(
                      "block truncate text-base",
                      row.isCurrent && "font-semibold"
                    )}
                  >
                    {row.title}
                  </span>
                  <span
                    className={cn(
                      "block text-sm",
                      row.tone === "lapsed"
                        ? "text-review-lapse"
                        : "text-muted-foreground"
                    )}
                  >
                    {row.detail}
                  </span>
                </span>
                <span
                  suppressHydrationWarning
                  className="shrink-0 text-sm tabular-nums text-muted-foreground"
                >
                  {row.when}
                </span>
              </li>
            ))}
          </ul>
        )}
      </aside>

      <main
        id="main-content"
        className={cn(
          "flex min-h-0 min-w-0 flex-1 justify-center px-5 pb-[max(1.75rem,env(safe-area-inset-bottom))] lg:overflow-y-auto lg:px-14 lg:pt-6 lg:pb-12",
          // Có danh sách bài thì cột này chỉ còn nút: giữ nút trong tầm mắt trên máy thấp
          !isSession &&
            rows.length > 0 &&
            "max-lg:sticky max-lg:bottom-0 bg-background"
        )}
      >
        <div className="flex min-h-0 w-full max-w-xl flex-col">
          {notice && (
            <div
              role="status"
              className="mt-3 flex shrink-0 items-center justify-between gap-3 rounded-xl bg-muted px-4 text-sm"
            >
              <span className="py-2">{notice}</span>
              <Button
                type="button"
                variant="ghost"
                onClick={onDismissNotice}
                className="h-11 shrink-0 cursor-pointer"
              >
                Đóng
              </Button>
            </div>
          )}
          {children}
        </div>
      </main>
    </div>
  );
}
