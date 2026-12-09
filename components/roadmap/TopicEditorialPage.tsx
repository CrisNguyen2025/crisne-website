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
import { MOBILE_VIEWPORT_QUERY, useMediaQuery } from "@/hooks/use-media-query";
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
  initialCanWrite?: boolean;
  initialOwnerStatusById?: Record<string, LessonStatus>;
}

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
        <li
          key={item.id}
          className="[content-visibility:auto] [contain-intrinsic-size:auto_3.25rem]"
        >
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
                className="inline-flex size-4 shrink-0 items-center justify-center"
              >
                <span className="size-1.5 rounded-full bg-muted-foreground/45" />
              </span>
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

function getModuleBadgeTone(isMastered: boolean, learningCount: number): string {
  if (isMastered) return "bg-[var(--status-known-bg)] text-[var(--status-known)]";
  if (learningCount > 0) return "bg-[var(--status-learning-bg)] text-[var(--status-learning)]";
  return "bg-secondary text-muted-foreground";
}

interface SectionModuleCardProps {
  group: SectionGroup;
  index: number;
  topicSlug: string;
  canWrite: boolean;
  canMutate: boolean;
  isExpanded: boolean;
  onToggle: () => void;
  onAddLesson: () => void;
  onRenameSection: (section: string) => void;
  onDissolveSection: (section: string) => void;
}

function SectionModuleCard({
  group,
  index,
  topicSlug,
  canWrite,
  canMutate,
  isExpanded,
  onToggle,
  onAddLesson,
  onRenameSection,
  onDissolveSection,
}: SectionModuleCardProps) {
  const { primary, sub } = splitSectionLabel(group.section);
  const total = group.items.length;
  const known = canWrite
    ? group.items.filter((it) => it.status === "known").length
    : 0;
  const learning = canWrite
    ? group.items.filter((it) => it.status === "learning").length
    : 0;
  const progressPct = total > 0 ? Math.round((known / total) * 100) : 0;
  const isMastered = canWrite && total > 0 && known === total;
  const badgeNumber = String(index + 1).padStart(2, "0");
  const showSectionMenu = canMutate && SECTIONS_ENABLED && group.section !== null;

  return (
    <section
      aria-labelledby={`sec-${index + 1}`}
      className={cn(
        "overflow-hidden rounded-2xl border bg-card transition-colors duration-150",
        isExpanded ? "border-border shadow-2xs" : "border-border/75"
      )}
    >
      <div className="flex items-center justify-between gap-2 px-3 py-2.5 sm:px-4 sm:py-3">
        <Button
          type="button"
          variant="ghost"
          aria-expanded={isExpanded}
          onClick={onToggle}
          className="h-auto min-h-10 min-w-0 flex-1 justify-start gap-3 rounded-xl px-0 py-0.5 text-left whitespace-normal hover:bg-transparent aria-expanded:bg-transparent cursor-pointer"
        >
          <span
            aria-hidden="true"
            className={cn(
              "inline-flex size-8 shrink-0 items-center justify-center rounded-xl text-xs font-bold tabular-nums",
              getModuleBadgeTone(isMastered, learning)
            )}
          >
            {badgeNumber}
          </span>

          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <h3
                id={`sec-${index + 1}`}
                className="scroll-mt-16 min-w-0 truncate text-sm font-semibold tracking-tight text-foreground sm:text-base"
              >
                <span>{primary}</span>
                {sub && (
                  <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                    · {sub}
                  </span>
                )}
              </h3>
              <span
                className={cn(
                  "shrink-0 text-xs font-medium tabular-nums",
                  isMastered ? "text-[var(--status-known)]" : "text-muted-foreground"
                )}
              >
                {canWrite ? `${known}/${total}` : `${total} bài`}
              </span>
            </div>

            {canWrite && (
              <div className="mt-1.5 flex items-center gap-2">
                <div
                  aria-hidden="true"
                  className="h-1 flex-1 overflow-hidden rounded-full bg-secondary"
                >
                  <div
                    className={cn(
                      "h-full rounded-full transition-all duration-300",
                      isMastered
                        ? "bg-[var(--status-known)]"
                        : "bg-[var(--editorial-accent)]"
                    )}
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                {learning > 0 && (
                  <span className="shrink-0 text-xs font-medium tabular-nums text-[var(--status-learning)]">
                    {learning} đang học
                  </span>
                )}
              </div>
            )}
          </div>

          <ChevronDown
            className={cn(
              "size-4 shrink-0 text-muted-foreground transition-transform duration-200 ease-out",
              !isExpanded && "-rotate-90"
            )}
            aria-hidden="true"
          />
        </Button>

        {showSectionMenu && (
          <div className="hidden shrink-0 md:inline-flex">
            <ActionMenu
              label={`Thao tác mục ${primary}`}
              triggerClassName="size-8 rounded-full"
              items={[
                {
                  label: "Thêm bài vào mục",
                  icon: Plus,
                  onSelect: onAddLesson,
                },
                {
                  label: "Đổi tên mục",
                  icon: Pencil,
                  onSelect: () => onRenameSection(group.section as string),
                },
                {
                  label: "Bỏ mục (về Chung)",
                  icon: Ungroup,
                  confirm: {
                    title: `Bỏ mục "${primary}"?`,
                    description: `${total} bài học sẽ chuyển về Chung.`,
                    confirmLabel: "Bỏ mục",
                  },
                  onSelect: () => onDissolveSection(group.section as string),
                },
              ]}
            />
          </div>
        )}

        {canMutate && !showSectionMenu && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onAddLesson}
            aria-label={`Thêm bài vào ${primary}`}
            title={`Thêm bài vào ${primary}`}
            className="hidden size-8 shrink-0 cursor-pointer rounded-full text-muted-foreground hover:bg-muted hover:text-foreground md:inline-flex"
          >
            <Plus className="size-4" aria-hidden="true" />
          </Button>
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
          <div className="border-t border-border/60 px-2.5 pb-2 pt-0.5 sm:px-3.5">
            <CurriculumLessonList
              items={group.items}
              topicSlug={topicSlug}
              canWrite={canWrite}
              isHidden={!isExpanded}
            />
          </div>
        </div>
      </div>
    </section>
  );
}

