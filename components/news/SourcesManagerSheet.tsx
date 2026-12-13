"use client";

import React, { useId, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Clock,
  Download,
  History,
  Loader2,
  Pencil,
  Plus,
  Power,
  PowerOff,
  RefreshCw,
  Rss,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { ActionMenu } from "@/components/ui/action-menu";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import {
  ROADMAP_INPUT_CLASS,
  ROADMAP_MODAL_TITLE_CLASS,
  RoadmapFieldLabel,
  RoadmapFormError,
} from "@/components/roadmap/RoadmapFormPrimitives";
import {
  FeedLinkField,
  FetchScheduleFields,
  type FetchSchedule,
  type SourceTier2Options,
  SourceTier2OptionFields,
  SourceTopicSelectField,
  formatFeedUrl,
  formatFetchInterval,
  useFeedLink,
} from "@/components/news/NewsSourceFields";
import { NewsSourceScanHistory } from "@/components/news/NewsSourceScanHistory";
import { TechstackSourceSuggestions } from "@/components/news/TechstackSourceSuggestions";
import { NEWS_CRON_SCHEDULE } from "@/lib/news/cron-schedule";
import { FetchIntervalDaysSchema, isDiscoverySourceType } from "@/lib/news/schemas";
import type {
  CronSyncSummary,
  NewsSourceDto,
  NewsSourceScanDto,
  NewsTopicOptionDto,
  UpdateNewsSourceRequest,
} from "@/lib/news/schemas";
import { rankTopicsForFeed } from "@/lib/news/topic-suggestion";
import { dayjs, formatFriendlyTime } from "@/lib/roadmap/date-utils";
import { cn } from "@/lib/utils";
import * as newsService from "@/logic/news/newsService";

const DEFAULT_FETCH_SCHEDULE: FetchSchedule = {
  fetchIntervalDays: 1,
};

const SOURCES_INITIAL_COUNT = 5;
const SOURCES_STEP = 5;

type SheetTab = "list" | "add";

interface SourceHistoryState {
  open: boolean;
  scans: NewsSourceScanDto[] | null;
  error: string | null;
}

function getFeedHost(feedUrl: string): string {
  try {
    return new URL(feedUrl).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

function formatPullTime(lastFetchedAt: string | null): string {
  if (!lastFetchedAt) return "Chưa pull lần nào";
  return `Pull lúc ${dayjs(lastFetchedAt).format("HH:mm DD/MM")} · ${formatFriendlyTime(lastFetchedAt)}`;
}

function getFetchSchedule(source: NewsSourceDto): FetchSchedule {
  const interval = FetchIntervalDaysSchema.safeParse(source.fetchIntervalDays);
  return {
    fetchIntervalDays: interval.success ? interval.data : DEFAULT_FETCH_SCHEDULE.fetchIntervalDays,
  };
}

interface NewsSourceEditFormProps {
  source: NewsSourceDto;
  topics: NewsTopicOptionDto[];
  isSaving: boolean;
  onSave: (patch: UpdateNewsSourceRequest) => void;
  onCancel: () => void;
}

/** Inline editor for one configured source: same fields as the add form plus the name; sends only what changed. */
function NewsSourceEditForm({
  source,
  topics,
  isSaving,
  onSave,
  onCancel,
}: NewsSourceEditFormProps) {
  const initialSchedule = getFetchSchedule(source);
  const initialTier2: SourceTier2Options = {
    allowExternalLinks: Boolean(source.allowExternalLinks),
    defaultTopicSlug: source.defaultTopicSlug ?? "",
    lazySummarize: Boolean(source.lazySummarize),
    autoDeepSummarize: Boolean(source.autoDeepSummarize),
    crawlSince: source.crawlSince ?? null,
    maxItemsPerScan: source.maxItemsPerScan ?? 5,
  };
  const [name, setName] = useState(source.name);
  const [schedule, setSchedule] = useState<FetchSchedule>(initialSchedule);
  const [tier2, setTier2] = useState<SourceTier2Options>(initialTier2);
  const isEditTopicTouchedRef = useRef(Boolean(source.defaultTopicSlug));
  const link = useFeedLink(source.feedUrl, {
    onDetected: (preview) => {
      if (isEditTopicTouchedRef.current) return;
      setTier2((prev) => ({
        ...prev,
        defaultTopicSlug: preview.recommendedTopicSlug ?? "",
      }));
    },
  });
  const nameId = useId();
  const isBusy = isSaving || link.isPreviewing;
  const editSuggestedTopics = useMemo(() => {
    if (link.preview?.suggestedTopics) return link.preview.suggestedTopics;
    return rankTopicsForFeed(
      {
        feedTitle: name,
        feedUrl: link.value,
        domain: source.domain,
        isAggregator: tier2.allowExternalLinks,
      },
      topics
    ).suggestedTopics;
  }, [link.preview?.suggestedTopics, link.value, name, source.domain, tier2.allowExternalLinks, topics]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const patch: UpdateNewsSourceRequest = {};
    const trimmedName = name.trim();
    if (trimmedName && trimmedName !== source.name) patch.name = trimmedName;

    // A detected feed brings its own site host; a typed link is resolved by the server
    const nextFeedUrl = link.preview?.resolvedFeedUrl ?? link.value.trim();
    if (nextFeedUrl && nextFeedUrl !== source.feedUrl) {
      patch.feedUrl = nextFeedUrl;
      const nextDomain = link.preview?.siteHost || getFeedHost(nextFeedUrl);
      if (nextDomain && nextDomain !== source.domain) patch.domain = nextDomain;
    }

    if (schedule.fetchIntervalDays !== initialSchedule.fetchIntervalDays) {
      patch.fetchIntervalDays = schedule.fetchIntervalDays;
    }
    if (tier2.allowExternalLinks !== initialTier2.allowExternalLinks) {
      patch.allowExternalLinks = tier2.allowExternalLinks;
    }
    const nextTopic = tier2.defaultTopicSlug.trim();
    if (nextTopic !== initialTier2.defaultTopicSlug) {
      patch.defaultTopicSlug = nextTopic || null;
    }
    if (Boolean(tier2.lazySummarize) !== Boolean(initialTier2.lazySummarize)) {
      patch.lazySummarize = Boolean(tier2.lazySummarize);
    }
    if (Boolean(tier2.autoDeepSummarize) !== Boolean(initialTier2.autoDeepSummarize)) {
      patch.autoDeepSummarize = Boolean(tier2.autoDeepSummarize);
    }
    const isDiscovery =
      isDiscoverySourceType(source.sourceType) ||
      isDiscoverySourceType(link.preview?.sourceType);
    if (
      isDiscovery &&
      tier2.maxItemsPerScan !== undefined &&
      tier2.maxItemsPerScan !== initialTier2.maxItemsPerScan
    ) {
      patch.maxItemsPerScan = tier2.maxItemsPerScan;
    }

    if (Object.keys(patch).length === 0) {
      onCancel();
      return;
    }
    onSave(patch);
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-3"
      aria-label={`Chỉnh sửa nguồn ${source.name}`}
    >
      <div className="space-y-1.5">
        <RoadmapFieldLabel htmlFor={nameId} required>
          Tên nguồn
        </RoadmapFieldLabel>
        <input
          id={nameId}
          type="text"
          required
          disabled={isSaving}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={cn(ROADMAP_INPUT_CLASS, "text-base sm:text-sm")}
        />
      </div>

      <FeedLinkField link={link} disabled={isSaving} />
      <SourceTopicSelectField
        value={tier2.defaultTopicSlug}
        topics={topics}
        suggestedTopics={editSuggestedTopics}
        onChange={(defaultTopicSlug) => {
          isEditTopicTouchedRef.current = true;
          setTier2((prev) => ({ ...prev, defaultTopicSlug }));
        }}
        disabled={isSaving}
      />
      <FetchScheduleFields value={schedule} onChange={setSchedule} disabled={isSaving} />
      <SourceTier2OptionFields
        value={tier2}
        onChange={setTier2}
        isTikTokProfile={
          isDiscoverySourceType(source.sourceType) ||
          isDiscoverySourceType(link.preview?.sourceType)
        }
        showAutoDeepSummarize={
          (link.preview?.sourceType ?? source.sourceType) === "tiktok_profile"
        }
        disabled={isSaving}
      />

      <div className="flex justify-end gap-2 pt-1">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={isSaving}
          onClick={onCancel}
          className="h-8 px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
        >
          Huỷ
        </Button>
        <Button
          type="submit"
          size="sm"
          disabled={isBusy || !name.trim() || !link.value.trim()}
          className="h-8 gap-1.5 px-3 text-xs font-medium cursor-pointer"
        >
          {isSaving && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
          <span>Lưu</span>
        </Button>
      </div>
    </form>
  );
}

function LastSyncBanner({ summary }: { summary: CronSyncSummary }) {
  const totalSkipped = summary.results.reduce((sum, r) => sum + r.skippedErrors, 0);
  const failedSources = summary.results.filter((r) => Boolean(r.error));
  const notModifiedCount = summary.results.filter((r) => r.notModified).length;
  const hasOnlyFailures = failedSources.length > 0 && summary.totalQueued === 0;

  return (
    <div
      role="status"
      className={cn(
        "flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-xs leading-relaxed motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-1 duration-200",
        hasOnlyFailures
          ? "border-destructive/30 bg-destructive/10 text-destructive"
          : "border-[var(--status-known-border)] bg-[var(--status-known-bg)] text-[var(--status-known)]"
      )}
    >
      {hasOnlyFailures ? (
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      ) : (
        <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      )}
      <div className="min-w-0 flex-1 space-y-1">
        <p className="[overflow-wrap:anywhere] font-medium">
          Đã quét {summary.sourcesProcessed} nguồn: +{summary.totalQueued} bài mới vào Chờ xử lý ·{" "}
          {summary.totalDuplicates} bài đã tồn tại
          {notModifiedCount > 0 ? ` · ${notModifiedCount} nguồn chưa đổi` : ""}
          {totalSkipped > 0 ? ` · ${totalSkipped} link bị bỏ qua` : ""}
        </p>
        {failedSources.map((src) => (
          <p
            key={src.sourceId}
            className="flex items-start gap-1.5 [overflow-wrap:anywhere] text-destructive"
          >
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span>
              {src.sourceName}: {src.error}
            </span>
          </p>
        ))}
        {summary.results
          .filter((r) => (r.skippedReasons?.length ?? 0) > 0)
          .map((src) => (
            <p
              key={`${src.sourceId}-skipped`}
              className="[overflow-wrap:anywhere] text-xs opacity-90"
            >
              {src.sourceName}: bỏ qua {src.skippedErrors} link (
              {Array.from(new Set(src.skippedReasons?.map((s) => s.code))).join(", ")})
            </p>
          ))}
      </div>
    </div>
  );
}

interface SourceCardProps {
  source: NewsSourceDto;
  topics: NewsTopicOptionDto[];
  isBusy: boolean;
  isEditing: boolean;
  isSavingEdit: boolean;
  history: SourceHistoryState | undefined;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onSaveEdit: (patch: UpdateNewsSourceRequest) => void;
  onSync: () => void;
  onToggleHistory: () => void;
  onCloseHistory: () => void;
  onToggleEnabled: () => void;
  onDelete: () => void;
}

function resolveStatusDotClass(source: NewsSourceDto): string {
  if (!source.enabled) return "bg-muted-foreground/40";
  if (source.lastError) return "bg-destructive";
  return "bg-[var(--status-known)]";
}

function resolveStatusDotLabel(source: NewsSourceDto): string {
  if (!source.enabled) return "Đã tắt";
  if (source.lastError) return "Có lỗi khi quét";
  return "Đang bật";
}

function resolveSourceTopicBadge(
  defaultTopicSlug: string | null | undefined,
  topics: NewsTopicOptionDto[]
): { label: string; title: string } | null {
  if (!defaultTopicSlug) return null;
  const matched = topics.find((topic) => topic.slug === defaultTopicSlug);
  if (matched) {
    return {
      label: matched.title,
      title: `Topic mặc định: ${matched.title} (#${defaultTopicSlug})`,
    };
  }
  return {
    label: `#${defaultTopicSlug}`,
    title: `Topic mặc định: #${defaultTopicSlug}`,
  };
}

function SourceCard({
  source,
  topics,
  isBusy,
  isEditing,
  isSavingEdit,
  history,
  onStartEdit,
  onCancelEdit,
  onSaveEdit,
  onSync,
  onToggleHistory,
  onCloseHistory,
  onToggleEnabled,
  onDelete,
}: SourceCardProps) {
  const feedHost = getFeedHost(source.feedUrl);
  const isHistoryOpen = Boolean(history?.open);
  const topicBadge = resolveSourceTopicBadge(source.defaultTopicSlug, topics);

  if (isEditing) {
    return (
      <div className="rounded-xl border border-[var(--ring)]/40 bg-card px-4 py-3.5 shadow-xs">
        <NewsSourceEditForm
          source={source}
          topics={topics}
          isSaving={isSavingEdit}
          onSave={onSaveEdit}
          onCancel={onCancelEdit}
        />
      </div>
    );
  }

  return (
    <div
      className={cn(
        "rounded-xl border bg-card px-4 py-3.5 transition-colors duration-150",
        source.lastError
          ? "border-destructive/35 hover:border-destructive/50"
          : "border-border hover:border-foreground/20"
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span
            role="img"
            aria-label={resolveStatusDotLabel(source)}
            title={resolveStatusDotLabel(source)}
            className={cn("size-2 shrink-0 rounded-full", resolveStatusDotClass(source))}
          />
          <h4
            className={cn(
              "truncate text-sm font-semibold",
              source.enabled ? "text-foreground" : "text-muted-foreground"
            )}
          >
            {source.name}
          </h4>
          <span
            title={`${source.itemCount} bài đã lấy từ nguồn này`}
            aria-label={`${source.itemCount} bài`}
            className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs font-medium tabular-nums text-foreground/80"
          >
            {source.itemCount}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {isBusy ? (
            <span className="flex size-7 items-center justify-center text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" aria-label="Đang xử lý" />
            </span>
          ) : (
            <ActionMenu
              label={`Tuỳ chọn nguồn ${source.name}`}
              items={[
                {
                  label: "Chỉnh sửa",
                  icon: Pencil,
                  onSelect: onStartEdit,
                },
                {
                  label: "Quét ngay",
                  icon: RefreshCw,
                  onSelect: onSync,
                },
                {
                  label: isHistoryOpen ? "Ẩn lịch sử quét" : "Lịch sử quét",
                  icon: History,
                  onSelect: onToggleHistory,
                },
                {
                  label: source.enabled ? "Tắt nguồn" : "Bật nguồn",
                  icon: source.enabled ? PowerOff : Power,
                  onSelect: onToggleEnabled,
                },
                {
                  label: "Xoá nguồn",
                  icon: Trash2,
                  danger: true,
                  onSelect: onDelete,
                  confirm: {
                    title: `Xoá "${source.name}"?`,
                    description: "Bài đã lấy từ nguồn này vẫn được giữ lại.",
                    confirmLabel: "Xoá",
                  },
                },
              ]}
            />
          )}
        </div>
      </div>

      <div
        className="mt-1.5 flex min-w-0 items-center gap-1.5 pl-4 font-mono text-xs text-muted-foreground"
        title={source.feedUrl}
      >
        <span className="min-w-0 truncate">{formatFeedUrl(source.feedUrl)}</span>
        {source.domain !== feedHost && (
          <span
            title={source.domain}
            className="min-w-0 max-w-[12rem] shrink-0 truncate rounded bg-muted px-1.5 py-0.5 text-xs text-foreground/80"
          >
            → {source.domain}
          </span>
        )}
      </div>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 pl-4 text-xs text-muted-foreground">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 leading-relaxed">
          <span className="rounded-md bg-muted/70 px-1.5 py-0.5 font-medium text-foreground/80">
            {formatFetchInterval(source.fetchIntervalDays)}
          </span>
          {source.sourceType === "tiktok_profile" && (
            <span className="rounded-md bg-[var(--editorial-accent-soft)] px-1.5 py-0.5 font-medium text-[var(--editorial-accent)]">
              TikTok · tối đa {source.maxItemsPerScan ?? 5} video
            </span>
          )}
          {source.sourceType === "tiktok_profile" && source.autoDeepSummarize && (
            <span className="rounded-md bg-[var(--status-known-bg)] px-1.5 py-0.5 font-medium text-[var(--status-known)]">
              Tự tóm tắt
            </span>
          )}
          {source.allowExternalLinks && (
            <span className="rounded-md bg-[var(--editorial-accent-soft)] px-1.5 py-0.5 font-medium text-[var(--editorial-accent)]">
              Link ngoài
            </span>
          )}
          {topicBadge && (
            <span
              title={topicBadge.title}
              className="rounded-md bg-[var(--editorial-accent-soft)] px-1.5 py-0.5 font-medium text-[var(--editorial-accent)]"
            >
              {topicBadge.label}
            </span>
          )}
          {Boolean(source.consecutiveFailures && source.consecutiveFailures > 0 && source.nextFetchAt) && (
            <span className="rounded-md bg-[var(--status-learning-bg)] px-1.5 py-0.5 font-medium text-[var(--status-learning)]">
              Tạm giãn ({source.consecutiveFailures} lỗi)
            </span>
          )}
          <span aria-hidden="true">·</span>
          <span className="[overflow-wrap:anywhere]">{formatPullTime(source.lastFetchedAt)}</span>
        </div>

        <Button
          type="button"
          variant="ghost"
          size="xs"
          aria-expanded={isHistoryOpen}
          aria-label={isHistoryOpen ? `Ẩn History ${source.name}` : `History ${source.name}`}
          onClick={onToggleHistory}
          className={cn(
            "h-7 shrink-0 gap-1 rounded-full px-2 text-xs font-medium cursor-pointer",
            isHistoryOpen
              ? "bg-[var(--editorial-accent-soft)] text-[var(--editorial-accent)] hover:bg-[var(--editorial-accent-soft)] hover:text-[var(--editorial-accent)]"
              : "text-muted-foreground hover:bg-muted hover:text-foreground"
          )}
        >
          <History className="size-3.5" aria-hidden="true" />
          <span>History</span>
          <ChevronDown
            className={cn(
              "size-3.5 transition-transform duration-150 motion-reduce:transition-none",
              isHistoryOpen && "rotate-180"
            )}
            aria-hidden="true"
          />
        </Button>
      </div>

      {source.lastError && (
        <p className="mt-2.5 [overflow-wrap:anywhere] rounded-lg border border-destructive/25 bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-destructive">
          {source.lastError}
        </p>
      )}

      {isHistoryOpen && history && (
        <NewsSourceScanHistory
          scans={history.scans}
          error={history.error}
          onClose={onCloseHistory}
        />
      )}
    </div>
  );
}

interface SourcesManagerSheetProps {
  open: boolean;
  initialSources: NewsSourceDto[];
  topics?: NewsTopicOptionDto[];
  detectedTech?: string[];
  onClose: () => void;
  onChanged: () => void;
}

function formatOpmlImportToast(summary: {
  imported: number;
  skipped: number;
  errors: unknown[];
}): { message: string; level: "success" | "error" } {
  const errorSuffix = summary.errors.length > 0 ? ` · ${summary.errors.length} lỗi` : "";
  const level = summary.errors.length > 0 && summary.imported === 0 ? "error" : "success";
  return {
    message: `Đã nhập OPML: +${summary.imported} nguồn mới · ${summary.skipped} đã có${errorSuffix}`,
    level,
  };
}

function buildCreateSourcePayload(
  createName: string,
  preview: {
    feedTitle?: string | null;
    resolvedFeedUrl: string;
    siteHost: string;
    sourceType?: NewsSourceDto["sourceType"];
  },
  schedule: FetchSchedule,
  tier2: SourceTier2Options
) {
  const topicSlug = tier2.defaultTopicSlug.trim();
  return {
    name: (createName.trim() || preview.feedTitle?.trim() || preview.siteHost).slice(0, 120),
    feedUrl: preview.resolvedFeedUrl,
    domain: preview.siteHost || undefined,
    ...(preview.sourceType ? { sourceType: preview.sourceType } : {}),
    ...(isDiscoverySourceType(preview.sourceType) && tier2.maxItemsPerScan
      ? { maxItemsPerScan: tier2.maxItemsPerScan }
      : {}),
    enabled: true,
    ...schedule,
    ...(tier2.allowExternalLinks ? { allowExternalLinks: true } : {}),
    ...(tier2.lazySummarize ? { lazySummarize: true } : {}),
    ...(tier2.autoDeepSummarize ? { autoDeepSummarize: true } : {}),
    ...(topicSlug ? { defaultTopicSlug: topicSlug } : {}),
  };
}

function computeVisibleSources(
  sources: NewsSourceDto[],
  visibleSourcesLimit: number,
  editingSourceId: string | null
): NewsSourceDto[] {
  const base = sources.slice(0, visibleSourcesLimit);
  if (!editingSourceId || base.some((source) => source.id === editingSourceId)) {
    return base;
  }
  const editingSource = sources.find((source) => source.id === editingSourceId);
  return editingSource ? [...base, editingSource] : base;
}

function downloadOpmlXmlFile(xml: string) {
  const blob = new Blob([xml], { type: "text/x-opml+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "crisne-news-sources.opml";
  a.click();
  URL.revokeObjectURL(url);
}

function useSourceScanHistories() {
  const [historyBySourceId, setHistoryBySourceId] = useState<Record<string, SourceHistoryState>>({});

  const loadScanHistory = async (sourceId: string) => {
    setHistoryBySourceId((prev) => ({
      ...prev,
      [sourceId]: {
        open: true,
        scans: prev[sourceId]?.scans ?? null,
        error: null,
      },
    }));
    try {
      const { scans } = await newsService.fetchNewsSourceScans(sourceId);
      setHistoryBySourceId((prev) => {
        const entry = prev[sourceId];
        if (!entry?.open) return prev;
        return { ...prev, [sourceId]: { open: true, scans, error: null } };
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Không tải được lịch sử quét.";
      setHistoryBySourceId((prev) => {
        const entry = prev[sourceId];
        if (!entry?.open) return prev;
        return { ...prev, [sourceId]: { open: true, scans: entry.scans ?? [], error: message } };
      });
    }
  };

  const closeScanHistory = (sourceId: string) => {
    setHistoryBySourceId((prev) => {
      const entry = prev[sourceId];
      if (!entry) return prev;
      return { ...prev, [sourceId]: { ...entry, open: false } };
    });
  };

  const toggleScanHistory = (sourceId: string) => {
    if (historyBySourceId[sourceId]?.open) {
      closeScanHistory(sourceId);
    } else {
      void loadScanHistory(sourceId);
    }
  };

  const refreshOpenHistories = (sourceId?: string) => {
    for (const [id, entry] of Object.entries(historyBySourceId)) {
      if (entry.open && (!sourceId || id === sourceId)) {
        void loadScanHistory(id);
      }
    }
  };

  return { historyBySourceId, closeScanHistory, toggleScanHistory, refreshOpenHistories };
}

function useSourceRowMutations({
  reloadSources,
  onChanged,
  setEditingSourceId,
  toast,
}: {
  reloadSources: () => Promise<void>;
  onChanged: () => void;
  setEditingSourceId: (id: string | null) => void;
  toast: (message: string, variant?: "success" | "error") => void;
}) {
  const [busySourceId, setBusySourceId] = useState<string | null>(null);

  const handleToggleEnabled = async (source: NewsSourceDto) => {
    setBusySourceId(source.id);
    try {
      await newsService.updateNewsSource(source.id, { enabled: !source.enabled });
      await reloadSources();
      onChanged();
    } catch (error) {
      toast(
        error instanceof Error ? error.message : "Không thể cập nhật trạng thái nguồn.",
        "error"
      );
    } finally {
      setBusySourceId(null);
    }
  };

  const handleUpdate = async (source: NewsSourceDto, patch: UpdateNewsSourceRequest) => {
    setBusySourceId(source.id);
    try {
      const { source: updated } = await newsService.updateNewsSource(source.id, patch);
      await reloadSources();
      onChanged();
      setEditingSourceId(null);
      toast(
        patch.feedUrl && updated.feedUrl !== patch.feedUrl
          ? `Đã cập nhật và tự tìm thấy RSS: ${updated.feedUrl}`
          : `Đã cập nhật nguồn "${patch.name ?? source.name}"`,
        "success"
      );
    } catch (error) {
      toast(
        error instanceof Error ? error.message : "Không thể cập nhật nguồn RSS.",
        "error"
      );
    } finally {
      setBusySourceId(null);
    }
  };

  const handleDelete = async (source: NewsSourceDto) => {
    setBusySourceId(source.id);
    try {
      await newsService.deleteNewsSource(source.id);
      await reloadSources();
      onChanged();
      toast(`Đã xoá nguồn "${source.name}"`, "success");
    } catch (error) {
      toast(
        error instanceof Error ? error.message : "Không thể xoá nguồn RSS.",
        "error"
      );
    } finally {
      setBusySourceId(null);
    }
  };

  return { busySourceId, handleToggleEnabled, handleUpdate, handleDelete };
}

function SourcesStatsSummary({
  totalCount,
  activeCount,
  errorCount,
}: {
  totalCount: number;
  activeCount: number;
  errorCount: number;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground tabular-nums">
      <span className="inline-flex items-center gap-1.5">
        <span className="size-2 rounded-full bg-[var(--status-known)]" aria-hidden="true" />
        <strong className="font-semibold text-foreground">{activeCount}</strong> đang bật
      </span>
      {totalCount - activeCount > 0 && (
        <>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="font-semibold text-foreground">{totalCount - activeCount}</strong>{" "}
            đã tắt
          </span>
        </>
      )}
      {errorCount > 0 && (
        <>
          <span aria-hidden="true">·</span>
          <span className="text-destructive">
            <strong className="font-semibold">{errorCount}</strong> lỗi
          </span>
        </>
      )}
    </div>
  );
}

function SourcesListToolbarActions({
  hasSources,
  isImportingOpml,
  isSyncingAll,
  hasSyncingSource,
  opmlInputRef,
  onImportOpml,
  onExportOpml,
  onSyncAll,
}: {
  hasSources: boolean;
  isImportingOpml: boolean;
  isSyncingAll: boolean;
  hasSyncingSource: boolean;
  opmlInputRef: React.RefObject<HTMLInputElement | null>;
  onImportOpml: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onExportOpml: () => void;
  onSyncAll: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <input
        ref={opmlInputRef}
        type="file"
        accept=".opml,.xml,text/xml,application/xml"
        onChange={onImportOpml}
        className="sr-only"
        aria-label="Chọn file OPML để nhập"
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={isImportingOpml}
        onClick={() => opmlInputRef.current?.click()}
        className="h-8 shrink-0 gap-1 px-2.5 text-xs cursor-pointer"
      >
        {isImportingOpml ? (
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
        ) : (
          <Upload className="size-3.5" aria-hidden="true" />
        )}
        <span>Nhập OPML</span>
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!hasSources}
        onClick={onExportOpml}
        className="h-8 shrink-0 gap-1 px-2.5 text-xs cursor-pointer"
      >
        <Download className="size-3.5" aria-hidden="true" />
        <span>Xuất OPML</span>
      </Button>
      <Button
        type="button"
        size="sm"
        disabled={isSyncingAll || hasSyncingSource || !hasSources}
        onClick={onSyncAll}
        className="h-8 shrink-0 gap-1.5 px-3 text-xs font-medium cursor-pointer"
      >
        {isSyncingAll ? (
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
        ) : (
          <RefreshCw className="size-3.5" aria-hidden="true" />
        )}
        <span>Quét tất cả ngay</span>
      </Button>
    </div>
  );
}

export function SourcesManagerSheet({
  open,
  initialSources,
  topics = [],
  detectedTech = [],
  onClose,
  onChanged,
}: SourcesManagerSheetProps) {
  const { toast } = useToast();
  const createErrorId = useId();
  const createNameId = useId();

  const [sources, setSources] = useState<NewsSourceDto[]>(initialSources);
  const [prevInitialSources, setPrevInitialSources] = useState<NewsSourceDto[]>(initialSources);
  if (initialSources !== prevInitialSources) {
    setPrevInitialSources(initialSources);
    setSources(initialSources);
  }

  const [activeTab, setActiveTab] = useState<SheetTab>(
    initialSources.length === 0 ? "add" : "list"
  );
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setActiveTab(sources.length === 0 ? "add" : "list");
    }
  }

  const [createName, setCreateName] = useState("");
  const isCreateTopicTouchedRef = useRef(false);
  // A detected feed fills the name and high-confidence Topic only while the Owner has not manually chosen one
  const createLink = useFeedLink("", {
    onDetected: (preview) => {
      setCreateName((current) => (current.trim() ? current : (preview.feedTitle ?? "")));
      if (!isCreateTopicTouchedRef.current) {
        setCreateTier2((prev) => ({
          ...prev,
          defaultTopicSlug: preview.recommendedTopicSlug ?? "",
        }));
      }
    },
  });
  const [createSchedule, setCreateSchedule] = useState<FetchSchedule>(DEFAULT_FETCH_SCHEDULE);
  const [createTier2, setCreateTier2] = useState<SourceTier2Options>({
    allowExternalLinks: false,
    defaultTopicSlug: "",
  });
  const createSuggestedTopics = useMemo(() => {
    if (createLink.preview?.suggestedTopics) return createLink.preview.suggestedTopics;
    if (!createLink.value.trim() && !createName.trim()) return [];
    return rankTopicsForFeed(
      {
        feedTitle: createName || createLink.preview?.feedTitle,
        feedUrl: createLink.preview?.resolvedFeedUrl || createLink.value,
        domain: createLink.preview?.siteHost,
        isAggregator: createTier2.allowExternalLinks,
      },
      topics
    ).suggestedTopics;
  }, [
    createLink.preview?.feedTitle,
    createLink.preview?.resolvedFeedUrl,
    createLink.preview?.siteHost,
    createLink.preview?.suggestedTopics,
    createLink.value,
    createName,
    createTier2.allowExternalLinks,
    topics,
  ]);
  const opmlInputRef = useRef<HTMLInputElement | null>(null);
  const [isImportingOpml, setIsImportingOpml] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [isSyncingAll, setIsSyncingAll] = useState(false);
  const [syncingSourceId, setSyncingSourceId] = useState<string | null>(null);
  const [editingSourceId, setEditingSourceId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [lastSyncSummary, setLastSyncSummary] = useState<CronSyncSummary | null>(null);
  const [visibleSourcesCount, setVisibleSourcesCount] = useState(SOURCES_INITIAL_COUNT);
  const { historyBySourceId, closeScanHistory, toggleScanHistory, refreshOpenHistories } =
    useSourceScanHistories();

  const visibleSourcesLimit = Math.min(visibleSourcesCount, sources.length);
  const visibleSources = useMemo(
    () => computeVisibleSources(sources, visibleSourcesLimit, editingSourceId),
    [editingSourceId, sources, visibleSourcesLimit]
  );
  const remainingSourcesCount = Math.max(0, sources.length - visibleSourcesLimit);

  const activeCount = useMemo(
    () => sources.filter((source) => source.enabled).length,
    [sources]
  );
  const errorCount = useMemo(
    () => sources.filter((source) => Boolean(source.lastError)).length,
    [sources]
  );

  const reloadSources = async () => {
    const res = await newsService.fetchNewsSources();
    setSources(res.sources);
  };

  const { busySourceId, handleToggleEnabled, handleUpdate, handleDelete } = useSourceRowMutations({
    reloadSources,
    onChanged,
    setEditingSourceId,
    toast,
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createLink.value.trim()) return;

    setIsCreating(true);
    setFormError(null);
    try {
      const hadPreview = Boolean(createLink.preview);
      // Reuse the shown preview; otherwise detect the feed now so name, domain and Topic suggestion come from it
      const preview = createLink.preview ?? (await createLink.detect());
      if (!preview) return;
      const effectiveTier2 =
        !hadPreview && !isCreateTopicTouchedRef.current
          ? { ...createTier2, defaultTopicSlug: preview.recommendedTopicSlug ?? "" }
          : createTier2;
      const { source } = await newsService.createNewsSource(
        buildCreateSourcePayload(createName, preview, createSchedule, effectiveTier2)
      );
      createLink.reset();
      setCreateName("");
      setCreateSchedule(DEFAULT_FETCH_SCHEDULE);
      setCreateTier2({ allowExternalLinks: false, defaultTopicSlug: "" });
      isCreateTopicTouchedRef.current = false;
      await reloadSources();
      onChanged();
      setActiveTab("list");
      toast(`Đã thêm nguồn "${source.name}" (${formatFeedUrl(source.feedUrl)})`, "success");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Không thể thêm nguồn RSS.");
    } finally {
      setIsCreating(false);
    }
  };

  const handleExportOpml = async () => {
    try {
      const xml = await newsService.exportNewsSourcesOpml();
      downloadOpmlXmlFile(xml);
    } catch (error) {
      toast(error instanceof Error ? error.message : "Không thể xuất OPML.", "error");
    }
  };

  const handleImportOpmlFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setIsImportingOpml(true);
    try {
      const summary = await newsService.importNewsSourcesOpml(await file.text());
      await reloadSources();
      onChanged();
      const notice = formatOpmlImportToast(summary);
      toast(notice.message, notice.level);
    } catch (error) {
      toast(error instanceof Error ? error.message : "Không thể nhập OPML.", "error");
    } finally {
      setIsImportingOpml(false);
    }
  };

  const handleSync = async (sourceId?: string) => {
    if (isSyncingAll || syncingSourceId) return;
    if (sourceId) {
      setSyncingSourceId(sourceId);
    } else {
      setIsSyncingAll(true);
    }
    setLastSyncSummary(null);
    try {
      const summary = await newsService.triggerNewsCronSync(
        sourceId ? { sourceId } : {}
      );
      setLastSyncSummary(summary);
      await reloadSources();
      onChanged();
      refreshOpenHistories(sourceId);
      const isDiscoveryOnly =
        summary.totalQueued === 0 &&
        summary.results.length > 0 &&
        summary.results.every((r) => !r.error) &&
        sources.some(
          (s) =>
            (!sourceId || s.id === sourceId) &&
            s.enabled &&
            isDiscoverySourceType(s.sourceType)
        );
      toast(
        isDiscoveryOnly
          ? "Đã giao Worker dò danh sách video TikTok mới (tin mới sẽ hiện trong ít giây)"
          : `Đã quét ${summary.sourcesProcessed} nguồn: +${summary.totalQueued} bài vào Chờ xử lý`,
        "success"
      );
    } catch (error) {
      toast(
        error instanceof Error ? error.message : "Không thể quét nguồn RSS.",
        "error"
      );
    } finally {
      setSyncingSourceId(null);
      setIsSyncingAll(false);
    }
  };

  const isBusyAction = Boolean(isCreating || isSyncingAll || busySourceId || syncingSourceId);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      side="right"
      swipeToClose={!isBusyAction}
      label="Quản lý nguồn RSS & Cron"
      className="roadmap-theme touch-pan-y sm:max-w-xl"
    >
      {/* Header + Option 2 Tab Switcher */}
      <div className="shrink-0 space-y-3 border-b border-border bg-card px-4 pt-[max(0.875rem,env(safe-area-inset-top))] pb-3 sm:px-5 sm:pt-4">
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-[var(--editorial-accent-soft)] text-[var(--editorial-accent)]">
              <Rss className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className={cn(ROADMAP_MODAL_TITLE_CLASS, "truncate")}>
                Nguồn RSS &amp; Cron{" "}
                <span className="font-sans text-sm font-normal tabular-nums text-muted-foreground">
                  ({sources.length})
                </span>
              </h2>
              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground [overflow-wrap:anywhere]">
                <Clock className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Tự động: {NEWS_CRON_SCHEDULE.label}</span>
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            title="Đóng (Esc)"
            aria-label="Đóng quản lý nguồn"
            className="shrink-0 text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <X className="size-4" aria-hidden="true" />
          </Button>
        </div>

        <div
          role="tablist"
          aria-label="Chế độ Nguồn RSS"
          className="grid grid-cols-2 gap-1 rounded-full border border-border bg-muted/70 p-1"
        >
          <Button
            type="button"
            role="tab"
            variant="ghost"
            size="sm"
            aria-selected={activeTab === "list"}
            onClick={() => setActiveTab("list")}
            className={cn(
              "h-8 w-full justify-center rounded-full px-3 text-xs sm:text-sm transition-[background-color,color,box-shadow] duration-150 cursor-pointer",
              activeTab === "list"
                ? "bg-primary font-medium text-primary-foreground shadow-xs hover:bg-primary/95 hover:text-primary-foreground"
                : "font-normal text-muted-foreground hover:bg-card/60 hover:text-foreground"
            )}
          >
            Danh sách ({sources.length})
          </Button>
          <Button
            type="button"
            role="tab"
            variant="ghost"
            size="sm"
            aria-selected={activeTab === "add"}
            onClick={() => setActiveTab("add")}
            className={cn(
              "h-8 w-full justify-center gap-1 rounded-full px-3 text-xs sm:text-sm transition-[background-color,color,box-shadow] duration-150 cursor-pointer",
              activeTab === "add"
                ? "bg-primary font-medium text-primary-foreground shadow-xs hover:bg-primary/95 hover:text-primary-foreground"
                : "font-normal text-muted-foreground hover:bg-card/60 hover:text-foreground"
            )}
          >
            <Plus className="size-3.5" aria-hidden="true" />
            <span>Thêm mới</span>
          </Button>
        </div>
      </div>

      {/* Body */}
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain [scrollbar-gutter:stable] px-4 py-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-5 sm:py-5">
        {activeTab === "list" && (
          <>
            {/* Status Metrics + Global Scan Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border bg-muted/30 px-3.5 py-2.5">
              <SourcesStatsSummary
                totalCount={sources.length}
                activeCount={activeCount}
                errorCount={errorCount}
              />

              <SourcesListToolbarActions
                hasSources={sources.length > 0}
                isImportingOpml={isImportingOpml}
                isSyncingAll={isSyncingAll}
                hasSyncingSource={Boolean(syncingSourceId)}
                opmlInputRef={opmlInputRef}
                onImportOpml={(e) => void handleImportOpmlFile(e)}
                onExportOpml={() => void handleExportOpml()}
                onSyncAll={() => void handleSync()}
              />
            </div>

            {lastSyncSummary && <LastSyncBanner summary={lastSyncSummary} />}

            {sources.length === 0 ? (
              <div className="space-y-3 rounded-xl border border-dashed border-border bg-muted/20 px-4 py-10 text-center text-sm leading-relaxed text-muted-foreground">
                <p>Chưa có nguồn RSS nào. Thêm một feed để cron tự lấy bài định kỳ vào Chờ xử lý.</p>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setActiveTab("add")}
                  className="h-8 gap-1.5 px-3 text-xs font-medium cursor-pointer"
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  <span>Thêm nguồn mới</span>
                </Button>
              </div>
            ) : (
              <div className="space-y-3">
                {visibleSources.map((source) => {
                  const isBusy =
                    busySourceId === source.id || syncingSourceId === source.id || isSyncingAll;
                  return (
                    <SourceCard
                      key={source.id}
                      source={source}
                      topics={topics}
                      isBusy={isBusy}
                      isEditing={editingSourceId === source.id}
                      isSavingEdit={busySourceId === source.id}
                      history={historyBySourceId[source.id]}
                      onStartEdit={() => setEditingSourceId(source.id)}
                      onCancelEdit={() => setEditingSourceId(null)}
                      onSaveEdit={(patch) => void handleUpdate(source, patch)}
                      onSync={() => void handleSync(source.id)}
                      onToggleHistory={() => toggleScanHistory(source.id)}
                      onCloseHistory={() => closeScanHistory(source.id)}
                      onToggleEnabled={() => void handleToggleEnabled(source)}
                      onDelete={() => void handleDelete(source)}
                    />
                  );
                })}

                {sources.length > SOURCES_INITIAL_COUNT && (
                  <div className="pt-1">
                    {remainingSourcesCount > 0 ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setVisibleSourcesCount((prev) =>
                            Math.min(prev + SOURCES_STEP, sources.length)
                          )
                        }
                        className="w-full cursor-pointer text-xs"
                      >
                        Xem thêm ({Math.min(remainingSourcesCount, SOURCES_STEP)}/
                        {remainingSourcesCount} nguồn)
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setVisibleSourcesCount(SOURCES_INITIAL_COUNT)}
                        className="w-full cursor-pointer text-xs text-muted-foreground hover:text-foreground"
                      >
                        Thu gọn
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {activeTab === "add" && (
          <div className="space-y-4">
            <TechstackSourceSuggestions
              detectedTech={detectedTech}
              existingSources={sources}
              onAdded={() => {
                void reloadSources();
                onChanged();
              }}
            />
            {sources.length === 0 && (
              <p className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-3 text-center text-xs leading-relaxed text-muted-foreground">
                Chưa có nguồn RSS nào. Thêm một feed bên dưới để cron tự lấy bài định kỳ vào Chờ
                xử lý.
              </p>
            )}

            <form
              onSubmit={handleCreate}
              className="space-y-4 rounded-2xl border border-border bg-muted/30 p-4"
            >
              <h3 className="text-sm font-semibold text-foreground">Thêm nguồn RSS / Atom mới</h3>

              <FeedLinkField link={createLink} disabled={isCreating} />

              <div className="space-y-1.5">
                <RoadmapFieldLabel htmlFor={createNameId}>Tên nguồn (tuỳ chọn)</RoadmapFieldLabel>
                <input
                  id={createNameId}
                  type="text"
                  maxLength={120}
                  disabled={isCreating}
                  value={createName}
                  onChange={(e) => setCreateName(e.target.value)}
                  placeholder={createLink.preview?.feedTitle || "Tự lấy theo tên feed"}
                  className={cn(ROADMAP_INPUT_CLASS, "text-base sm:text-sm")}
                />
              </div>

              <SourceTopicSelectField
                value={createTier2.defaultTopicSlug}
                topics={topics}
                suggestedTopics={createSuggestedTopics}
                onChange={(defaultTopicSlug) => {
                  isCreateTopicTouchedRef.current = true;
                  setCreateTier2((prev) => ({ ...prev, defaultTopicSlug }));
                }}
                disabled={isCreating}
              />

              <FetchScheduleFields
                value={createSchedule}
                onChange={setCreateSchedule}
                disabled={isCreating}
              />

              <SourceTier2OptionFields
                value={createTier2}
                onChange={setCreateTier2}
                isTikTokProfile={isDiscoverySourceType(createLink.preview?.sourceType)}
                showAutoDeepSummarize={createLink.preview?.sourceType === "tiktok_profile"}
                disabled={isCreating}
              />

              <div className="flex justify-end gap-2 pt-1">
                {sources.length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={isCreating}
                    onClick={() => setActiveTab("list")}
                    className="h-9 px-3 text-sm font-normal text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    Quay lại
                  </Button>
                )}
                <Button
                  type="submit"
                  disabled={isCreating || createLink.isPreviewing || !createLink.value.trim()}
                  className="h-9 shrink-0 gap-1.5 px-3.5 text-sm font-medium cursor-pointer"
                >
                  {isCreating ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Plus className="size-3.5" aria-hidden="true" />
                  )}
                  <span>Thêm nguồn</span>
                </Button>
              </div>

              <RoadmapFormError
                id={createErrorId}
                message={formError ?? ""}
                className="[overflow-wrap:anywhere]"
              />
            </form>
          </div>
        )}
      </div>
    </Sheet>
  );
}
