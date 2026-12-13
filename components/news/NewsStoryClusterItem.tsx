"use client";

import React, { useState } from "react";
import { ChevronDown, ChevronUp, Layers, X } from "lucide-react";
import type { NewsItemDto } from "@/lib/news/schemas";
import { matchNewsItemToOwnerTech } from "@/lib/news/techstack-watch";
import { Button } from "@/components/ui/button";
import { NewsCard, type NewsCardTopicBadge } from "./NewsCard";
import type { NewsStoryCluster } from "./news-story-clusters";

interface NewsStoryClusterItemProps {
  cluster: NewsStoryCluster;
  isPanelVisible: boolean;
  selectedItemId: string | undefined;
  freshCardIds: Set<string>;
  readyCardIds: Set<string>;
  selectionMode: boolean;
  checkedIds: Set<string>;
  topicBadgeBySourceId?: ReadonlyMap<string, NewsCardTopicBadge>;
  detectedTech?: readonly string[];
  onToggleSelect?: (itemId: string) => void;
  onQuickSave?: (item: NewsItemDto) => void;
  onQuickDismiss?: (item: NewsItemDto) => void;
  onSelect: (item: NewsItemDto) => void;
  onDismissRelated?: (relatedItems: NewsItemDto[]) => void;
}

export function NewsStoryClusterItem({
  cluster,
  isPanelVisible,
  selectedItemId,
  freshCardIds,
  readyCardIds,
  selectionMode,
  checkedIds,
  topicBadgeBySourceId,
  detectedTech = [],
  onToggleSelect,
  onQuickSave,
  onQuickDismiss,
  onSelect,
  onDismissRelated,
}: NewsStoryClusterItemProps) {
  const [isExpanded, setIsExpanded] = useState(false);

  const renderCard = (cardItem: NewsItemDto) => (
    <NewsCard
      key={cardItem.id}
      item={cardItem}
      isSelected={isPanelVisible && selectedItemId === cardItem.id}
      isFresh={freshCardIds.has(cardItem.id)}
      justReady={readyCardIds.has(cardItem.id)}
      selectionMode={selectionMode}
      isChecked={checkedIds.has(cardItem.id)}
      topicBadge={
        cardItem.sourceId
          ? topicBadgeBySourceId?.get(cardItem.sourceId)
          : undefined
      }
      matchedTech={matchNewsItemToOwnerTech(cardItem, detectedTech)}
      onToggleSelect={onToggleSelect}
      onQuickSave={onQuickSave}
      onQuickDismiss={onQuickDismiss}
      onSelect={onSelect}
    />
  );

  if (cluster.related.length === 0) {
    return renderCard(cluster.primary);
  }

  return (
    <div data-testid="news-story-cluster" className="space-y-1.5">
      {renderCard(cluster.primary)}
      <div className="ml-3 border-l-2 border-border pl-3">
        <div className="flex flex-wrap items-center justify-between gap-2 py-0.5">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            data-testid="news-story-cluster-toggle"
            aria-expanded={isExpanded}
            onClick={() => setIsExpanded((prev) => !prev)}
            className="h-7 cursor-pointer gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground"
          >
            <Layers className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="tabular-nums">
              {isExpanded
                ? `Thu gọn ${cluster.related.length} bài cùng sự kiện`
                : `+${cluster.related.length} góc nhìn cùng sự kiện`}
            </span>
            {isExpanded ? (
              <ChevronUp className="size-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
            )}
          </Button>
          {onDismissRelated && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              data-testid="news-story-cluster-dismiss-related"
              onClick={() => onDismissRelated(cluster.related)}
              className="h-7 cursor-pointer gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
            >
              <X className="size-3 shrink-0" aria-hidden="true" />
              <span>Bỏ qua nhóm phụ</span>
            </Button>
          )}
        </div>
        {isExpanded && (
          <div className="mt-1.5 space-y-2">{cluster.related.map(renderCard)}</div>
        )}
      </div>
    </div>
  );
}
