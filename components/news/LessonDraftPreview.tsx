"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ChevronDown,
  ChevronRight,
  Info,
  MoreHorizontal,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { type DraftSectionInput, normalizeHeading, stripTags } from "@/lib/provenance/lesson-merge";
import {
  MAX_BLOCKS_PER_SECTION,
  MAX_DRAFT_BLOCK_TEXT_LENGTH,
  MAX_DRAFT_SECTIONS,
} from "@/lib/provenance/schemas";
import { contentToHtml } from "@/lib/roadmap/content-utils";
import { cn } from "@/lib/utils";

export interface DraftSkippedItem {
  statementId: string;
  reason: "covered_in_lesson" | "merged_duplicate" | "noise";
}

export interface DraftChangePayload {
  sections: DraftSectionInput[];
  skipped: DraftSkippedItem[];
  editedBlocks: number;
  removedBlocks: number;
  restoredSkipped: number;
}

export interface LessonDraftPreviewProps {
  mode: "draft" | "raw";
  isLoading: boolean;
  rawReason?: "unavailable" | "invalid_draft" | "timeout";
  lessonMode: "create_lesson" | "append_to_lesson";
  lessonContent: string;
  sections: DraftSectionInput[];
  skipped: DraftSkippedItem[];
  statementTextById: Record<string, string>;
  statementSourceById?: Record<string, string>;
  rawStatements: Array<{ id: string; text: string }>;
  originalBlockTextByKey: Record<string, string>;
  editedBlocks: number;
  removedBlocks: number;
  restoredSkipped: number;
  onChange: (next: DraftChangePayload) => void;
  onSwitchToRaw: () => void;
  onArchiveInstead: () => void;
}

interface ParsedSectionGroup {
  id: string;
  heading: string;
  isIntro: boolean;
  isNewSection: boolean;
  existingHtml: string;
  draftSectionIndices: number[];
}

const SKIP_REASON_LABELS: Record<DraftSkippedItem["reason"], string> = {
  covered_in_lesson: "Bài đã có",
  merged_duplicate: "Đã gộp",
  noise: "Ý nhiễu",
};

const RAW_REASON_LABELS: Record<"unavailable" | "invalid_draft" | "timeout", string> = {
  unavailable: "Cbot chưa sẵn sàng — đang dùng bản thô",
  timeout: "Cbot phản hồi chậm — đang dùng bản thô",
  invalid_draft: "Bản nháp không hợp lệ — đang dùng bản thô",
};

const H2_SPLIT_RE = /<h2(?:\s[^>]*)?>([\s\S]*?)<\/h2>/gi;

function splitHtmlByH2(
  rawContent: string
): Array<{ id: string; heading: string; isIntro: boolean; existingHtml: string }> {
  const html = contentToHtml(rawContent);
  if (!html.trim()) return [];

  const matches = Array.from(html.matchAll(H2_SPLIT_RE));
  if (matches.length === 0) {
    return [{ id: "intro", heading: "Mở đầu", isIntro: true, existingHtml: html }];
  }

  const groups: Array<{ id: string; heading: string; isIntro: boolean; existingHtml: string }> = [];
  const firstIdx = matches[0].index ?? 0;
  if (firstIdx > 0) {
    const introHtml = html.slice(0, firstIdx).trim();
    if (introHtml) {
      groups.push({ id: "intro", heading: "Mở đầu", isIntro: true, existingHtml: introHtml });
    }
  }

  for (let i = 0; i < matches.length; i += 1) {
    const m = matches[i];
    const start = (m.index ?? 0) + m[0].length;
    const end = i + 1 < matches.length ? (matches[i + 1].index ?? html.length) : html.length;
    groups.push({
      id: `h2-${i}`,
      // Same text extraction as the server's findH2, so "Props &amp; State" matches the draft heading "Props & State"
      heading: stripTags(m[1] ?? "") || `Mục ${i + 1}`,
      isIntro: false,
      existingHtml: html.slice(start, end).trim(),
    });
  }
  return groups;
}

