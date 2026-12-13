"use client";

import React, { useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  ArrowRight,
  Copy,
  LayoutGrid,
  List,
  Loader2,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { NewsItemDto } from "@/lib/news/schemas";
import type { MatchLessonsResponseDto } from "@/lib/provenance/relations";
import { MAX_BATCH_SOURCES } from "@/lib/provenance/schemas";
import type { MixedTopicsWarning } from "@/lib/provenance/statement-dedupe";
import { formatFriendlyTime } from "@/lib/roadmap/date-utils";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import type { ClusterGroupCard, TopicClusterPill } from "./types";

export function ProcessErrorBanner({
  message,
  onDismiss,
}: {
  message: string | null;
  onDismiss: () => void;
}) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="flex shrink-0 items-start gap-2.5 border-b border-destructive/20 bg-destructive/10 px-4 py-2.5 text-destructive sm:px-5"
    >
      <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1 text-xs font-medium leading-relaxed [overflow-wrap:anywhere]">
        {message}
      </p>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        onClick={onDismiss}
        aria-label="Đóng thông báo lỗi"
        className="size-6 shrink-0 rounded-full text-destructive/80 hover:bg-destructive/15 hover:text-destructive cursor-pointer"
      >
        <X className="size-3.5" aria-hidden="true" />
      </Button>
    </div>
  );
}

function renderAbotSuggestionBadge(
  match: MatchLessonsResponseDto | undefined,
  tags: string[] = []
) {
  if (!match) return null;
  const topCandidate = match.matches[0];
  const formattedTags = tags
    .slice(0, 2)
    .map((t) => "#" + t)
    .join(" ");
  const tagHint = formattedTags ? ` · ${formattedTags}` : "";
  const confidenceHint =
    typeof match.confidence === "number" && match.confidence > 0
      ? ` · ${Math.round(match.confidence * 100)}%`
      : "";
  if (topCandidate?.versionUpdateHint || match.recommendedAction === "append_update") {
    return (
      <span className="mt-1 inline-flex items-center rounded-full bg-[var(--status-learning-bg)] px-2 py-0.5 text-xs font-medium text-[var(--status-learning)]">
        Cập nhật: {topCandidate?.title ?? match.suggestedTopicTitle ?? "Lesson"}
        {tagHint}
      </span>
    );
  }
  if (topCandidate?.duplicateWarning || match.recommendedAction === "append_existing") {
    return (
      <span className="mt-1 inline-flex items-center rounded-full bg-[var(--status-learning-bg)] px-2 py-0.5 text-xs font-medium text-[var(--status-learning)]">
        Nối trùng: {topCandidate?.title ?? match.suggestedTopicTitle ?? "Lesson"}
        {tagHint}
      </span>
    );
  }
  if (match.suggestedTopicSlug) {
    const label = [
      match.suggestedTopicTitle || match.suggestedTopicSlug,
      match.suggestedSection,
    ]
      .filter(Boolean)
      .join(" › ");
    return (
      <span className="mt-1 inline-flex items-center rounded-full bg-[var(--editorial-accent-soft)] px-2 py-0.5 text-xs font-medium text-[var(--editorial-accent)]">
        → {label}
        {confidenceHint}
        {tagHint}
      </span>
    );
  }
  if (match.suggestedNewGroup) {
    const group = match.suggestedNewGroup;
    const prefix = group.kind === "new_section" ? "Section mới" : "Topic mới";
    return (
      <span className="mt-1 inline-flex items-center rounded-full bg-[var(--status-target-bg)] px-2 py-0.5 text-xs font-medium text-[var(--status-target)]">
        {prefix}: {group.groupLabel}
        {tagHint}
      </span>
    );
  }
  return (
    <span className="mt-1 inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
      Tham khảo / Ngoài K-Hub{tagHint}
    </span>
  );
}