export function TopicEditorialPage({
  topic,
  initialItems,
  initialSections,
  initialSelectedSection = "all",
  initialCanWrite,
  initialOwnerStatusById,
}: TopicEditorialPageProps) {
  const router = useRouter();
  const { toast } = useToast();
  const canWrite = useCanWrite(initialCanWrite);
  const isMobile = useMediaQuery(MOBILE_VIEWPORT_QUERY);
  const canMutate = canWrite && !isMobile;
  const { ownerStatusById, invalidateStatuses } = useTopicOwnerStatuses(
    topic.slug,
    canWrite,
    undefined,
    initialOwnerStatusById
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
  const [sectionToggles, setSectionToggles] = useState<Record<string, boolean>>(
    () => ({})
  );
  const [expandAllMode, setExpandAllMode] = useState<"all" | "none" | null>(
    null
  );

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

  const mobileDefaultExpandedKey = useMemo(() => {
    if (initialSelectedSection && initialSelectedSection !== "all") {
      return initialSelectedSection;
    }
    if (canWrite) {
      const learningGroup = siblingGroups.find((g) =>
        g.items.some((it) => it.status === "learning")
      );
      if (learningGroup) return learningGroup.section ?? "__none__";
    }
    return siblingGroups[0]?.section ?? "__none__";
  }, [initialSelectedSection, canWrite, siblingGroups]);

  const isGroupExpanded = (sectionKey: string): boolean => {
    if (statusFilter !== "all") return true;
    if (sectionKey in sectionToggles) return Boolean(sectionToggles[sectionKey]);
    if (expandAllMode === "all") return true;
    if (expandAllMode === "none") return false;
    if (isMobile) return sectionKey === mobileDefaultExpandedKey;
    return true;
  };

  const toggleSection = (key: string) => {
    const currentlyExpanded = isGroupExpanded(key);
    setSectionToggles((prev) => ({ ...prev, [key]: !currentlyExpanded }));
  };

  const allFilteredExpanded =
    filteredGroups.length > 0 &&
    filteredGroups.every((g) => isGroupExpanded(g.section ?? "__none__"));

  const handleToggleAllSections = () => {
    setSectionToggles({});
    setExpandAllMode(allFilteredExpanded ? "none" : "all");
  };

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

  const topicActionsMenu = canMutate ? (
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
              <div className="hidden shrink-0 pt-0.5 sm:pt-1.5 md:block">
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
            {canWrite && items.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[var(--status-known)]">
                  {ownerTotals.known}/{items.length} đã nắm
                </span>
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

          {canWrite && items.length > 0 && (
            <div
              aria-hidden="true"
              className="mt-2.5 flex h-1.5 w-full overflow-hidden rounded-full bg-secondary"
            >
              {ownerTotals.known > 0 && (
                <div
                  className="h-full bg-[var(--status-known)] transition-all duration-300"
                  style={{ width: `${(ownerTotals.known / items.length) * 100}%` }}
                />
              )}
              {ownerTotals.learning > 0 && (
                <div
                  className="h-full bg-[var(--status-learning)] transition-all duration-300"
                  style={{ width: `${(ownerTotals.learning / items.length) * 100}%` }}
                />
              )}
              {ownerTotals.target > 0 && (
                <div
                  className="h-full bg-[var(--status-target)]/35 transition-all duration-300"
                  style={{ width: `${(ownerTotals.target / items.length) * 100}%` }}
                />
              )}
            </div>
          )}
        </header>

        {items.length === 0 && (
          <div className="mt-10 rounded-xl border border-dashed border-border bg-card px-6 py-12 text-center">
            <p className="text-sm text-muted-foreground">
              Topic này chưa có bài học nào.
            </p>
            {canMutate && (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setTargetSection(null);
                  setIsCreateItemOpen(true);
                }}
                className="mt-4 hidden h-8 cursor-pointer gap-1.5 px-3.5 text-xs md:inline-flex"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                <span>Thêm bài đầu tiên</span>
              </Button>
            )}
          </div>
        )}

        {items.length > 0 && isReorderMode && canMutate && (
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

        {items.length > 0 && !(isReorderMode && canMutate) && (
          <div className="mt-8 space-y-8">
            <section aria-labelledby="h-curriculum">
              <div className="flex items-center justify-between gap-2 border-t border-border pt-6">
                <h2
                  id="h-curriculum"
                  className="scroll-mt-16 font-display text-xl font-semibold leading-snug tracking-tight text-foreground sm:text-2xl"
                >
                  Danh sách bài
                </h2>
                <div className="flex shrink-0 items-center gap-1.5">
                  {!isSingleUnscopedGroup &&
                    statusFilter === "all" &&
                    filteredGroups.length > 1 && (
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={handleToggleAllSections}
                        className="h-8 cursor-pointer rounded-full px-3 text-xs font-medium"
                      >
                        {allFilteredExpanded ? "Thu gọn hết" : "Mở tất cả"}
                      </Button>
                    )}
                  {canWrite && (() => {
                    const FilterIcon =
                      statusFilter === "all" ? ListFilter : STATUS_ICON[statusFilter];
                    return (
                      <div className="hidden sm:inline-flex">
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
                      </div>
                    );
                  })()}
                </div>
              </div>

              {canWrite && (
                <div
                  role="group"
                  aria-label="Lọc bài học theo trạng thái"
                  className="mt-3 flex gap-1.5 overflow-x-auto pb-1 sm:hidden"
                >
                  {(
                    [
                      { key: "all", label: `Tất cả (${items.length})` },
                      { key: "learning", label: `Đang học (${ownerTotals.learning})` },
                      { key: "target", label: `Mục tiêu (${ownerTotals.target})` },
                      { key: "known", label: `Đã nắm (${ownerTotals.known})` },
                    ] as const
                  ).map((chip) => {
                    const active = statusFilter === chip.key;
                    return (
                      <Button
                        key={chip.key}
                        type="button"
                        size="xs"
                        variant={active ? "default" : "outline"}
                        aria-pressed={active}
                        onClick={() => setStatusFilter(chip.key)}
                        className="h-7 shrink-0 cursor-pointer rounded-full px-3 text-xs font-medium"
                      >
                        {chip.label}
                      </Button>
                    );
                  })}
                </div>
              )}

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
                <div className="mt-4 space-y-2.5 sm:mt-5 sm:space-y-3.5">
                  {filteredGroups.map((group, idx) => {
                    const sectionKey = group.section ?? "__none__";
                    return (
                      <SectionModuleCard
                        key={sectionKey}
                        group={group}
                        index={idx}
                        topicSlug={topic.slug}
                        canWrite={canWrite}
                        canMutate={canMutate}
                        isExpanded={isGroupExpanded(sectionKey)}
                        onToggle={() => toggleSection(sectionKey)}
                        onAddLesson={() => {
                          setTargetSection(group.section);
                          setIsCreateItemOpen(true);
                        }}
                        onRenameSection={(sec) => setRenamingSection(sec)}
                        onDissolveSection={(sec) => void handleDissolveSection(sec)}
                      />
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </LectureShell>

      <CreateItemModal
        isOpen={canMutate && isCreateItemOpen}
        sections={namedSections}
        targetSection={targetSection}
        onClose={() => setIsCreateItemOpen(false)}
        onSubmit={handleCreateItem}
      />

      <EditTopicModal
        isOpen={canMutate && isEditTopicOpen}
        topic={topic}
        onClose={() => setIsEditTopicOpen(false)}
        onSubmit={handleEditTopic}
      />

      <EditSectionModal
        isOpen={canMutate && renamingSection !== null}
        section={renamingSection}
        existingSections={namedSections}
        onClose={() => setRenamingSection(null)}
        onSubmit={handleRenameSection}
      />
    </>
  );
}
