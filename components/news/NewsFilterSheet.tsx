"use client";

import React, { useMemo, useState } from "react";
import { ArrowUpDown, ChevronDown, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { NEWS_CONTENT_TYPE_TAGS } from "@/lib/news/content-type";
import type {
  IngestStatus,
  NewsContentTypeTag,
  NewsFeedResponseDto,
  NewsFeedSort,
  NewsOrigin,
  NewsSourceDto,
  NewsTopicOptionDto,
  ReadState,
  SignalLevel,
} from "@/lib/news/schemas";
import {
  INGEST_STATUS_FILTER_OPTIONS,
  ORIGIN_OPTIONS,
  SIGNAL_LEVEL_FILTER_OPTIONS,
  SORT_LABELS,
} from "./news-feed-constants";

function FilterChipButton({
  isSelected,
  onClick,
  children,
}: {
  isSelected: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      type="button"
      size="xs"
      variant={isSelected ? "default" : "outline"}
      onClick={onClick}
      className="h-7 shrink-0 rounded-full px-2.5 text-xs cursor-pointer"
    >
      {children}
    </Button>
  );
}

export interface SourceTopicFilterOption {
  slug: string;
  title: string;
  sourceCount: number;
  itemCount?: number;
}

export function buildSourceTopicFilterOptions(
  sources: NewsSourceDto[],
  topics: NewsTopicOptionDto[] = [],
  activeTopicSlug?: string,
  topicCounts?: Record<string, number>
): SourceTopicFilterOption[] {
  const countBySlug = new Map<string, number>();
  for (const src of sources) {
    const slug = src.defaultTopicSlug?.trim().toLowerCase();
    if (!slug) continue;
    countBySlug.set(slug, (countBySlug.get(slug) ?? 0) + 1);
  }
  const active = activeTopicSlug?.trim().toLowerCase() ?? "";
  if (active && !countBySlug.has(active)) {
    countBySlug.set(active, 0);
  }
  const titleBySlug = new Map(topics.map((topic) => [topic.slug.toLowerCase(), topic.title]));
  const options: SourceTopicFilterOption[] = [];
  for (const [slug, sourceCount] of countBySlug.entries()) {
    options.push({
      slug,
      title: titleBySlug.get(slug) ?? `#${slug}`,
      sourceCount,
      ...(topicCounts !== undefined ? { itemCount: topicCounts[slug] ?? 0 } : {}),
    });
  }
  return options;
}

function TopicFilterSection({
  options,
  activeSlug,
  onSelect,
}: {
  options: SourceTopicFilterOption[];
  activeSlug: string;
  onSelect?: (slug: string) => void;
}) {
  if (options.length === 0 || !onSelect) return null;
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-muted-foreground">Theo Topic nguồn</p>
      <div className="flex flex-wrap gap-2 sm:gap-1.5">
        {options.map((opt) => (
          <FilterChipButton
            key={opt.slug}
            isSelected={activeSlug === opt.slug}
            onClick={() => onSelect(opt.slug)}
          >
            <span className="max-w-44 truncate">{opt.title}</span>
            {typeof opt.itemCount === "number" ? (
              <span className="tabular-nums opacity-75">{opt.itemCount}</span>
            ) : (
              opt.sourceCount > 0 && (
                <span className="tabular-nums opacity-70">{opt.sourceCount}</span>
              )
            )}
          </FilterChipButton>
        ))}
      </div>
    </div>
  );
}

const TAG_INITIAL_COUNT = 6;
const TAG_STEP_COUNT = 5;

interface NewsFilterSheetProps {
  open: boolean;
  activeFilterCount: number;
  origin: string;
  validReadState: ReadState | undefined;
  sort: NewsFeedSort;
  validContentType: NewsContentTypeTag | undefined;
  validSignalLevel?: SignalLevel;
  sourceId: string;
  sources: NewsSourceDto[];
  topicSlug?: string;
  topics?: NewsTopicOptionDto[];
  topicCounts?: Record<string, number>;
  validIngestStatus: IngestStatus | undefined;
  tag: string;
  tags: NewsFeedResponseDto["tags"];
  onClose: () => void;
  onSelectOrigin: (next: "" | NewsOrigin) => void;
  onToggleUnreadFilter: () => void;
  onCycleSort: () => void;
  onSelectContentType: (ct: string) => void;
  onSelectSignalLevel?: (level: SignalLevel) => void;
  onSelectSourceId: (sourceId: string) => void;
  onSelectTopicSlug?: (topicSlug: string) => void;
  onSelectIngestStatus: (status: IngestStatus) => void;
  onSelectTag: (tag: string) => void;
  onClearFilters: () => void;
}

