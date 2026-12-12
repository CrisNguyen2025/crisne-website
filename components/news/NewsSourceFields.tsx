"use client";

import React, { useId, useState } from "react";
import dayjs from "dayjs";
import { AlertTriangle, ChevronDown, Loader2, Search, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ROADMAP_INPUT_CLASS,
  RoadmapFieldLabel,
  RoadmapFormError,
} from "@/components/roadmap/RoadmapFormPrimitives";
import {
  FetchIntervalDaysSchema,
  NEWS_SOURCE_FETCH_INTERVAL_DAYS,
} from "@/lib/news/schemas";
import type {
  NewsSourcePreviewCandidateDto,
  NewsSourcePreviewDto,
  NewsSourceTopicSuggestionDto,
  NewsTopicOptionDto,
} from "@/lib/news/schemas";
import { cn } from "@/lib/utils";
import * as newsService from "@/logic/news/newsService";

function isPastedLink(value: string): boolean {
  if (!value || /\s/.test(value)) return false;
  const lower = value.toLowerCase();
  let rest = value;
  if (lower.startsWith("https://")) {
    rest = value.slice("https://".length);
  } else if (lower.startsWith("http://")) {
    rest = value.slice("http://".length);
  }
  const dotIndex = rest.indexOf(".");
  if (dotIndex <= 0 || dotIndex >= rest.length - 1) return false;
  return !rest.slice(0, dotIndex).includes("/");
}

export function formatFeedUrl(feedUrl: string): string {
  return feedUrl.replace(/^https?:\/\/(www\.)?/, "");
}

export function formatFetchInterval(days: number): string {
  if (days === 1) return "Mỗi ngày";
  if (days === 7) return "Mỗi tuần";
  return `Mỗi ${days} ngày`;
}

/** State of one "link → detected feed" field, shared by the add and edit forms. */
export function useFeedLink(
  initialValue = "",
  options: { onDetected?: (preview: NewsSourcePreviewDto) => void } = {}
) {
  const [value, setValue] = useState(initialValue);
  const [preview, setPreview] = useState<NewsSourcePreviewDto | null>(null);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Feeds found on pages the checked page links to, when the page itself has none
  const [suggestions, setSuggestions] = useState<NewsSourcePreviewCandidateDto[]>([]);

  const change = (next: string) => {
    setValue(next);
    setPreview(null);
    setError(null);
    setSuggestions([]);
  };

  /** Detects the feed behind `targetUrl` and swaps the field to the feed URL it found. */
  const detect = async (
    targetUrl: string = value
  ): Promise<NewsSourcePreviewDto | null> => {
    const trimmed = targetUrl.trim();
    if (!trimmed) {
      setError("Vui lòng dán link trang hoặc feed.");
      return null;
    }
    setIsPreviewing(true);
    setError(null);
    setSuggestions([]);
    try {
      const result = await newsService.previewNewsSource(trimmed);
      setPreview(result);
      setValue(result.resolvedFeedUrl);
      options.onDetected?.(result);
      return result;
    } catch (err) {
      setPreview(null);
      setError(
        err instanceof Error ? err.message : "Không thể kiểm tra nguồn RSS."
      );
      if (err instanceof newsService.NewsSourcePreviewError) setSuggestions(err.suggestions);
      return null;
    } finally {
      setIsPreviewing(false);
    }
  };

  const reset = () => {
    setValue("");
    setPreview(null);
    setError(null);
    setSuggestions([]);
  };

  return { value, preview, isPreviewing, error, suggestions, change, detect, reset };
}

export type FeedLink = ReturnType<typeof useFeedLink>;

interface FeedLinkFieldProps {
  link: FeedLink;
  disabled?: boolean;
}