function getClusterPillClass(cluster: TopicClusterPill): string {
  if (cluster.isReferenceOnly) {
    return "border border-border bg-muted text-muted-foreground";
  }
  if (cluster.isNewGroup) {
    return "border border-dashed border-[var(--status-target-border)] bg-[var(--status-target-bg)] text-[var(--status-target)]";
  }
  return "bg-[var(--editorial-accent-soft)] text-[var(--editorial-accent)]";
}

export interface ShortlistToolbarProps {
  savedCount: number;
  processedCount: number;
  allSelected: boolean;
  isMatching: boolean;
  hasClusters: boolean;
  hasStaleMatches?: boolean;
  viewMode: "clusters" | "flat";
  clusterPills: TopicClusterPill[];
  mixedTopicsWarning: MixedTopicsWarning;
  onSuggest: () => void;
  onToggleAll: () => void;
  onSelectCluster: (ids: string[]) => void;
  onToggleViewMode: () => void;
}

export function ShortlistToolbar({
  savedCount,
  processedCount,
  allSelected,
  isMatching,
  hasClusters,
  hasStaleMatches = false,
  viewMode,
  clusterPills,
  mixedTopicsWarning,
  onSuggest,
  onToggleAll,
  onSelectCluster,
  onToggleViewMode,
}: ShortlistToolbarProps) {
  const totalInSession = savedCount + processedCount;
  const progressPct = totalInSession > 0 ? Math.round((processedCount / totalInSession) * 100) : 0;

  return (
    <div className="shrink-0 space-y-2 border-b border-border bg-muted/40 px-4 py-2.5 sm:px-5">
      {processedCount > 0 && (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
            <span>Tiến độ phiên: đã xử lý {processedCount}/{totalInSession} bài</span>
            <span>{progressPct}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-[var(--editorial-accent)] transition-[width] duration-200"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isMatching || savedCount === 0}
          onClick={onSuggest}
          className="h-8 gap-1.5 rounded-full border-[var(--editorial-accent)]/30 bg-card px-3 text-xs font-medium text-[var(--editorial-accent)] hover:bg-[var(--editorial-accent-soft)] cursor-pointer"
        >
          {isMatching ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Sparkles className="size-3.5" aria-hidden="true" />
          )}
          <span>{isMatching ? "Cbot đang gom..." : "Cbot gợi ý nhóm"}</span>
        </Button>

        <div className="flex items-center gap-1">
          {hasClusters && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={onToggleViewMode}
              aria-label={viewMode === "clusters" ? "Xem danh sách phẳng" : "Xem theo cụm đề xuất"}
              className="h-8 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
            >
              {viewMode === "clusters" ? (
                <List className="size-3.5" aria-hidden="true" />
              ) : (
                <LayoutGrid className="size-3.5" aria-hidden="true" />
              )}
              <span>{viewMode === "clusters" ? "Phẳng" : "Cụm"}</span>
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={savedCount === 0}
            onClick={onToggleAll}
            className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
          >
            {allSelected ? "Bỏ chọn hết" : `Chọn hết (${savedCount})`}
          </Button>
        </div>
      </div>

      {hasStaleMatches && !isMatching && (
        <p className="text-xs text-[var(--status-learning)]">
          K-Hub vừa cập nhật Lesson mới — bấm &quot;Cbot gợi ý nhóm&quot; để làm mới cụm.
        </p>
      )}

      {clusterPills.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {clusterPills.map((cluster) => (
            <Button
              key={cluster.slug}
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => onSelectCluster(cluster.itemIds)}
              className={cn(
                "h-7 shrink-0 rounded-full px-2.5 text-xs font-medium hover:opacity-85 cursor-pointer",
                getClusterPillClass(cluster)
              )}
            >
              + {cluster.title} ({cluster.itemIds.length})
            </Button>
          ))}
        </div>
      )}

      {mixedTopicsWarning.isMixed && (
        <div className="flex items-start gap-2 rounded-xl border border-[var(--status-learning-border)] bg-[var(--status-learning-bg)] px-3 py-2 text-xs text-foreground">
          <AlertTriangle
            className="mt-0.5 size-3.5 shrink-0 text-[var(--status-learning)]"
            aria-hidden="true"
          />
          <span>
            Đang chọn trộn nhiều Topic ({mixedTopicsWarning.topics.map((t) => `${t.title} (${t.count})`).join(", ")}). Cân nhắc xử lý từng cụm đề xuất riêng.
          </span>
        </div>
      )}
    </div>
  );
}

