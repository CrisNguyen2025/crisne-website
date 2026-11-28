"use client";

import React, {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Plus,
  ArrowUpDown,
  ChevronDown,
  Eye,
  FolderPlus,
  ListFilter,
  Pencil,
  Trash2,
  Ungroup,
} from "lucide-react";
import {
  getDeletedLessonIdsSnapshot,
  getEmptyPendingSet,
  markPendingLessonWrite,
  markRoadmapRefreshPending,
  reconcileDeletedLessonIds,
  subscribePendingWrites,
} from "@/lib/roadmap/pending-write";
import { splitSectionLabel } from "@/lib/roadmap/section-label";
import { groupBySection, sectionsInOrder } from "@/lib/roadmap/sections";
import { LESSON_STATUS_LABEL, type LessonStatus } from "@/lib/roadmap/status";
import type {
  ChecklistItem,
  RoadmapMeta,
  SectionGroup,
} from "@/lib/roadmap/types";
import { useCanWrite } from "@/hooks/use-can-write";
import { useCollapseRightRail } from "@/hooks/use-abot-sidebar";
import { ActionMenu } from "@/components/ui/action-menu";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import * as roadmapService from "@/logic/roadmap/roadmapService";
import { cn, getScrollBehavior } from "@/lib/utils";
import { lessonPath, topicPath } from "@/lib/roadmap/paths";
import { NAV_BACK, NAV_FORWARD } from "@/lib/navigation/transition-types";
import { CreateItemModal, type CreateItemOptions } from "./CreateItemModal";
import { EditSectionModal } from "./EditSectionModal";
import { EditTopicModal } from "./EditTopicModal";
import { LectureShell } from "./LectureShell";
import { STATUS_ICON, STATUS_ICON_TONE } from "./LessonStatus";
import { RoadmapMap } from "./RoadmapMap";
import { SECTIONS_ENABLED } from "./sectionsEnabled";
import { usePendingRoadmapRefresh } from "./usePendingRoadmapRefresh";
import { useTopicOwnerStatuses } from "./useTopicOwnerStatuses";

interface TopicEditorialPageProps {
  topic: RoadmapMeta & { updatedAt: string };
  initialItems: ChecklistItem[];
  initialSections: (string | null)[];
  initialSelectedSection?: string | null | "all";
}

const FOCUS_INITIAL_COUNT = 2;
const FOCUS_STEP_COUNT = 5;

interface LessonStatusIconProps {
  status: LessonStatus;
  className?: string;
}

/** Colored progress icon without text pill clutter (Owner only). */
function LessonStatusIcon({ status, className }: LessonStatusIconProps) {
  const Icon = STATUS_ICON[status];
  const label = LESSON_STATUS_LABEL[status];
  return (
    <span title={label} className="inline-flex shrink-0 items-center">
      <Icon
        className={cn("size-4 shrink-0", STATUS_ICON_TONE[status], className)}
        aria-label={label}
      />
    </span>
  );
}

interface CurriculumLessonListProps {
  items: ChecklistItem[];
  topicSlug: string;
  canWrite: boolean;
  isHidden?: boolean;
}