/** Link input that detects the RSS / Atom feed on paste or on "Kiểm tra feed", with a preview card. */
export function FeedLinkField({ link, disabled = false }: FeedLinkFieldProps) {
  const inputId = useId();
  const errorId = useId();
  const { preview } = link;

  return (
    <div className="space-y-1.5">
      <RoadmapFieldLabel htmlFor={inputId} required>
        Link trang hoặc feed
      </RoadmapFieldLabel>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          id={inputId}
          type="url"
          required
          disabled={disabled || link.isPreviewing}
          aria-invalid={Boolean(link.error) || undefined}
          aria-describedby={link.error ? errorId : undefined}
          value={link.value}
          onChange={(e) => link.change(e.target.value)}
          onPaste={(e) => {
            const pasted = e.clipboardData.getData("text").trim();
            if (!isPastedLink(pasted)) return;
            // A pasted link replaces the field and is detected right away
            e.preventDefault();
            link.change(pasted);
            void link.detect(pasted);
          }}
          placeholder="https://nextjs.org/docs"
          className={cn(
            ROADMAP_INPUT_CLASS,
            // flex-1 only in the row layout: in the mobile column it would shrink the input below h-9
            "min-w-0 shrink-0 font-mono text-base sm:flex-1 sm:shrink sm:text-sm"
          )}
        />
        <Button
          type="button"
          variant="outline"
          disabled={disabled || link.isPreviewing || !link.value.trim()}
          onClick={() => void link.detect()}
          className="h-9 shrink-0 gap-1.5 bg-card px-3 text-sm font-medium text-foreground cursor-pointer"
        >
          {link.isPreviewing ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Search className="size-3.5" aria-hidden="true" />
          )}
          <span>Kiểm tra feed</span>
        </Button>
      </div>

      <RoadmapFormError
        id={errorId}
        message={link.error ?? ""}
        className="[overflow-wrap:anywhere]"
      />

      {link.suggestions.length > 0 && (
        <div className="space-y-1.5" role="group" aria-label="Feed gợi ý">
          <p className="text-xs font-medium text-muted-foreground">
            Feed tìm thấy trên các trang liên quan:
          </p>
          <div className="flex flex-col gap-1.5">
            {link.suggestions.map((suggestion) => (
              <Button
                key={suggestion.url}
                type="button"
                variant="outline"
                disabled={disabled || link.isPreviewing}
                onClick={() => {
                  link.change(suggestion.url);
                  void link.detect(suggestion.url);
                }}
                className="h-auto min-w-0 justify-start gap-2 bg-muted/40 px-2.5 py-1.5 text-left text-xs font-normal hover:bg-muted cursor-pointer"
              >
                <span className="shrink-0 font-medium text-foreground">
                  {suggestion.title || formatFeedUrl(suggestion.url)}
                </span>
                <span className="min-w-0 truncate font-mono text-xs text-muted-foreground">
                  {formatFeedUrl(suggestion.url)}
                </span>
              </Button>
            ))}
          </div>
        </div>
      )}

      {preview && (
        <div className="space-y-2.5 rounded-xl border border-[var(--editorial-accent)]/35 bg-[var(--editorial-accent-soft)]/30 p-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2 font-medium text-foreground">
              <span className="rounded-md bg-card px-1.5 py-0.5 font-mono text-xs uppercase text-foreground/80 shadow-2xs">
                {preview.format}
              </span>
              <span className="truncate">
                {preview.feedTitle || preview.siteHost}
              </span>
            </div>
            <span className="rounded-full bg-card px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground shadow-2xs">
              {preview.itemCount}
            </span>
          </div>

          {preview.candidates.length > 1 && (
            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground">
                Chọn một trong {preview.candidates.length} feed tìm thấy:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {preview.candidates.map((cand) => {
                  const isSelected = cand.url === preview.resolvedFeedUrl;
                  return (
                    <Button
                      key={cand.url}
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => void link.detect(cand.url)}
                      className={cn(
                        "h-auto max-w-full truncate px-2 py-1 text-xs font-normal cursor-pointer",
                        isSelected
                          ? "border-[var(--editorial-accent)] bg-[var(--editorial-accent)]/10 font-medium text-foreground"
                          : "bg-muted/40 text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {cand.title || formatFeedUrl(cand.url)}
                    </Button>
                  );
                })}
              </div>
            </div>
          )}

          {preview.sampleItems.length > 0 && (
            <ul className="space-y-1 border-t border-border/60 pt-2 text-muted-foreground">
              {preview.sampleItems.slice(0, 3).map((item) => (
                <li key={item.url} className="truncate">
                  • {item.title || item.url}
                </li>
              ))}
            </ul>
          )}

          {preview.warnings.map((warning) => (
            <p
              key={warning}
              className="flex items-start gap-1.5 rounded-md border border-[var(--status-learning-border)] bg-[var(--status-learning-bg)] px-2.5 py-1.5 text-xs leading-relaxed text-[var(--status-learning)]"
            >
              <AlertTriangle
                className="mt-0.5 size-3.5 shrink-0"
                aria-hidden="true"
              />
              <span>{warning}</span>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

export interface FetchSchedule {
  fetchIntervalDays: 1 | 3 | 7;
}

interface FetchScheduleFieldsProps {
  value: FetchSchedule;
  onChange: (next: FetchSchedule) => void;
  disabled?: boolean;
}

/** Interval of the automatic cron pull; the daily cron itself sets the hour (see `NEWS_CRON_SCHEDULE`). */
export function FetchScheduleFields({
  value,
  onChange,
  disabled = false,
}: FetchScheduleFieldsProps) {
  return (
    <div className="space-y-1.5">
      <RoadmapFieldLabel>Tần suất quét tự động</RoadmapFieldLabel>
      <div
        role="radiogroup"
        aria-label="Tần suất quét tự động"
        className="grid grid-cols-3 gap-1 rounded-xl border border-input bg-muted/60 p-1"
      >
        {NEWS_SOURCE_FETCH_INTERVAL_DAYS.map((days) => {
          const parsed = FetchIntervalDaysSchema.safeParse(days);
          if (!parsed.success) return null;
          const isSelected = value.fetchIntervalDays === parsed.data;
          return (
            <Button
              key={days}
              type="button"
              variant="ghost"
              size="sm"
              role="radio"
              aria-checked={isSelected}
              disabled={disabled}
              onClick={() => onChange({ ...value, fetchIntervalDays: parsed.data })}
              className={cn(
                "h-8 w-full justify-center whitespace-nowrap rounded-lg px-2 text-xs transition-[background-color,color,box-shadow] duration-150 cursor-pointer",
                isSelected
                  ? "bg-card font-medium text-foreground shadow-xs hover:bg-card hover:text-foreground"
                  : "font-normal text-muted-foreground hover:text-foreground"
              )}
            >
              {formatFetchInterval(days)}
            </Button>
          );
        })}
      </div>
    </div>
  );
}

export interface SourceTier2Options {
  allowExternalLinks: boolean;
  defaultTopicSlug: string;
  lazySummarize?: boolean;
  autoDeepSummarize?: boolean;
  crawlSince?: string | null;
  maxItemsPerScan?: number;
}

const DISCOVERY_SCAN_CAPS = [3, 5, 10] as const;

export function SourceTopicSelectField({
  value,
  topics = [],
  suggestedTopics = [],
  onChange,
  disabled = false,
}: {
  value: string;
  topics?: NewsTopicOptionDto[];
  suggestedTopics?: NewsSourceTopicSuggestionDto[];
  onChange: (next: string) => void;
  disabled?: boolean;
}) {
  const topicSelectId = useId();
  const trimmedValue = value.trim();
  const hasUnknownValue =
    Boolean(trimmedValue) && !topics.some((topic) => topic.slug === trimmedValue);
  const activeSuggestion = suggestedTopics.find((sug) => sug.slug === trimmedValue);

  return (
    <div className="space-y-1.5">
      <RoadmapFieldLabel htmlFor={topicSelectId}>
        Topic mặc định khi Process (tuỳ chọn)
      </RoadmapFieldLabel>
      <div className="relative">
        <select
          id={topicSelectId}
          disabled={disabled}
          value={trimmedValue}
          onChange={(e) => onChange(e.target.value)}
          className={cn(
            ROADMAP_INPUT_CLASS,
            "appearance-none pr-9 text-base sm:text-sm cursor-pointer"
          )}
        >
          <option value="">Không ràng buộc (Nguồn tự do / đa chủ đề)</option>
          {hasUnknownValue && (
            <option value={trimmedValue}>#{trimmedValue}</option>
          )}
          {topics.map((topic) => (
            <option key={topic.slug} value={topic.slug}>
              {topic.title} (#{topic.slug})
            </option>
          ))}
        </select>
        <ChevronDown
          className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
      </div>

      {suggestedTopics.length > 0 && (
        <div
          className="flex flex-wrap items-center gap-1.5 pt-0.5"
          role="group"
          aria-label="Gợi ý Topic phù hợp"
        >
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <Sparkles className="size-3 text-[var(--editorial-accent)]" aria-hidden="true" />
            <span>Gợi ý:</span>
          </span>
          {suggestedTopics.map((sug) => {
            const isSelected = trimmedValue === sug.slug;
            return (
              <Button
                key={sug.slug}
                type="button"
                variant="outline"
                size="xs"
                disabled={disabled}
                title={sug.reason}
                aria-pressed={isSelected}
                onClick={() => onChange(isSelected ? "" : sug.slug)}
                className={cn(
                  "h-6 gap-1 rounded-full px-2.5 text-xs cursor-pointer",
                  isSelected
                    ? "border-[var(--editorial-accent)] bg-[var(--editorial-accent-soft)] font-medium text-[var(--editorial-accent)]"
                    : "bg-card text-muted-foreground hover:text-foreground"
                )}
              >
                <span>{sug.title}</span>
              </Button>
            );
          })}
          {trimmedValue && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={disabled}
              onClick={() => onChange("")}
              className="h-6 rounded-full px-2 text-xs font-normal text-muted-foreground hover:text-foreground cursor-pointer"
            >
              Để tự do
            </Button>
          )}
        </div>
      )}

      {activeSuggestion && (
        <p className="text-xs leading-relaxed text-muted-foreground">
          {activeSuggestion.reason}
        </p>
      )}
    </div>
  );
}

function LazySummarizeField({
  lazySummarize = false,
  onChangeLazySummarize,
  disabled = false,
}: {
  lazySummarize?: boolean;
  onChangeLazySummarize: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="min-w-0">
        <p className="text-xs font-medium text-foreground">Trì hoãn tóm tắt AI (Lazy Ingest)</p>
        <p className="text-xs text-muted-foreground">
          Cron chỉ lưu tiêu đề và mô tả RSS; chỉ gọi LLM khi bấm Tóm tắt hoặc Lưu bài.
        </p>
      </div>
      <Button
        type="button"
        role="switch"
        aria-checked={lazySummarize}
        aria-label="Trì hoãn tóm tắt AI (Lazy Ingest)"
        variant="outline"
        size="xs"
        disabled={disabled}
        onClick={() => onChangeLazySummarize(!lazySummarize)}
        className={cn(
          "h-7 shrink-0 rounded-full px-2.5 text-xs cursor-pointer",
          lazySummarize
            ? "border-[var(--status-known-border)] bg-[var(--status-known-bg)] font-medium text-[var(--status-known)]"
            : "text-muted-foreground"
        )}
      >
        {lazySummarize ? "Đang bật" : "Đang tắt"}
      </Button>
    </div>
  );
}

function formatCrawlSince(crawlSince: string | null | undefined): string | null {
  if (!crawlSince) return null;
  const parsed = dayjs(crawlSince);
  return parsed.isValid() ? parsed.format("HH:mm DD/MM/YYYY") : null;
}

function AutoDeepSummarizeField({
  autoDeepSummarize = false,
  crawlSince,
  onChangeAutoDeepSummarize,
  disabled = false,
}: {
  autoDeepSummarize?: boolean;
  crawlSince?: string | null;
  onChangeAutoDeepSummarize: (next: boolean) => void;
  disabled?: boolean;
}) {
  const formattedSince = formatCrawlSince(crawlSince);
  return (
    <div className="space-y-1.5 border-b border-border/60 pb-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-medium text-foreground">Tự động tóm tắt đầy đủ</p>
          <p className="text-xs text-muted-foreground">
            Ưu tiên caption nếu đủ dài; tự chạy Whisper/Vision khi video thiếu caption.
          </p>
        </div>
        <Button
          type="button"
          role="switch"
          aria-checked={autoDeepSummarize}
          aria-label="Tự động tóm tắt đầy đủ"
          variant="outline"
          size="xs"
          disabled={disabled}
          onClick={() => onChangeAutoDeepSummarize(!autoDeepSummarize)}
          className={cn(
            "h-7 shrink-0 rounded-full px-2.5 text-xs cursor-pointer",
            autoDeepSummarize
              ? "border-[var(--status-known-border)] bg-[var(--status-known-bg)] font-medium text-[var(--status-known)]"
              : "text-muted-foreground"
          )}
        >
          {autoDeepSummarize ? "Đang bật" : "Đang tắt"}
        </Button>
      </div>
      {formattedSince && (
        <p className="text-xs text-muted-foreground">
          Chỉ crawl video đăng từ {formattedSince}
        </p>
      )}
    </div>
  );
}

export function SourceTier2OptionFields({
  value,
  onChange,
  isTikTokProfile = false,
  showAutoDeepSummarize = false,
  disabled = false,
}: {
  value: SourceTier2Options;
  onChange: (next: SourceTier2Options) => void;
  isTikTokProfile?: boolean;
  showAutoDeepSummarize?: boolean;
  disabled?: boolean;
}) {
  const activeCap = value.maxItemsPerScan ?? 5;
  return (
    <div className="space-y-2.5 rounded-xl border border-border/80 bg-card/60 p-3">
      {isTikTokProfile && (
        <div className="space-y-1.5 border-b border-border/60 pb-2.5">
          <p className="text-xs font-medium text-foreground">
            Số bài tối đa mỗi lần quét (nguồn Discovery)
          </p>
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-input bg-muted/60 p-1">
            {DISCOVERY_SCAN_CAPS.map((cap) => {
              const isSelected = activeCap === cap;
              return (
                <Button
                  key={cap}
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={disabled}
                  onClick={() => onChange({ ...value, maxItemsPerScan: cap })}
                  className={cn(
                    "h-7 w-full justify-center rounded-lg px-2 text-xs cursor-pointer",
                    isSelected
                      ? "bg-card font-medium text-foreground shadow-xs hover:bg-card"
                      : "font-normal text-muted-foreground hover:text-foreground"
                  )}
                >
                  {cap} mục
                </Button>
              );
            })}
          </div>
        </div>
      )}
      {showAutoDeepSummarize && (
        <AutoDeepSummarizeField
          autoDeepSummarize={Boolean(value.autoDeepSummarize)}
          crawlSince={value.crawlSince}
          onChangeAutoDeepSummarize={(autoDeepSummarize) =>
            onChange({
              ...value,
              autoDeepSummarize,
              ...(autoDeepSummarize ? { lazySummarize: false } : {}),
            })
          }
          disabled={disabled}
        />
      )}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-medium text-foreground">Cho phép link ngoài domain</p>
          <p className="text-xs text-muted-foreground">
            Dùng cho aggregator (HN, TLDR), tối đa 10 link ngoài mỗi lần quét.
          </p>
        </div>
        <Button
          type="button"
          role="switch"
          aria-checked={value.allowExternalLinks}
          aria-label="Cho phép link ngoài domain"
          variant="outline"
          size="xs"
          disabled={disabled}
          onClick={() =>
            onChange({ ...value, allowExternalLinks: !value.allowExternalLinks })
          }
          className={cn(
            "h-7 shrink-0 rounded-full px-2.5 text-xs cursor-pointer",
            value.allowExternalLinks
              ? "border-[var(--status-known-border)] bg-[var(--status-known-bg)] font-medium text-[var(--status-known)]"
              : "text-muted-foreground"
          )}
        >
          {value.allowExternalLinks ? "Đang bật" : "Đang tắt"}
        </Button>
      </div>

      <LazySummarizeField
        lazySummarize={Boolean(value.lazySummarize)}
        onChangeLazySummarize={(lazySummarize) =>
          onChange({
            ...value,
            lazySummarize,
            ...(lazySummarize ? { autoDeepSummarize: false } : {}),
          })
        }
        disabled={disabled}
      />
    </div>
  );
}