function ShortlistItemRow({
  item,
  isChecked,
  match,
  isConfirmDel,
  isDeletingRow,
  anyDeleting,
  onToggleItem,
  onConfirmDelete,
  onDeleteRow,
}: {
  item: NewsItemDto;
  isChecked: boolean;
  match: MatchLessonsResponseDto | undefined;
  isConfirmDel: boolean;
  isDeletingRow: boolean;
  anyDeleting: boolean;
  onToggleItem: (id: string) => void;
  onConfirmDelete: (id: string) => void;
  onDeleteRow: (item: NewsItemDto) => void;
}) {
  const isNotReady = item.ingestStatus !== "ready";
  return (
    <div
      className={cn(
        "flex items-start gap-2.5 px-4 py-3 transition-colors sm:px-5",
        isChecked ? "bg-[var(--editorial-accent-soft)]" : "bg-card"
      )}
    >
      <label className="flex min-w-0 flex-1 items-start gap-3 cursor-pointer">
        <input
          type="checkbox"
          checked={isChecked}
          onChange={() => onToggleItem(item.id)}
          aria-label={`Chọn ${item.title}`}
          className="mt-1 size-5 shrink-0 rounded border-input accent-[var(--editorial-accent)] cursor-pointer"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <span className="truncate">{item.domain}</span>
            <span>· {formatFriendlyTime(item.publishedAt ?? item.createdAt)}</span>
            {isNotReady && (
              <span className="rounded-full bg-[var(--status-learning-bg)] px-2 py-0.5 text-xs font-medium text-[var(--status-learning)]">
                Chưa tóm tắt xong
              </span>
            )}
            {Boolean(item.summaryMeta?.ideStage) && (
              <span className="rounded-full bg-[var(--editorial-accent-soft)] px-2 py-0.5 text-xs font-medium text-[var(--editorial-accent)]">
                Chờ IDE
              </span>
            )}
          </div>
          <p className="mt-0.5 line-clamp-2 text-sm font-medium leading-snug text-foreground [overflow-wrap:anywhere]">
            {item.title}
          </p>
          {renderAbotSuggestionBadge(match, item.tags)}
        </div>
      </label>

      {isConfirmDel ? (
        <Button
          type="button"
          variant="destructive"
          size="xs"
          disabled={isDeletingRow}
          onClick={() => onDeleteRow(item)}
          className="h-8 shrink-0 rounded-full bg-destructive px-2.5 text-xs font-semibold text-destructive-foreground hover:bg-destructive/90 hover:text-destructive-foreground cursor-pointer"
        >
          {isDeletingRow ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          ) : (
            "Xoá?"
          )}
        </Button>
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={anyDeleting}
          onClick={() => onConfirmDelete(item.id)}
          aria-label={`Xoá ${item.title}`}
          className="shrink-0 rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive cursor-pointer"
        >
          <Trash2 className="size-4" aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}

export interface ShortlistClusterStepProps {
  savedItems: NewsItemDto[];
  clusterCards: ClusterGroupCard[];
  showClusterCards: boolean;
  validSelectedIds: string[];
  matchByItemId: Record<string, MatchLessonsResponseDto>;
  confirmDeleteId: string | null;
  deletingRowId: string | null;
  onToggleItem: (id: string) => void;
  onConfirmDelete: (id: string) => void;
  onDeleteRow: (item: NewsItemDto) => void;
  onCopyClusterCommand: (itemIds: string[]) => void;
  onProcessCluster: (itemIds: string[]) => void;
  onArchiveCluster: (itemIds: string[]) => void;
}

export function ShortlistClusterStep({
  savedItems,
  clusterCards,
  showClusterCards,
  validSelectedIds,
  matchByItemId,
  confirmDeleteId,
  deletingRowId,
  onToggleItem,
  onConfirmDelete,
  onDeleteRow,
  onCopyClusterCommand,
  onProcessCluster,
  onArchiveCluster,
}: ShortlistClusterStepProps) {
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});

  if (savedItems.length === 0) {
    return (
      <div className="px-4 py-12 text-center text-sm text-muted-foreground">
        Không còn bài nào trong Đã lưu.
      </div>
    );
  }

  if (!showClusterCards || clusterCards.length === 0) {
    return (
      <div className="divide-y divide-border">
        {savedItems.map((item) => (
          <ShortlistItemRow
            key={item.id}
            item={item}
            isChecked={validSelectedIds.includes(item.id)}
            match={matchByItemId[item.id]}
            isConfirmDel={confirmDeleteId === item.id}
            isDeletingRow={deletingRowId === item.id}
            anyDeleting={Boolean(deletingRowId)}
            onToggleItem={onToggleItem}
            onConfirmDelete={onConfirmDelete}
            onDeleteRow={onDeleteRow}
          />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-3 px-4 py-3 sm:px-5">
      {clusterCards.map((card) => {
        const isExpanded = expandedCards[card.slug] ?? true;
        const readySlice = card.readyIds.slice(0, MAX_BATCH_SOURCES);
        return (
          <section
            key={card.slug}
            className="overflow-hidden rounded-2xl border border-border bg-card"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-3.5 py-2.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-expanded={isExpanded}
                onClick={() =>
                  setExpandedCards((prev) => ({ ...prev, [card.slug]: !isExpanded }))
                }
                className="h-auto min-w-0 flex-1 flex-col items-start gap-0.5 rounded-lg p-1 text-left cursor-pointer"
              >
                <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <span className="truncate">{card.title}</span>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">
                    {card.items.length}
                  </span>
                </span>
                <span className="text-xs font-normal text-muted-foreground">{card.subtitle}</span>
              </Button>

              {card.isReferenceOnly ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={Boolean(deletingRowId)}
                  onClick={() => onArchiveCluster(card.itemIds)}
                  className="h-8 shrink-0 gap-1.5 rounded-full px-3 text-xs font-semibold cursor-pointer"
                >
                  <Archive className="size-3.5" aria-hidden="true" />
                  <span>Lưu trữ tất cả ({card.items.length})</span>
                </Button>
              ) : (
                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={readySlice.length === 0 || Boolean(deletingRowId)}
                    onClick={() => onCopyClusterCommand(readySlice)}
                    className="h-8 shrink-0 gap-1.5 rounded-full border-[var(--editorial-accent)]/40 bg-[var(--editorial-accent-soft)] px-3 text-xs font-semibold text-[var(--editorial-accent)] hover:opacity-90 cursor-pointer"
                  >
                    <Copy className="size-3.5" aria-hidden="true" />
                    <span>Chép lệnh cgent</span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={readySlice.length === 0 || Boolean(deletingRowId)}
                    onClick={() => onProcessCluster(readySlice)}
                    className="h-8 shrink-0 gap-1 rounded-full px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <span>Nối thô</span>
                    <ArrowRight className="size-3.5" aria-hidden="true" />
                  </Button>
                </div>
              )}
            </div>

            {isExpanded && (
              <div className="divide-y divide-border">
                {card.items.map((item) => (
                  <ShortlistItemRow
                    key={item.id}
                    item={item}
                    isChecked={validSelectedIds.includes(item.id)}
                    match={matchByItemId[item.id]}
                    isConfirmDel={confirmDeleteId === item.id}
                    isDeletingRow={deletingRowId === item.id}
                    anyDeleting={Boolean(deletingRowId)}
                    onToggleItem={onToggleItem}
                    onConfirmDelete={onConfirmDelete}
                    onDeleteRow={onDeleteRow}
                  />
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