function findMatchingGroupIndex(
  groups: ParsedSectionGroup[],
  heading: string
): number {
  const wanted = normalizeHeading(heading);
  if (!wanted) return -1;
  const exactIdx = groups.findIndex(
    (g) => !g.isIntro && !g.isNewSection && normalizeHeading(g.heading) === wanted
  );
  if (exactIdx !== -1) return exactIdx;
  return groups.findIndex((g) => {
    if (g.isIntro || g.isNewSection) return false;
    const norm = normalizeHeading(g.heading);
    return Boolean(norm && (norm.includes(wanted) || wanted.includes(norm)));
  });
}

const CALLOUT_TONE_STYLES: Record<
  "info" | "warning" | "success" | "error",
  { label: string; className: string }
> = {
  info: {
    label: "Ghi chú",
    className: "border-[var(--editorial-accent)]/40 bg-[var(--editorial-accent-soft)]/50 text-foreground",
  },
  warning: {
    label: "Lưu ý",
    className: "border-[var(--status-learning-border)] bg-[var(--status-learning-bg)] text-foreground",
  },
  success: {
    label: "Khuyến nghị",
    className: "border-[var(--status-known-border)] bg-[var(--status-known-bg)] text-foreground",
  },
  error: {
    label: "Cảnh báo",
    className: "border-destructive/40 bg-destructive/10 text-foreground",
  },
};

function formatBlockSourceLabel(
  statementIds: string[],
  statementSourceById?: Record<string, string>
): string {
  const countLabel = `ⓢ ${statementIds.length} nguồn`;
  if (!statementSourceById) return countLabel;
  const names = Array.from(
    new Set(statementIds.map((id) => statementSourceById[id]?.trim()).filter(Boolean))
  );
  if (names.length === 0) return countLabel;
  return `${countLabel} · ${names.slice(0, 2).join(", ")}${names.length > 2 ? "…" : ""}`;
}

function renderDraftBlockContent(block: DraftSectionInput["blocks"][number]) {
  const kind = block.kind ?? "paragraph";
  if (kind === "bullet_list") {
    const items =
      block.items && block.items.length > 0
        ? block.items
        : block.text
            .split(/\r?\n/)
            .map((ln) => ln.replace(/^[-•*]\s+/, "").trim())
            .filter(Boolean);
    if (items.length > 0) {
      return (
        <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-foreground">
          {items.map((item, idx) => (
            <li key={idx}>{item}</li>
          ))}
        </ul>
      );
    }
  }
  if (kind === "callout") {
    const tone = block.calloutTone ?? "info";
    const toneMeta = CALLOUT_TONE_STYLES[tone] ?? CALLOUT_TONE_STYLES.info;
    return (
      <div className={cn("rounded-lg border px-3 py-2 text-sm leading-relaxed", toneMeta.className)}>
        <span className="mb-1 block text-xs font-semibold uppercase tracking-wide opacity-80">
          {toneMeta.label}
        </span>
        <p>{block.text}</p>
      </div>
    );
  }
  if (kind === "code") {
    return (
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        {block.language && (
          <div className="border-b border-border px-2.5 py-1 text-xs font-medium text-muted-foreground">
            {block.language}
          </div>
        )}
        <pre className="overflow-x-auto p-2.5 font-mono text-xs leading-relaxed text-foreground">
          <code>{block.text}</code>
        </pre>
      </div>
    );
  }
  return <p className="text-sm leading-relaxed text-foreground">{block.text}</p>;
}

function countEditedBlocks(
  sections: DraftSectionInput[],
  originalBlockTextByKey: Record<string, string>
): number {
  let edited = 0;
  for (const sec of sections) {
    for (const blk of sec.blocks) {
      const key = blk.statementIds.join(",");
      const original = originalBlockTextByKey[key];
      const currentText =
        blk.kind === "bullet_list" && blk.items && blk.items.length > 0
          ? blk.items.join("\n")
          : blk.text.trim();
      if (original !== undefined && original !== currentText && original !== blk.text.trim()) {
        edited += 1;
      }
    }
  }
  return edited;
}