/** Ultra-quiet mobile-first full-row touch list using colored status icons. */
function CurriculumLessonList({
  items,
  topicSlug,
  canWrite,
  isHidden = false,
}: CurriculumLessonListProps) {
  return (
    <ul className="divide-y divide-border/50 pt-1">
      {items.map((item) => (
        <li key={item.id}>
          <Link
            href={lessonPath(topicSlug, item.slug || item.id)}
            prefetch={true}
            transitionTypes={NAV_FORWARD}
            tabIndex={isHidden ? -1 : undefined}
            className="group flex min-h-11 items-center gap-3 rounded-lg px-1.5 py-2.5 text-sm transition-[background-color,color,transform] duration-150 ease-out hover:bg-secondary/50 active:scale-[0.995] active:bg-secondary"
          >
            {canWrite && item.status ? (
              <LessonStatusIcon status={item.status} />
            ) : (
              <span
                aria-hidden="true"
                className="size-1.5 shrink-0 rounded-full bg-muted-foreground/45"
              />
            )}
            <div className="min-w-0 flex-1">
              <p className="font-medium leading-snug text-foreground transition-colors group-hover:text-[var(--editorial-accent)]">
                {item.title}
              </p>
              {item.description && (
                <p className="mt-0.5 hidden truncate text-xs text-muted-foreground sm:block">
                  {item.description}
                </p>
              )}
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

interface FocusItemListProps {
  items: ChecklistItem[];
  topicSlug: string;
  compact?: boolean;
}

/** Hairline list for active focus lessons (syncs cleanly with Opt 4 curriculum list). */
function FocusItemList({ items, topicSlug, compact = false }: FocusItemListProps) {
  return (
    <ul
      className={cn(
        "divide-y divide-border/50 border-y border-border/50",
        compact ? "mt-2.5" : "mt-3"
      )}
    >
      {items.map((item) => (
        <li key={item.id} className="motion-safe:animate-in motion-safe:fade-in duration-150">
          <Link
            href={lessonPath(topicSlug, item.slug || item.id)}
            prefetch={true}
            transitionTypes={NAV_FORWARD}
            className="group flex min-h-11 items-start gap-2.5 rounded-lg px-1.5 py-2.5 transition-[background-color,color,transform] duration-150 ease-out hover:bg-secondary/50 active:scale-[0.995] active:bg-secondary"
          >
            {item.status && (
              <LessonStatusIcon
                status={item.status}
                className={cn("mt-0.5", compact ? "size-3.5" : "size-4")}
              />
            )}
            <div className="min-w-0 flex-1">
              <p
                className={cn(
                  "font-medium leading-snug text-foreground line-clamp-2 transition-colors group-hover:text-[var(--editorial-accent)]",
                  compact ? "text-xs" : "text-sm"
                )}
              >
                {item.title}
              </p>
              {item.section && (
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {splitSectionLabel(item.section).primary}
                </p>
              )}
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function TopicEditorialPage({
  topic,
  initialItems,
  initialSections,
  initialSelectedSection = "all",
}: TopicEditorialPageProps) {
  const router = useRouter();
  const { toast } = useToast();
  const canWrite = useCanWrite();
  const collapseRightRail = useCollapseRightRail();
  const { ownerStatusById, invalidateStatuses } = useTopicOwnerStatuses(
    topic.slug,
    canWrite
  );

  usePendingRoadmapRefresh(topicPath(topic.slug));
  const deletedLessonIds = useSyncExternalStore(
    subscribePendingWrites,
    getDeletedLessonIdsSnapshot,
    getEmptyPendingSet
  );

  useEffect(() => {
    reconcileDeletedLessonIds(initialItems.map((it) => it.id));
  }, [initialItems]);

  const visibleInitialItems = useMemo(
    () =>
      deletedLessonIds.size === 0
        ? initialItems
        : initialItems.filter((it) => !deletedLessonIds.has(it.id)),
    [initialItems, deletedLessonIds]
  );

  const visibleSections = useMemo(
    () =>
      visibleInitialItems.length === initialItems.length
        ? initialSections
        : sectionsInOrder(visibleInitialItems),
    [visibleInitialItems, initialItems.length, initialSections]
  );

  const [optimisticOrder, setOptimisticOrder] = useState<{
    baseKey: string;
    items: ChecklistItem[];
  } | null>(null);
  const [isReorderMode, setIsReorderMode] = useState(false);
  const [isCreateItemOpen, setIsCreateItemOpen] = useState(false);
  const [targetSection, setTargetSection] = useState<string | null>(null);
  const [isEditTopicOpen, setIsEditTopicOpen] = useState(false);
  const [renamingSection, setRenamingSection] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | LessonStatus>("all");
  const [focusLimit, setFocusLimit] = useState(FOCUS_INITIAL_COUNT);
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(
    () => new Set()
  );

  const toggleSection = (key: string) => {
    setCollapsedSections((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const baseKey = useMemo(
    () =>
      visibleInitialItems
        .map((it) => `${it.id}:${it.section ?? ""}:${it.order}`)
        .join("|"),
    [visibleInitialItems]
  );

  const items = useMemo<ChecklistItem[]>(() => {
    const sourceItems =
      optimisticOrder && optimisticOrder.baseKey === baseKey
        ? optimisticOrder.items
        : visibleInitialItems;
    if (!canWrite) return sourceItems;
    return sourceItems.map((it) =>
      ownerStatusById[it.id] ? { ...it, status: ownerStatusById[it.id] } : it
    );
  }, [
    visibleInitialItems,
    optimisticOrder,
    baseKey,
    canWrite,
    ownerStatusById,
  ]);

  const namedSections = useMemo(
    () => visibleSections.filter((s): s is string => s !== null),
    [visibleSections]
  );

  const siblingGroups = useMemo<SectionGroup[]>(() => {
    if (!SECTIONS_ENABLED) {
      return [{ section: null, items }];
    }
    return groupBySection(items, visibleSections);
  }, [items, visibleSections]);

  const flatLessons = useMemo(
    () => siblingGroups.flatMap((g) => g.items),
    [siblingGroups]
  );
  const firstLesson = flatLessons[0];

  const ownerTotals = useMemo(() => {
    let learning = 0;
    let target = 0;
    let known = 0;
    for (const it of items) {
      if (it.status === "learning") learning += 1;
      else if (it.status === "target") target += 1;
      else if (it.status === "known") known += 1;
    }
    return { learning, target, known };
  }, [items]);

  const focusItems = useMemo(() => {
    if (!canWrite) return [];
    const learning = flatLessons.filter((it) => it.status === "learning");
    const target = flatLessons.filter((it) => it.status === "target");
    return [...learning, ...target];
  }, [canWrite, flatLessons]);

  const visibleFocusItems = useMemo(
    () => focusItems.slice(0, focusLimit),
    [focusItems, focusLimit]
  );
  const remainingFocusCount = Math.max(0, focusItems.length - visibleFocusItems.length);
  const isFocusExpanded = focusLimit > FOCUS_INITIAL_COUNT;

  const isSingleUnscopedGroup =
    siblingGroups.length === 1 && siblingGroups[0].section === null;

  const filteredGroups = useMemo<SectionGroup[]>(() => {
    if (!canWrite || statusFilter === "all") return siblingGroups;
    return siblingGroups
      .map((g) => ({
        ...g,
        items: g.items.filter((it) => (it.status ?? "known") === statusFilter),
      }))
      .filter((g) => g.items.length > 0);
  }, [canWrite, siblingGroups, statusFilter]);

  useEffect(() => {
    if (!initialSelectedSection || initialSelectedSection === "all") return;
    const idx = siblingGroups.findIndex(
      (g) => g.section === initialSelectedSection
    );
    if (idx < 0) return;
    const el = document.getElementById(`sec-${idx + 1}`);
    if (el) {
      el.scrollIntoView({ behavior: getScrollBehavior(), block: "start" });
    }
  }, [initialSelectedSection, siblingGroups]);

  const defaultOpenSectionKey = useMemo(() => {
    if (initialSelectedSection !== "all") {
      return initialSelectedSection ?? "__none__";
    }
    if (namedSections.length > 0) {
      return namedSections[0];
    }
    return siblingGroups[0]?.section ?? "__none__";
  }, [initialSelectedSection, namedSections, siblingGroups]);

  const handleCreateItem = async (
    section: string | null,
    title: string,
    description: string,
    options?: CreateItemOptions
  ) => {
    const { item } = await roadmapService.createItem({
      roadmapSlug: topic.slug,
      section,
      title,
      description,
    });
    invalidateStatuses();
    const shouldOpenEditor = Boolean(options?.openEditor && item?.slug);
    if (shouldOpenEditor && item?.slug) {
      markRoadmapRefreshPending({ originRouteKey: topicPath(topic.slug) });
      markPendingLessonWrite(item.slug);
    }
    window.dispatchEvent(
      new CustomEvent("roadmap:updated", {
        detail: { skipRefresh: shouldOpenEditor },
      })
    );
    if (shouldOpenEditor && item?.slug) {
      router.push(lessonPath(topic.slug, item.slug));
      return;
    }
    toast(`Đã thêm bài "${title}"`, "success");
  };

  const handleReorderSection = async (
    section: string | null,
    reordered: ChecklistItem[]
  ) => {
    const nextItems = SECTIONS_ENABLED
      ? siblingGroups.flatMap((g) =>
          g.section === section ? reordered : g.items
        )
      : reordered;
    setOptimisticOrder({ baseKey, items: nextItems });
    try {
      await roadmapService.reorderItems({
        orderedItemIds: nextItems.map((it) => it.id),
      });
      window.dispatchEvent(new CustomEvent("roadmap:updated"));
    } catch {
      setOptimisticOrder(null);
      toast("Không sắp xếp lại được bài học.", "error");
    }
  };

  const handleEditTopic = async (title: string, description?: string) => {
    await roadmapService.updateRoadmapBySlug(topic.slug, {
      title,
      description,
    });
    toast("Đã cập nhật Topic", "success");
    window.dispatchEvent(new CustomEvent("roadmap:updated"));
  };

  const handleDeleteTopic = async () => {
    try {
      await roadmapService.deleteRoadmapBySlug(topic.slug);
      invalidateStatuses();
      toast(`Đã xoá topic "${topic.title}"`, "success");
      markRoadmapRefreshPending({
        deletedTopicSlug: topic.slug,
        originRouteKey: topicPath(topic.slug),
      });
      window.dispatchEvent(
        new CustomEvent("roadmap:updated", {
          detail: { skipRefresh: true, deletedTopicSlug: topic.slug },
        })
      );
      router.push("/");
    } catch {
      toast("Không xoá được topic.", "error");
    }
  };

  const handleRenameSection = async (from: string, to: string) => {
    await roadmapService.renameSection(topic.slug, { from, to });
    toast(`Đã đổi tên mục thành "${to}"`, "success");
    window.dispatchEvent(new CustomEvent("roadmap:updated"));
  };

  const handleDissolveSection = async (section: string) => {
    try {
      await roadmapService.dissolveSection(topic.slug, section);
      toast(`Đã bỏ mục "${section}"`, "success");
      window.dispatchEvent(new CustomEvent("roadmap:updated"));
    } catch {
      toast("Không bỏ được mục.", "error");
    }
  };

  const topicActionsMenu = canWrite ? (
    <ActionMenu
      label="Thao tác topic"
      triggerClassName="size-8 rounded-full"
      items={[
        {
          label: "Thêm bài học",
          icon: FolderPlus,
          onSelect: () => {
            setTargetSection(null);
            setIsCreateItemOpen(true);
          },
        },
        ...(items.length > 0
          ? [
              {
                label: isReorderMode ? "Xong sắp xếp" : "Sắp xếp bài học",
                icon: ArrowUpDown,
                onSelect: () => setIsReorderMode((v) => !v),
              },
            ]
          : []),
        {
          label: "Sửa thông tin topic",
          icon: Pencil,
          onSelect: () => setIsEditTopicOpen(true),
        },
        {
          label: "Xoá topic",
          icon: Trash2,
          danger: true,
          confirm: {
            title: `Xoá "${topic.title}"?`,
            description: "Mọi bài học trong topic này cũng bị xoá.",
            confirmLabel: "Xoá topic",
          },
          onSelect: handleDeleteTopic,
        },
      ]}
    />
  ) : null;

  const focusPagerControls =
    focusItems.length > FOCUS_INITIAL_COUNT ? (
      <div className="mt-2.5 flex items-center gap-2">
        {remainingFocusCount > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setFocusLimit((n) => n + FOCUS_STEP_COUNT)}
            className="h-8 gap-1.5 px-2.5 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <ChevronDown className="size-3.5" aria-hidden="true" />
            <span>Xem thêm ({remainingFocusCount})</span>
          </Button>
        )}
        {isFocusExpanded && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setFocusLimit(FOCUS_INITIAL_COUNT)}
            className="h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
          >
            Thu gọn
          </Button>
        )}
      </div>
    ) : null;

  const focusRail =
    !isReorderMode && focusItems.length > 0 ? (
      <nav aria-label="Đang theo dõi">
        <div className="flex items-center gap-1.5">
          <p className="text-xs font-semibold tracking-tight text-foreground">
            Đang theo dõi
          </p>
          <Eye className="size-3.5 text-muted-foreground" aria-hidden="true" />
        </div>
        <FocusItemList items={visibleFocusItems} topicSlug={topic.slug} compact />
        {focusPagerControls}
      </nav>
    ) : undefined;

  return (
    <>
      <LectureShell
        topic={topic}
        siblingGroups={siblingGroups}
        activeView="summary"
        defaultOpenSectionKey={defaultOpenSectionKey}
        canWrite={canWrite}
        ownerStatusById={ownerStatusById}
        headings={[]}
        rail={collapseRightRail ? undefined : focusRail}
        collapseRightRail={collapseRightRail}
        articleDataAttributes={{
          "data-roadmap-context": true,
          "data-roadmap-slug": topic.slug,
          "data-roadmap-title": topic.title,
        }}
        nextLink={
          !isReorderMode && firstLesson
            ? {
                href: lessonPath(
                  topic.slug,
                  firstLesson.slug || firstLesson.id
                ),
                label: "Trang sau",
                title: firstLesson.title,
              }
            : undefined
        }
      >
        <header>
          <nav
            aria-label="Breadcrumb"
            className="mb-3 hidden lg:flex items-center gap-1.5 text-xs text-muted-foreground"
          >
            <Link
              href="/"
              prefetch={true}
              transitionTypes={NAV_BACK}
              className="inline-flex items-center gap-1 font-medium transition-colors hover:text-[var(--editorial-accent)]"
            >
              <span>Topics</span>
            </Link>
          </nav>

          <div className="flex items-start justify-between gap-3">
            <h1 className="min-w-0 font-display text-2xl font-semibold leading-tight tracking-tight text-foreground text-balance sm:text-4xl lg:text-5xl">
              {topic.title}
            </h1>
            {topicActionsMenu && (
              <div className="shrink-0 pt-0.5 sm:pt-1.5">
                {topicActionsMenu}
              </div>
            )}
          </div>

          {topic.description && (
            <p className="mt-3 text-base leading-relaxed text-muted-foreground sm:text-lg">
              {topic.description}
            </p>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs tabular-nums text-muted-foreground">
            <span>{items.length} bài học</span>
            {SECTIONS_ENABLED && namedSections.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>{namedSections.length} mục</span>
              </>
            )}
            {canWrite && ownerTotals.learning > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[var(--status-learning)]">
                  {ownerTotals.learning} đang học
                </span>
              </>
            )}
            {canWrite && ownerTotals.target > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[var(--status-target)]">
                  {ownerTotals.target} mục tiêu
                </span>
              </>
            )}
          </div>
        </header>

        {items.length === 0 && (
          <div className="mt-10 rounded-xl border border-dashed border-border bg-card px-6 py-12 text-center">
            <p className="text-sm text-muted-foreground">
              Topic này chưa có bài học nào.
            </p>
            {canWrite && (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setTargetSection(null);
                  setIsCreateItemOpen(true);
                }}
                className="mt-4 h-8 cursor-pointer gap-1.5 px-3.5 text-xs"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                <span>Thêm bài đầu tiên</span>
              </Button>
            )}
          </div>
        )}

        {items.length > 0 && isReorderMode && canWrite && (
          <div className="mt-8 space-y-4 motion-safe:animate-in motion-safe:fade-in duration-150">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-4 py-2 text-xs text-muted-foreground">
              <span>Kéo thả để đổi thứ tự bài học trong mục</span>
              <button
                type="button"
                onClick={() => setIsReorderMode(false)}
                className="font-medium text-foreground transition-colors hover:text-[var(--editorial-accent)] cursor-pointer"
              >
                Xong
              </button>
            </div>
            <RoadmapMap
              embedded
              sectionGroups={siblingGroups}
              currentRoadmap={topic}
              stats={{ total: items.length }}
              canWrite={canWrite}
              isLocked={Boolean(topic.isLocked)}
              onOpenCreateItem={(sec) => {
                setTargetSection(sec);
                setIsCreateItemOpen(true);
              }}
              onRenameSection={setRenamingSection}
              onDissolveSection={handleDissolveSection}
              onReorderSection={handleReorderSection}
            />
          </div>
        )}

        {items.length > 0 && !(isReorderMode && canWrite) && (
          <div className="mt-8 space-y-8 motion-safe:animate-in motion-safe:fade-in duration-150">
            {focusItems.length > 0 && (
              <section aria-labelledby="h-focus" className={collapseRightRail ? undefined : "xl:hidden"}>
                <div className="flex items-center gap-2 border-t border-border pt-6">
                  <h2
                    id="h-focus"
                    className="scroll-mt-16 font-display text-xl font-semibold leading-snug tracking-tight text-foreground sm:text-2xl"
                  >
                    Đang theo dõi
                  </h2>
                  <Eye className="size-4 text-muted-foreground" aria-hidden="true" />
                </div>
                <FocusItemList items={visibleFocusItems} topicSlug={topic.slug} />
                {focusPagerControls}
              </section>
            )}

            <section aria-labelledby="h-curriculum">
              <div className="flex items-center justify-between gap-3 border-t border-border pt-6">
                <h2
                  id="h-curriculum"
                  className="scroll-mt-16 font-display text-xl font-semibold leading-snug tracking-tight text-foreground sm:text-2xl"
                >
                  Danh sách bài
                </h2>
                {canWrite && (() => {
                  const FilterIcon =
                    statusFilter === "all" ? ListFilter : STATUS_ICON[statusFilter];
                  return (
                    <ActionMenu
                      label="Lọc bài học theo trạng thái"
                      align="end"
                      triggerClassName="h-8 w-auto gap-1.5 rounded-lg border border-border bg-card px-2.5 text-xs font-medium text-foreground shadow-2xs hover:bg-muted/70"
                      icon={
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                          <FilterIcon
                            className={cn(
                              "size-3.5 shrink-0",
                              statusFilter === "all"
                                ? "text-muted-foreground"
                                : STATUS_ICON_TONE[statusFilter]
                            )}
                            aria-hidden={true}
                          />
                          <span>
                            {statusFilter === "all"
                              ? "Lọc"
                              : LESSON_STATUS_LABEL[statusFilter]}
                          </span>
                          <ChevronDown
                            className="size-3.5 shrink-0 text-muted-foreground"
                            aria-hidden={true}
                          />
                        </span>
                      }
                      items={[
                        {
                          label: `Tất cả (${items.length})`,
                          icon: ListFilter,
                          active: statusFilter === "all",
                          onSelect: () => setStatusFilter("all"),
                        },
                        {
                          label: `Đang học (${ownerTotals.learning})`,
                          icon: STATUS_ICON.learning,
                          iconClassName: STATUS_ICON_TONE.learning,
                          active: statusFilter === "learning",
                          onSelect: () => setStatusFilter("learning"),
                        },
                        {
                          label: `Mục tiêu (${ownerTotals.target})`,
                          icon: STATUS_ICON.target,
                          iconClassName: STATUS_ICON_TONE.target,
                          active: statusFilter === "target",
                          onSelect: () => setStatusFilter("target"),
                        },
                        {
                          label: `Đã nắm (${ownerTotals.known})`,
                          icon: STATUS_ICON.known,
                          iconClassName: STATUS_ICON_TONE.known,
                          active: statusFilter === "known",
                          onSelect: () => setStatusFilter("known"),
                        },
                      ]}
                    />
                  );
                })()}
              </div>

              {filteredGroups.length === 0 && (
                <p className="mt-6 rounded-xl border border-dashed border-border bg-muted/40 px-4 py-6 text-center text-sm text-muted-foreground">
                  Không có bài học nào khớp trạng thái đang chọn.
                </p>
              )}
              {filteredGroups.length > 0 && isSingleUnscopedGroup && (
                <div className="mt-3">
                  <CurriculumLessonList
                    items={filteredGroups[0].items}
                    topicSlug={topic.slug}
                    canWrite={canWrite}
                  />
                </div>
              )}
              {filteredGroups.length > 0 && !isSingleUnscopedGroup && (
                <div className="mt-5 space-y-5">
                  {filteredGroups.map((group, idx) => {
                    const sectionKey = group.section ?? "__none__";
                    const isExpanded =
                      statusFilter !== "all" || !collapsedSections.has(sectionKey);
                    const { primary, sub } = splitSectionLabel(group.section);
                    return (
                      <section
                        key={sectionKey}
                        aria-labelledby={`sec-${idx + 1}`}
                      >
                        <div className="flex min-h-10 items-center justify-between gap-2 border-b border-border/80 pb-1">
                          <Button
                            type="button"
                            variant="ghost"
                            aria-expanded={isExpanded}
                            onClick={() => toggleSection(sectionKey)}
                            className="h-auto min-h-9 min-w-0 flex-1 justify-start gap-2 rounded-lg px-0 py-1 text-left hover:bg-transparent aria-expanded:bg-transparent cursor-pointer"
                          >
                            <ChevronDown
                              className={cn(
                                "size-4 shrink-0 text-muted-foreground transition-transform duration-200 ease-out",
                                !isExpanded && "-rotate-90"
                              )}
                              aria-hidden="true"
                            />
                            <h3
                              id={`sec-${idx + 1}`}
                              className="scroll-mt-16 min-w-0 truncate text-sm font-semibold tracking-tight text-foreground sm:text-base"
                            >
                              <span>{primary}</span>
                              {sub && (
                                <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                                  · {sub}
                                </span>
                              )}
                            </h3>
                            <span className="shrink-0 text-xs font-normal tabular-nums text-muted-foreground">
                              ({group.items.length})
                            </span>
                          </Button>

                          {canWrite && (
                            SECTIONS_ENABLED && group.section !== null ? (
                              <ActionMenu
                                label={`Thao tác mục ${primary}`}
                                triggerClassName="size-8 rounded-full"
                                items={[
                                  {
                                    label: "Thêm bài vào mục",
                                    icon: Plus,
                                    onSelect: () => {
                                      setTargetSection(group.section);
                                      setIsCreateItemOpen(true);
                                    },
                                  },
                                  {
                                    label: "Đổi tên mục",
                                    icon: Pencil,
                                    onSelect: () => setRenamingSection(group.section as string),
                                  },
                                  {
                                    label: "Bỏ mục (về Chung)",
                                    icon: Ungroup,
                                    confirm: {
                                      title: `Bỏ mục "${primary}"?`,
                                      description: `${group.items.length} bài học sẽ chuyển về Chung.`,
                                      confirmLabel: "Bỏ mục",
                                    },
                                    onSelect: () => void handleDissolveSection(group.section as string),
                                  },
                                ]}
                              />
                            ) : (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                onClick={() => {
                                  setTargetSection(group.section);
                                  setIsCreateItemOpen(true);
                                }}
                                aria-label={`Thêm bài vào ${primary}`}
                                title={`Thêm bài vào ${primary}`}
                                className="size-8 shrink-0 cursor-pointer rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                              >
                                <Plus className="size-4" aria-hidden="true" />
                              </Button>
                            )
                          )}
                        </div>

                        <div
                          aria-hidden={!isExpanded}
                          inert={!isExpanded ? true : undefined}
                          className={cn(
                            "grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none",
                            isExpanded
                              ? "grid-rows-[1fr] opacity-100"
                              : "grid-rows-[0fr] opacity-0 pointer-events-none"
                          )}
                        >
                          <div className="min-h-0 overflow-hidden">
                            <CurriculumLessonList
                              items={group.items}
                              topicSlug={topic.slug}
                              canWrite={canWrite}
                              isHidden={!isExpanded}
                            />
                          </div>
                        </div>
                      </section>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </LectureShell>

      <CreateItemModal
        isOpen={isCreateItemOpen}
        sections={namedSections}
        targetSection={targetSection}
        onClose={() => setIsCreateItemOpen(false)}
        onSubmit={handleCreateItem}
      />

      <EditTopicModal
        isOpen={isEditTopicOpen}
        topic={topic}
        onClose={() => setIsEditTopicOpen(false)}
        onSubmit={handleEditTopic}
      />

      <EditSectionModal
        isOpen={renamingSection !== null}
        section={renamingSection}
        existingSections={namedSections}
        onClose={() => setRenamingSection(null)}
        onSubmit={handleRenameSection}
      />
    </>
  );
}