export function NewsFilterSheet({
  open,
  activeFilterCount,
  origin,
  validReadState,
  sort,
  validContentType,
  validSignalLevel,
  sourceId,
  sources,
  topicSlug = "",
  topics = [],
  topicCounts,
  validIngestStatus,
  tag,
  tags,
  onClose,
  onSelectOrigin,
  onToggleUnreadFilter,
  onCycleSort,
  onSelectContentType,
  onSelectSignalLevel,
  onSelectSourceId,
  onSelectTopicSlug,
  onSelectIngestStatus,
  onSelectTag,
  onClearFilters,
}: NewsFilterSheetProps) {
  const [tagLimit, setTagLimit] = useState(TAG_INITIAL_COUNT);
  const topicOptions = useMemo(
    () => buildSourceTopicFilterOptions(sources, topics, topicSlug, topicCounts),
    [sources, topicCounts, topicSlug, topics]
  );
  const visibleTags = useMemo(() => {
    const sliced = tags.slice(0, tagLimit);
    if (tag && !sliced.some((item) => item.tag === tag)) {
      const selected = tags.find((item) => item.tag === tag);
      if (selected) return [selected, ...sliced];
    }
    return sliced;
  }, [tag, tagLimit, tags]);
  const remainingTags = Math.max(0, tags.length - visibleTags.length);

  return (
    <Sheet open={open} onClose={onClose} side="bottom" label="Bộ lọc tin" className="roadmap-theme">
      <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-foreground">Bộ lọc tin</h2>
          {activeFilterCount > 0 && (
            <span className="rounded-full bg-[var(--status-learning-bg)] px-2 py-0.5 text-xs font-medium tabular-nums text-[var(--status-learning)]">
              {activeFilterCount}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {activeFilterCount > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={onClearFilters}
              className="gap-1 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="size-3.5" aria-hidden="true" />
              <span>Xoá lọc</span>
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label="Đóng bộ lọc"
            className="text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <X className="size-4" aria-hidden="true" />
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">Nguồn &amp; Trạng thái</p>
          <div className="flex flex-wrap items-center gap-2 sm:gap-1.5">
            {ORIGIN_OPTIONS.map((opt) => (
              <FilterChipButton
                key={opt.label}
                isSelected={origin === opt.value}
                onClick={() => onSelectOrigin(opt.value)}
              >
                {opt.label}
              </FilterChipButton>
            ))}
            <FilterChipButton
              isSelected={validReadState === "unread"}
              onClick={onToggleUnreadFilter}
            >
              Chưa đọc
            </FilterChipButton>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={onCycleSort}
              className="ml-auto gap-1 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <ArrowUpDown className="size-3.5" aria-hidden="true" />
              <span>{SORT_LABELS[sort]}</span>
            </Button>
          </div>
        </div>

        {onSelectSignalLevel && (
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">Mức tín hiệu</p>
            <div className="flex flex-wrap gap-2 sm:gap-1.5">
              {SIGNAL_LEVEL_FILTER_OPTIONS.map((sig) => (
                <FilterChipButton
                  key={sig.value}
                  isSelected={validSignalLevel === sig.value}
                  onClick={() => onSelectSignalLevel(sig.value)}
                >
                  {sig.label}
                </FilterChipButton>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">Trạng thái trích xuất</p>
          <div className="flex flex-wrap gap-2 sm:gap-1.5">
            {INGEST_STATUS_FILTER_OPTIONS.map((st) => (
              <FilterChipButton
                key={st.value}
                isSelected={validIngestStatus === st.value}
                onClick={() => onSelectIngestStatus(st.value)}
              >
                {st.label}
              </FilterChipButton>
            ))}
          </div>
        </div>

        <TopicFilterSection
          options={topicOptions}
          activeSlug={topicSlug.trim().toLowerCase()}
          onSelect={onSelectTopicSlug}
        />

        {sources.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">Theo nguồn RSS</p>
            <div className="flex flex-wrap gap-2 sm:gap-1.5">
              {sources.slice(0, 12).map((src) => (
                <FilterChipButton
                  key={src.id}
                  isSelected={sourceId === src.id}
                  onClick={() => onSelectSourceId(src.id)}
                >
                  <span className="max-w-44 truncate">{src.name}</span>
                </FilterChipButton>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">Loại nội dung</p>
          <div className="flex flex-wrap gap-2 sm:gap-1.5">
            {NEWS_CONTENT_TYPE_TAGS.map((ct) => (
              <FilterChipButton
                key={ct.tag}
                isSelected={validContentType === ct.tag}
                onClick={() => onSelectContentType(ct.tag)}
              >
                {ct.label}
              </FilterChipButton>
            ))}
          </div>
        </div>

        {tags.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">Tags</p>
            <div className="flex flex-wrap gap-2 sm:gap-1.5">
              {visibleTags.map((item) => (
                <FilterChipButton
                  key={item.tag}
                  isSelected={tag === item.tag}
                  onClick={() => onSelectTag(item.tag)}
                >
                  <span>#{item.tag}</span>
                  <span className="tabular-nums opacity-70">{item.count}</span>
                </FilterChipButton>
              ))}
            </div>
            {tags.length > TAG_INITIAL_COUNT && (
              <div className="flex items-center gap-2 pt-0.5">
                {remainingTags > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => setTagLimit((n) => n + TAG_STEP_COUNT)}
                    className="gap-1 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <ChevronDown className="size-3.5" aria-hidden="true" />
                    <span>Xem thêm ({remainingTags})</span>
                  </Button>
                )}
                {tagLimit > TAG_INITIAL_COUNT && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => setTagLimit(TAG_INITIAL_COUNT)}
                    className="text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    Thu gọn
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </Sheet>
  );
}