export function LessonDraftPreview({
  mode,
  isLoading,
  rawReason,
  lessonMode,
  lessonContent,
  sections,
  skipped,
  statementTextById,
  statementSourceById,
  rawStatements,
  originalBlockTextByKey,
  editedBlocks,
  removedBlocks,
  restoredSkipped,
  onChange,
  onSwitchToRaw,
  onArchiveInstead,
}: LessonDraftPreviewProps) {
  const [collapsedOverride, setCollapsedOverride] = useState<Record<string, boolean>>({});
  const [activeBlockIdx, setActiveBlockIdx] = useState<number>(-1);
  const [jumpAnnouncement, setJumpAnnouncement] = useState("");
  const [showSkippedSheet, setShowSkippedSheet] = useState(false);
  const [editingTarget, setEditingTarget] = useState<{
    sectionIndex: number;
    blockIndex: number;
  } | null>(null);
  const [editText, setEditText] = useState("");
  const [targetHeadingChoice, setTargetHeadingChoice] = useState("");
  const [customNewHeading, setCustomNewHeading] = useState("");
  const [lastRemovedUndo, setLastRemovedUndo] = useState<{
    placement: DraftSectionInput["placement"];
    heading: string;
    blockIndex: number;
    block: DraftSectionInput["blocks"][number];
  } | null>(null);

  const sectionGroups = useMemo<ParsedSectionGroup[]>(() => {
    const base =
      lessonMode === "append_to_lesson"
        ? splitHtmlByH2(lessonContent).map((g) => ({
            ...g,
            isNewSection: false,
            draftSectionIndices: [] as number[],
          }))
        : [];

    if (mode !== "draft") {
      return base;
    }

    sections.forEach((sec, secIdx) => {
      if (sec.placement === "existing_h2" && lessonMode === "append_to_lesson") {
        const matchIdx = findMatchingGroupIndex(base, sec.heading);
        if (matchIdx !== -1) {
          base[matchIdx].draftSectionIndices.push(secIdx);
          return;
        }
      }
      base.push({
        id: `new-${secIdx}-${sec.heading}`,
        heading: sec.heading,
        isIntro: false,
        isNewSection: true,
        existingHtml: "",
        draftSectionIndices: [secIdx],
      });
    });

    return base;
  }, [lessonContent, lessonMode, mode, sections]);

  const existingH2Headings = useMemo(
    () =>
      sectionGroups
        .filter((g) => !g.isIntro && !g.isNewSection)
        .map((g) => g.heading),
    [sectionGroups]
  );

  const totalNewBlocks = useMemo(() => {
    if (mode === "raw") return rawStatements.length;
    return sections.reduce((sum, sec) => sum + sec.blocks.length, 0);
  }, [mode, rawStatements.length, sections]);

  const blockDomIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    let idx = 0;
    for (const group of sectionGroups) {
      for (const secIdx of group.draftSectionIndices) {
        const sec = sections[secIdx];
        if (!sec) continue;
        for (let blkIdx = 0; blkIdx < sec.blocks.length; blkIdx += 1) {
          map.set(`${secIdx}-${blkIdx}`, idx);
          idx += 1;
        }
      }
    }
    return map;
  }, [sectionGroups, sections]);

  const isGroupExpanded = (group: ParsedSectionGroup): boolean => {
    if (collapsedOverride[group.id] !== undefined) {
      return collapsedOverride[group.id];
    }
    if (lessonMode === "create_lesson") return true;
    return group.isNewSection || group.draftSectionIndices.length > 0;
  };

  const toggleGroup = (group: ParsedSectionGroup) => {
    const current = isGroupExpanded(group);
    setCollapsedOverride((prev) => ({ ...prev, [group.id]: !current }));
  };

  const handleJumpNext = () => {
    if (totalNewBlocks <= 0) return;
    const nextIdx = (activeBlockIdx + 1) % totalNewBlocks;
    setActiveBlockIdx(nextIdx);
    setJumpAnnouncement(`Đoạn ${nextIdx + 1}/${totalNewBlocks}`);
    const el = document.querySelector(`[data-draft-block-idx="${nextIdx}"]`);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  };

  const openBlockSheet = (sectionIndex: number, blockIndex: number) => {
    const sec = sections[sectionIndex];
    const blk = sec?.blocks[blockIndex];
    if (!sec || !blk) return;
    setEditingTarget({ sectionIndex, blockIndex });
    const initialEdit =
      blk.kind === "bullet_list" && blk.items && blk.items.length > 0
        ? blk.items.join("\n")
        : blk.text;
    setEditText(initialEdit);
    setTargetHeadingChoice(sec.heading);
    setCustomNewHeading("");
  };

  const buildUpdatedDraftBlock = (
    sourceBlock: DraftSectionInput["blocks"][number],
    trimmedText: string
  ) => {
    const baseBlock = {
      ...sourceBlock,
      text: trimmedText.slice(0, MAX_DRAFT_BLOCK_TEXT_LENGTH),
    };
    if (sourceBlock.kind !== "bullet_list") return baseBlock;
    const nextItems = trimmedText
      .split(/\r?\n/)
      .map((ln) => ln.replace(/^[-•*]\s+/, "").trim())
      .filter(Boolean)
      .slice(0, 8);
    if (nextItems.length === 0) return baseBlock;
    return {
      ...baseBlock,
      items: nextItems,
      text: nextItems.map((it) => `- ${it}`).join("\n").slice(0, MAX_DRAFT_BLOCK_TEXT_LENGTH),
    };
  };

  const findLastIndexWithRoom = (list: DraftSectionInput[]): number => {
    for (let i = list.length - 1; i >= 0; i -= 1) {
      if (list[i].blocks.length < MAX_BLOCKS_PER_SECTION) return i;
    }
    return -1;
  };

  const appendBlockWithinCaps = (
    currentSections: DraftSectionInput[],
    block: DraftSectionInput["blocks"][number],
    fallbackSection: { placement: "existing_h2" | "new_h2"; heading: string }
  ): DraftSectionInput[] => {
    if (currentSections.length === 0) {
      return [{ ...fallbackSection, blocks: [block] }];
    }
    const roomIdx = findLastIndexWithRoom(currentSections);
    if (roomIdx !== -1) {
      return currentSections.map((sec, idx) =>
        idx === roomIdx ? { ...sec, blocks: [...sec.blocks, block] } : sec
      );
    }
    if (currentSections.length < MAX_DRAFT_SECTIONS) {
      const baseHeading = currentSections[currentSections.length - 1]?.heading || fallbackSection.heading;
      const continuationHeading = `${baseHeading} (tiếp)`.slice(0, 120);
      return [...currentSections, { placement: "new_h2", heading: continuationHeading, blocks: [block] }];
    }
    const lastIdx = currentSections.length - 1;
    const lastSection = currentSections[lastIdx];
    const lastBlock = lastSection.blocks[lastSection.blocks.length - 1];
    const mergedStatementIds = Array.from(
      new Set([...lastBlock.statementIds, ...block.statementIds])
    );
    const mergedText = [lastBlock.text.trim(), block.text.trim()]
      .filter(Boolean)
      .join("\n\n")
      .slice(0, MAX_DRAFT_BLOCK_TEXT_LENGTH);
    const mergedBlock = { ...lastBlock, text: mergedText, statementIds: mergedStatementIds };
    return currentSections.map((sec, idx) =>
      idx === lastIdx ? { ...sec, blocks: [...sec.blocks.slice(0, -1), mergedBlock] } : sec
    );
  };

  const applyEditedBlockToSections = (
    sectionIndex: number,
    blockIndex: number,
    updatedBlock: DraftSectionInput["blocks"][number],
    nextHeading: string
  ) => {
    const sourceHeading = sections[sectionIndex]?.heading ?? "";
    const isMovingSection =
      Boolean(nextHeading) && normalizeHeading(nextHeading) !== normalizeHeading(sourceHeading);
    if (!isMovingSection) {
      return sections.map((sec, idx) =>
        idx === sectionIndex
          ? {
              ...sec,
              blocks: sec.blocks.map((blk, bIdx) => (bIdx === blockIndex ? updatedBlock : blk)),
            }
          : sec
      );
    }

    const withoutSource = sections
      .map((sec, idx) =>
        idx === sectionIndex
          ? { ...sec, blocks: sec.blocks.filter((_, bIdx) => bIdx !== blockIndex) }
          : sec
      )
      .filter((s) => s.blocks.length > 0);
    const targetIdx = withoutSource.findIndex(
      (s) => normalizeHeading(s.heading) === normalizeHeading(nextHeading)
    );
    if (targetIdx !== -1 && withoutSource[targetIdx].blocks.length < MAX_BLOCKS_PER_SECTION) {
      return withoutSource.map((sec, idx) =>
        idx === targetIdx ? { ...sec, blocks: [...sec.blocks, updatedBlock] } : sec
      );
    }
    if (targetIdx === -1 && withoutSource.length < MAX_DRAFT_SECTIONS) {
      const isExisting = existingH2Headings.some(
        (h) => normalizeHeading(h) === normalizeHeading(nextHeading)
      );
      return [
        ...withoutSource,
        {
          placement: isExisting ? ("existing_h2" as const) : ("new_h2" as const),
          heading: nextHeading,
          blocks: [updatedBlock],
        },
      ];
    }
    return appendBlockWithinCaps(withoutSource, updatedBlock, {
      placement: "new_h2",
      heading: nextHeading,
    });
  };

  const handleSaveBlockEdit = () => {
    if (!editingTarget) return;
    const trimmed = editText.trim();
    if (!trimmed) return;

    const { sectionIndex, blockIndex } = editingTarget;
    const sourceSection = sections[sectionIndex];
    const sourceBlock = sourceSection?.blocks[blockIndex];
    if (!sourceSection || !sourceBlock) return;

    const updatedBlock = buildUpdatedDraftBlock(sourceBlock, trimmed);
    const nextHeading =
      targetHeadingChoice === "__new__" ? customNewHeading.trim() : targetHeadingChoice;
    const nextSections = applyEditedBlockToSections(
      sectionIndex,
      blockIndex,
      updatedBlock,
      nextHeading
    );

    onChange({
      sections: nextSections,
      skipped,
      editedBlocks: countEditedBlocks(nextSections, originalBlockTextByKey),
      removedBlocks,
      restoredSkipped,
    });
    setEditingTarget(null);
  };

  const handleRemoveBlock = () => {
    if (!editingTarget) return;
    const { sectionIndex, blockIndex } = editingTarget;
    const targetSection = sections[sectionIndex];
    const targetBlock = targetSection?.blocks[blockIndex];
    if (!targetSection || !targetBlock) return;

    // Keep the section by heading, not index: an emptied section is filtered out below and indices shift
    setLastRemovedUndo({
      placement: targetSection.placement,
      heading: targetSection.heading,
      blockIndex,
      block: targetBlock,
    });
    const nextSections = sections
      .map((sec, idx) =>
        idx === sectionIndex
          ? { ...sec, blocks: sec.blocks.filter((_, bIdx) => bIdx !== blockIndex) }
          : sec
      )
      .filter((sec) => sec.blocks.length > 0);

    onChange({
      sections: nextSections,
      skipped,
      editedBlocks: countEditedBlocks(nextSections, originalBlockTextByKey),
      removedBlocks: removedBlocks + 1,
      restoredSkipped,
    });
    setEditingTarget(null);
  };

  const handleUndoRemove = () => {
    if (!lastRemovedUndo) return;
    const { placement, heading, blockIndex, block } = lastRemovedUndo;
    const nextSections = [...sections];
    const sectionIndex = nextSections.findIndex(
      (sec) => normalizeHeading(sec.heading) === normalizeHeading(heading)
    );
    if (sectionIndex !== -1) {
      const blocks = [...nextSections[sectionIndex].blocks];
      blocks.splice(Math.min(blockIndex, blocks.length), 0, block);
      nextSections[sectionIndex] = { ...nextSections[sectionIndex], blocks };
    } else {
      nextSections.push({ placement, heading, blocks: [block] });
    }
    setLastRemovedUndo(null);
    onChange({
      sections: nextSections,
      skipped,
      editedBlocks: countEditedBlocks(nextSections, originalBlockTextByKey),
      removedBlocks: Math.max(0, removedBlocks - 1),
      restoredSkipped,
    });
  };

  const handleRestoreSkipped = (statementId: string) => {
    const text = statementTextById[statementId]?.trim();
    if (!text) return;

    const restoredBlock = {
      subheading: null,
      text: text.slice(0, 600),
      statementIds: [statementId],
    };
    const nextSections = appendBlockWithinCaps(sections, restoredBlock, {
      placement: existingH2Headings[0] ? "existing_h2" : "new_h2",
      heading: existingH2Headings[0] || "Cập nhật mới",
    });

    const nextSkipped = skipped.filter((s) => s.statementId !== statementId);
    onChange({
      sections: nextSections,
      skipped: nextSkipped,
      editedBlocks,
      removedBlocks,
      restoredSkipped: restoredSkipped + 1,
    });
  };

  if (isLoading) {
    return (
      <div className="space-y-4 p-4 sm:p-5" aria-busy="true">
        <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2.5">
          <span className="text-xs font-medium text-muted-foreground">
            Cbot đang biên tập bản nháp...
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onSwitchToRaw}
            className="min-h-12 cursor-pointer rounded-full px-3 text-xs"
          >
            Dùng bản thô
          </Button>
        </div>
        <div className="space-y-3">
          <div className="h-6 w-48 animate-pulse rounded bg-muted" />
          <div className="h-20 w-full animate-pulse rounded-xl bg-muted/70" />
          <div className="h-20 w-full animate-pulse rounded-xl bg-muted/70" />
          <div className="h-16 w-full animate-pulse rounded-xl bg-muted/70" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card/95 px-4 py-2 backdrop-blur sm:px-5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={totalNewBlocks === 0}
          onClick={handleJumpNext}
          className="min-h-12 cursor-pointer gap-1.5 rounded-full px-3 text-xs font-medium tabular-nums"
        >
          <span>{totalNewBlocks} đoạn mới</span>
          <ArrowDown className="size-3.5" aria-hidden="true" />
        </Button>

        <span className="sr-only" aria-live="polite">
          {jumpAnnouncement}
        </span>

        {mode === "draft" && skipped.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setShowSkippedSheet(true)}
            className="min-h-12 cursor-pointer gap-1.5 rounded-full px-3 text-xs text-muted-foreground"
          >
            <Info className="size-3.5" aria-hidden="true" />
            <span>{skipped.length} ý bỏ qua</span>
          </Button>
        )}
      </div>

      <div className="space-y-3 p-4 sm:p-5">
        {mode === "raw" && (
          <div className="flex items-start gap-2 rounded-xl border border-border bg-muted/50 px-3 py-2.5 text-xs text-foreground">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-[var(--status-learning)]" aria-hidden="true" />
            <span>{RAW_REASON_LABELS[rawReason ?? "unavailable"]}</span>
          </div>
        )}

        {lastRemovedUndo && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs">
            <span className="text-muted-foreground">Đã bỏ 1 đoạn khỏi bản nháp.</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleUndoRemove}
              className="min-h-12 cursor-pointer gap-1 text-xs font-medium"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              <span>Hoàn tác</span>
            </Button>
          </div>
        )}

        {mode === "draft" && totalNewBlocks === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-muted/30 px-4 py-8 text-center">
            <p className="text-sm font-medium text-foreground">Bài đã có đủ các ý này</p>
            <p className="text-xs text-muted-foreground">
              Bạn có thể khôi phục ý đã bỏ qua hoặc chuyển các tin này sang Lưu trữ.
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={onArchiveInstead}
              className="min-h-12 cursor-pointer gap-1.5 rounded-full px-4 text-xs font-semibold"
            >
              <Archive className="size-3.5" aria-hidden="true" />
              <span>Lưu trữ thay vì Tổng hợp</span>
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            {sectionGroups.map((group) => {
              const expanded = isGroupExpanded(group);
              return (
                <section
                  key={group.id}
                  className="overflow-hidden rounded-xl border border-border bg-card"
                >
                  <Button
                    type="button"
                    variant="ghost"
                    aria-expanded={expanded}
                    onClick={() => toggleGroup(group)}
                    className="min-h-12 w-full cursor-pointer justify-between rounded-none px-3.5 py-2.5 text-left"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      {expanded ? (
                        <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      )}
                      <span className="truncate text-sm font-semibold text-foreground">
                        {group.heading}
                      </span>
                    </span>
                    {group.isNewSection && (
                      <span className="shrink-0 rounded-full bg-[var(--status-learning-bg)] px-2 py-0.5 text-xs font-medium text-[var(--status-learning)]">
                        (mục mới)
                      </span>
                    )}
                  </Button>

                  {expanded && (
                    <div className="space-y-2.5 border-t border-border px-3.5 py-3">
                      {group.existingHtml && (
                        <div
                          className="prose prose-sm max-w-none text-muted-foreground"
                          dangerouslySetInnerHTML={{ __html: group.existingHtml }}
                        />
                      )}

                      {group.draftSectionIndices.map((secIdx) => {
                        const sec = sections[secIdx];
                        if (!sec) return null;
                        return sec.blocks.map((block, blkIdx) => {
                          const domIdx = blockDomIndexMap.get(`${secIdx}-${blkIdx}`) ?? -1;
                          return (
                            <div
                              key={`${secIdx}-${blkIdx}-${block.statementIds.join("-")}`}
                              data-draft-block-idx={domIdx}
                              className={cn(
                                "rounded-r-lg border-l-4 border-[var(--status-learning)] bg-[var(--status-learning-bg)]/40 p-3",
                                activeBlockIdx === domIdx && "ring-2 ring-[var(--status-learning)]"
                              )}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="rounded bg-[var(--status-learning-bg)] px-1.5 py-0.5 text-xs font-semibold text-[var(--status-learning)]">
                                      Mới
                                    </span>
                                    <span className="text-xs text-muted-foreground tabular-nums">
                                      {formatBlockSourceLabel(block.statementIds, statementSourceById)}
                                    </span>
                                  </div>
                                  {block.subheading && (
                                    <h3 className="text-xs font-semibold text-foreground">
                                      {block.subheading}
                                    </h3>
                                  )}
                                  {renderDraftBlockContent(block)}
                                </div>

                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  aria-label="Tuỳ chọn đoạn"
                                  onClick={() => openBlockSheet(secIdx, blkIdx)}
                                  className="min-h-12 min-w-12 shrink-0 cursor-pointer rounded-full text-muted-foreground"
                                >
                                  <MoreHorizontal className="size-4" aria-hidden="true" />
                                </Button>
                              </div>
                            </div>
                          );
                        });
                      })}
                    </div>
                  )}
                </section>
              );
            })}

            {mode === "raw" && rawStatements.length > 0 && (
              <section className="space-y-2 rounded-xl border border-border bg-card p-3.5">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Đoạn mới nối cuối bài (bản thô)
                </h3>
                {rawStatements.map((st, idx) => (
                  <div
                    key={st.id}
                    data-draft-block-idx={idx}
                    className="rounded-r-lg border-l-4 border-[var(--status-learning)] bg-[var(--status-learning-bg)]/40 p-3"
                  >
                    <p className="text-sm leading-relaxed text-foreground">{st.text}</p>
                  </div>
                ))}
              </section>
            )}
          </div>
        )}
      </div>

      <Sheet
        open={Boolean(editingTarget)}
        onClose={() => setEditingTarget(null)}
        side="bottom"
        label="Tuỳ chọn đoạn"
        className="roadmap-theme"
      >
        <div className="space-y-4 p-4 sm:p-5">
          <div className="space-y-1.5">
            <label htmlFor="draft-block-editor" className="text-xs font-semibold text-foreground">
              Sửa đoạn
            </label>
            <textarea
              id="draft-block-editor"
              rows={4}
              maxLength={MAX_DRAFT_BLOCK_TEXT_LENGTH}
              value={editText}
              onChange={(e) => setEditText(e.target.value)}
              className="w-full rounded-xl border border-border bg-background p-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="draft-block-section" className="text-xs font-semibold text-foreground">
              Đổi mục
            </label>
            <select
              id="draft-block-section"
              value={targetHeadingChoice}
              onChange={(e) => setTargetHeadingChoice(e.target.value)}
              className="min-h-12 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
            >
              {existingH2Headings.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
              {sections
                .filter((s) => !existingH2Headings.some((h) => normalizeHeading(h) === normalizeHeading(s.heading)))
                .map((s) => (
                  <option key={s.heading} value={s.heading}>
                    {s.heading}
                  </option>
                ))}
              <option value="__new__">Mục mới…</option>
            </select>
            {targetHeadingChoice === "__new__" && (
              <input
                type="text"
                maxLength={120}
                placeholder="Nhập tiêu đề mục mới"
                value={customNewHeading}
                onChange={(e) => setCustomNewHeading(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground"
              />
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <Button
              type="button"
              variant="destructive"
              onClick={handleRemoveBlock}
              className="min-h-12 cursor-pointer rounded-full text-xs font-semibold"
            >
              Bỏ khối
            </Button>
            <Button
              type="button"
              disabled={!editText.trim()}
              onClick={handleSaveBlockEdit}
              className="min-h-12 cursor-pointer rounded-full text-xs font-semibold"
            >
              Lưu đoạn
            </Button>
          </div>
        </div>
      </Sheet>

      <Sheet
        open={showSkippedSheet}
        onClose={() => setShowSkippedSheet(false)}
        side="bottom"
        label="Ý đã bỏ qua"
        className="roadmap-theme"
      >
        <div className="space-y-3 p-4 sm:p-5">
          <h3 className="text-sm font-semibold text-foreground">
            Ý đã bỏ qua ({skipped.length})
          </h3>
          <div className="max-h-72 space-y-2.5 overflow-y-auto">
            {skipped.map((item) => (
              <div
                key={item.statementId}
                className="flex items-start justify-between gap-3 rounded-xl border border-border bg-muted/30 p-3"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <span className="inline-block rounded bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                    {SKIP_REASON_LABELS[item.reason]}
                  </span>
                  <p className="text-xs leading-relaxed text-foreground">
                    {statementTextById[item.statementId] ?? item.statementId}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleRestoreSkipped(item.statementId)}
                  className="min-h-12 shrink-0 cursor-pointer rounded-full px-3 text-xs font-medium"
                >
                  Khôi phục
                </Button>
              </div>
            ))}
          </div>
        </div>
      </Sheet>
    </div>
  );
}
