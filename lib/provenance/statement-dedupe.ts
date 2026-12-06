import type { NewsItemDto } from "@/lib/news/schemas";
import type { MatchLessonsResponseDto } from "@/lib/provenance/relations";
import {
  MAX_STATEMENTS_PER_BATCH,
  MAX_STATEMENTS_PER_INTEGRATION,
} from "@/lib/provenance/schemas";

export interface StatementDraft {
  original: string;
  text: string;
  isSelected: boolean;
  kind?: "takeaway" | "caveat";
  analysisLabel?: string;
  isLowSignal?: boolean;
  duplicateOfTitle?: string | null;
}

const STOPWORDS = new Set([
  "va",
  "cua",
  "trong",
  "cho",
  "voi",
  "the",
  "and",
  "for",
  "with",
  "from",
  "how",
  "what",
  "bai",
  "hoc",
  "huong",
  "dan",
  "tong",
  "quan",
  "nhung",
  "cac",
  "mot",
  "khi",
  "nay",
  "tren",
  "qua",
  "den",
  "tu",
  "ve",
  "nhu",
  "de",
  "tai",
  "duoc",
  "la",
  "gi",
]);

const LOW_SIGNAL_PATTERNS = [
  /subscribe\s+to\s+(?:our|my)\s+newsletter/i,
  /like\s+and\s+subscribe/i,
  /smash\s+that\s+like/i,
  /follow\s+(?:me|de\s+xem)/i,
  /comment\s+below/i,
  /link\s+(?:in|o)\s+bio/i,
  /gio\s+hang/i,
  /dang\s+ky\s+kenh/i,
  /xem\s+them\s+tai/i,
  /sponsored\s+by/i,
  /tai\s+tro\s+boi/i,
  /ma\s+giam\s+gia/i,
  /^(?:tom\s+lai|nhin\s+chung|ro\s+rang|ket\s+luan)[,:.\s]/i,
];

const NEWS_TAG_PREFIXES = ["[hot]", "[new]", "[tin moi]", "[release]", "[update]", "[video]", "[guide]"];
const NEWS_COLON_PREFIXES = ["breaking:", "tin moi:", "cap nhat:", "huong dan:", "huong dan chi tiet:", "review:", "gioi thieu:"];
const TRAILING_SEPARATORS = [" | ", " - ", " – ", " — "];

function foldText(text: string): string {
  return text
    .toLowerCase()
    .replace(/đ/g, "d")
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "");
}

function tokenizeStatement(text: string): Set<string> {
  const tokens = foldText(text).match(/[a-z0-9.+#-]{2,}/g) ?? [];
  return new Set(tokens.filter((tok) => !STOPWORDS.has(tok)));
}

const ALL_NEWS_PREFIXES = [...NEWS_TAG_PREFIXES, ...NEWS_COLON_PREFIXES];

function stripOneNewsPrefix(text: string): string | null {
  const folded = foldText(text);
  const match = ALL_NEWS_PREFIXES.find((prefix) => folded.startsWith(prefix));
  return match ? text.slice(match.length).trim() : null;
}

function stripNewsTitleAffixes(rawTitle: string): string {
  let current = rawTitle.trim();
  while (current) {
    const next = stripOneNewsPrefix(current);
    if (next === null) break;
    current = next;
  }
  for (const sep of TRAILING_SEPARATORS) {
    const idx = current.lastIndexOf(sep);
    if (idx > 6 && current.length - idx - sep.length <= 36) {
      return current.slice(0, idx).trim();
    }
  }
  return current;
}

export function isLowSignalStatement(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  if (trimmed.length < 12 && !/[A-Za-z0-9]{3,}/.test(trimmed)) return true;
  const folded = foldText(trimmed);
  return LOW_SIGNAL_PATTERNS.some((pattern) => pattern.test(folded));
}

function areStatementsOverlapping(tokensA: Set<string>, tokensB: Set<string>): boolean {
  if (tokensA.size < 3 || tokensB.size < 3) return false;
  let shared = 0;
  for (const tok of tokensA) {
    if (tokensB.has(tok)) shared += 1;
  }
  const union = tokensA.size + tokensB.size - shared;
  if (union === 0) return false;
  if (shared / union >= 0.65) return true;
  const minSize = Math.min(tokensA.size, tokensB.size);
  return shared / minSize >= 0.8;
}

export function stripEmphasisMarkers(text: string): string {
  return text.replace(/\*\*/g, "").trim();
}

export function buildRawDrafts(
  takeaways: string[],
  fallbackTldr?: string | null,
  maxPerSource = 20
): StatementDraft[] {
  const cleaned = takeaways.map(stripEmphasisMarkers).filter(Boolean).slice(0, maxPerSource);
  if (cleaned.length > 0) {
    return cleaned.map((text) => ({ original: text, text, isSelected: true }));
  }
  const cleanTldr = fallbackTldr ? stripEmphasisMarkers(fallbackTldr) : "";
  return cleanTldr ? [{ original: cleanTldr, text: cleanTldr, isSelected: true }] : [];
}

interface DraftRef {
  itemId: string;
  itemTitle: string;
  draftIndex: number;
  tokens: Set<string>;
}

function collectSingleItemDrafts(item: NewsItemDto): StatementDraft[] {
  const baseDrafts: StatementDraft[] = buildRawDrafts(item.takeaways, item.tldr).map((draft) => ({
    ...draft,
    kind: "takeaway" as const,
  }));
  const baseTokens = baseDrafts.map((d) => tokenizeStatement(d.text));
  for (const rawCaveat of item.summaryMeta?.caveats ?? []) {
    const cleanCaveat = stripEmphasisMarkers(rawCaveat);
    if (!cleanCaveat) continue;
    const caveatTokens = tokenizeStatement(cleanCaveat);
    if (baseTokens.some((tok) => areStatementsOverlapping(caveatTokens, tok))) continue;
    baseTokens.push(caveatTokens);
    baseDrafts.push({
      original: cleanCaveat,
      text: cleanCaveat,
      isSelected: true,
      kind: "caveat",
    });
  }
  return baseDrafts;
}

function resolveAnalysisRunPoints(run: { takeaways: string[]; tldr: string | null }): string[] {
  if (run.takeaways.length > 0) return run.takeaways;
  return run.tldr ? [run.tldr] : [];
}

function upsertMergedDraftCandidate(
  merged: StatementDraft[],
  mergedTokens: Set<string>[],
  rawText: string,
  kind: "takeaway" | "caveat",
  label: string
): void {
  const clean = stripEmphasisMarkers(rawText);
  if (!clean) return;
  const tokens = tokenizeStatement(clean);
  const dupIdx = mergedTokens.findIndex((prev) => areStatementsOverlapping(tokens, prev));
  if (dupIdx !== -1) {
    if (clean.length > merged[dupIdx].text.length) {
      merged[dupIdx] = {
        ...merged[dupIdx],
        original: clean,
        text: clean,
        analysisLabel: label,
      };
      mergedTokens[dupIdx] = tokens;
    }
    return;
  }
  merged.push({
    original: clean,
    text: clean,
    isSelected: true,
    kind,
    analysisLabel: label,
  });
  mergedTokens.push(tokens);
}

function collectMergedAnalysesDrafts(item: NewsItemDto): StatementDraft[] {
  const runs = item.analyses ?? [];
  if (runs.length <= 1) {
    return collectSingleItemDrafts(item);
  }

  const orderedRuns = [...runs].sort((a, b) => Number(b.isActive) - Number(a.isActive));
  const merged: StatementDraft[] = [];
  const mergedTokens: Set<string>[] = [];

  for (const run of orderedRuns) {
    for (const point of resolveAnalysisRunPoints(run)) {
      upsertMergedDraftCandidate(merged, mergedTokens, point, "takeaway", run.label);
    }
    for (const caveat of run.summaryMeta?.caveats ?? []) {
      upsertMergedDraftCandidate(merged, mergedTokens, caveat, "caveat", run.label);
    }
  }

  return merged;
}

function initDraftsForItem(item: NewsItemDto): { drafts: StatementDraft[]; filtered: number } {
  const baseDrafts = collectMergedAnalysesDrafts(item);
  const hasMultiple = baseDrafts.length > 1;
  let filtered = 0;
  let selectedSoFar = 0;
  const drafts = baseDrafts.map((draft) => {
    const lowSignal = isLowSignalStatement(draft.text);
    let isSelected = draft.isSelected && !(lowSignal && hasMultiple);
    if (isSelected && selectedSoFar >= MAX_STATEMENTS_PER_INTEGRATION) {
      isSelected = false;
    }
    if (isSelected) selectedSoFar += 1;
    if (!lowSignal) return { ...draft, isSelected };
    if (hasMultiple) {
      filtered += 1;
      return { ...draft, isSelected: false, isLowSignal: true };
    }
    return { ...draft, isSelected, isLowSignal: true };
  });
  return { drafts, filtered };
}

function resolveDraftCollision(
  item: NewsItemDto,
  idx: number,
  draft: StatementDraft,
  tokens: Set<string>,
  keptRefs: DraftRef[],
  nextDrafts: Record<string, StatementDraft[]>,
  newlyPreparedSet: Set<string>
): number {
  const conflictIdx = keptRefs.findIndex((prev) => areStatementsOverlapping(tokens, prev.tokens));
  if (conflictIdx === -1) {
    keptRefs.push({ itemId: item.id, itemTitle: item.title, draftIndex: idx, tokens });
    return 0;
  }

  const prevRef = keptRefs[conflictIdx];
  const prevDraft = nextDrafts[prevRef.itemId][prevRef.draftIndex];
  if (newlyPreparedSet.has(prevRef.itemId) && draft.text.length > prevDraft.text.length) {
    nextDrafts[prevRef.itemId][prevRef.draftIndex] = {
      ...prevDraft,
      isSelected: false,
      duplicateOfTitle: item.title,
    };
    keptRefs[conflictIdx] = { itemId: item.id, itemTitle: item.title, draftIndex: idx, tokens };
    return 1;
  }

  nextDrafts[item.id][idx] = {
    ...draft,
    isSelected: false,
    duplicateOfTitle: prevRef.itemTitle,
  };
  return 1;
}

function trimSelectionFromTail(
  selectedItems: NewsItemDto[],
  nextDrafts: Record<string, StatementDraft[]>,
  selectedCount: number,
  maxSelected: number,
  onlyNewSet: Set<string> | null
): number {
  let count = selectedCount;
  for (let i = selectedItems.length - 1; i >= 0 && count > maxSelected; i--) {
    const item = selectedItems[i];
    if (onlyNewSet && !onlyNewSet.has(item.id)) continue;
    const list = nextDrafts[item.id] ?? [];
    for (let j = list.length - 1; j >= 0 && count > maxSelected; j--) {
      if (list[j].isSelected) {
        list[j] = { ...list[j], isSelected: false };
        count -= 1;
      }
    }
  }
  return count;
}

function enforceSelectionCap(
  selectedItems: NewsItemDto[],
  nextDrafts: Record<string, StatementDraft[]>,
  newlyPreparedSet: Set<string>,
  maxSelected: number
): void {
  let selectedCount = selectedItems.reduce(
    (sum, item) => sum + (nextDrafts[item.id] ?? []).filter((d) => d.isSelected).length,
    0
  );
  if (selectedCount <= maxSelected) return;
  selectedCount = trimSelectionFromTail(
    selectedItems,
    nextDrafts,
    selectedCount,
    maxSelected,
    newlyPreparedSet
  );
  if (selectedCount > maxSelected) {
    trimSelectionFromTail(selectedItems, nextDrafts, selectedCount, maxSelected, null);
  }
}

export function prepareBatchStatementDrafts(
  selectedItems: NewsItemDto[],
  existingDraftsByItemId: Record<string, StatementDraft[]>,
  maxSelected = MAX_STATEMENTS_PER_BATCH
): { draftsByItemId: Record<string, StatementDraft[]>; autoFilteredCount: number } {
  const nextDrafts: Record<string, StatementDraft[]> = {};
  const newlyPreparedSet = new Set<string>();
  let autoFilteredCount = 0;

  for (const item of selectedItems) {
    const existing = existingDraftsByItemId[item.id];
    if (existing) {
      nextDrafts[item.id] = existing;
      continue;
    }
    const init = initDraftsForItem(item);
    nextDrafts[item.id] = init.drafts;
    autoFilteredCount += init.filtered;
    newlyPreparedSet.add(item.id);
  }

  const keptRefs: DraftRef[] = [];
  for (const item of selectedItems) {
    const list = nextDrafts[item.id] ?? [];
    const isNewItem = newlyPreparedSet.has(item.id);
    for (let idx = 0; idx < list.length; idx++) {
      const draft = list[idx];
      if (!draft.isSelected) continue;
      const tokens = tokenizeStatement(draft.text);
      if (!isNewItem) {
        keptRefs.push({ itemId: item.id, itemTitle: item.title, draftIndex: idx, tokens });
        continue;
      }
      autoFilteredCount += resolveDraftCollision(
        item,
        idx,
        draft,
        tokens,
        keptRefs,
        nextDrafts,
        newlyPreparedSet
      );
    }
  }

  enforceSelectionCap(selectedItems, nextDrafts, newlyPreparedSet, maxSelected);
  return { draftsByItemId: nextDrafts, autoFilteredCount };
}

export interface TargetSuggestionResolution {
  mode: "create_lesson" | "append_to_lesson";
  topicMode: "existing" | "new_topic";
  topicSlug: string;
  newTopicTitle: string;
  section: string;
  lessonId: string;
}

export interface MixedTopicsWarning {
  isMixed: boolean;
  topics: Array<{ slug: string; title: string; count: number }>;
}

export function detectMixedTopics(
  selectedItems: NewsItemDto[],
  matchByItemId: Record<string, MatchLessonsResponseDto>
): MixedTopicsWarning {
  const counts = new Map<string, { slug: string; title: string; count: number }>();
  for (const item of selectedItems) {
    const match = matchByItemId[item.id];
    const slug = match?.suggestedTopicSlug?.trim();
    if (!slug) continue;
    const prev = counts.get(slug);
    if (prev) {
      prev.count += 1;
    } else {
      counts.set(slug, {
        slug,
        title: match.suggestedTopicTitle?.trim() || slug,
        count: 1,
      });
    }
  }
  const topics = Array.from(counts.values()).sort((a, b) => b.count - a.count);
  return { isMixed: topics.length >= 2, topics };
}

function findAppendTarget(
  selectedItems: NewsItemDto[],
  matchByItemId: Record<string, MatchLessonsResponseDto>,
  majorityTopicSlug: string | null
): TargetSuggestionResolution | null {
  const candidates = new Map<
    string,
    { count: number; target: TargetSuggestionResolution }
  >();
  for (const item of selectedItems) {
    const match = matchByItemId[item.id];
    const top = match?.matches[0];
    const isAppendAction =
      match?.recommendedAction === "append_update" ||
      match?.recommendedAction === "append_existing";
    if (!top || (!top.versionUpdateHint && !top.duplicateWarning && !isAppendAction)) continue;

    const resolvedTopicSlug = top.topicSlug || match?.suggestedTopicSlug || "";
    const existing = candidates.get(top.lessonId);
    if (existing) {
      existing.count += 1;
    } else {
      candidates.set(top.lessonId, {
        count: 1,
        target: {
          mode: "append_to_lesson",
          topicMode: "existing",
          topicSlug: resolvedTopicSlug,
          newTopicTitle: "",
          section: top.section ?? match?.suggestedSection ?? "",
          lessonId: top.lessonId,
        },
      });
    }
  }
  if (candidates.size === 0) return null;
  const sorted = Array.from(candidates.values()).sort((a, b) => b.count - a.count);
  for (const entry of sorted) {
    if (
      selectedItems.length === 1 ||
      !majorityTopicSlug ||
      entry.target.topicSlug === majorityTopicSlug ||
      entry.count >= Math.ceil(selectedItems.length / 2)
    ) {
      return entry.target;
    }
  }
  return null;
}

function pickTopKey(counts: Map<string, number>): string {
  let bestKey = "";
  let bestScore = -1;
  for (const [key, score] of counts.entries()) {
    if (score > bestScore) {
      bestScore = score;
      bestKey = key;
    }
  }
  return bestKey;
}

function voteMajorityTopicTarget(
  selectedItems: NewsItemDto[],
  matchByItemId: Record<string, MatchLessonsResponseDto>
): TargetSuggestionResolution | null {
  const topicScores = new Map<string, number>();
  const sectionVotesByTopic = new Map<string, Map<string, number>>();

  for (const item of selectedItems) {
    const match = matchByItemId[item.id];
    const slug = match?.suggestedTopicSlug;
    if (!slug) continue;
    const weight = 10 + Math.max(0.1, match.confidence ?? 0.5);
    topicScores.set(slug, (topicScores.get(slug) ?? 0) + weight);
    if (match.suggestedSection) {
      const secMap = sectionVotesByTopic.get(slug) ?? new Map<string, number>();
      secMap.set(match.suggestedSection, (secMap.get(match.suggestedSection) ?? 0) + 1);
      sectionVotesByTopic.set(slug, secMap);
    }
  }

  if (topicScores.size === 0) return null;
  const bestSlug = pickTopKey(topicScores);
  const secMap = sectionVotesByTopic.get(bestSlug);
  return {
    mode: "create_lesson",
    topicMode: "existing",
    topicSlug: bestSlug,
    newTopicTitle: "",
    section: secMap ? pickTopKey(secMap) : "",
    lessonId: "",
  };
}

function resolveNewGroupTarget(
  selectedItems: NewsItemDto[],
  matchByItemId: Record<string, MatchLessonsResponseDto>
): TargetSuggestionResolution {
  const firstNewGroup = selectedItems
    .map((it) => matchByItemId[it.id]?.suggestedNewGroup)
    .find(Boolean);

  if (!firstNewGroup) {
    return {
      mode: "create_lesson",
      topicMode: "existing",
      topicSlug: "",
      newTopicTitle: "",
      section: "",
      lessonId: "",
    };
  }
  if (firstNewGroup.kind === "new_section" && firstNewGroup.topicSlug) {
    return {
      mode: "create_lesson",
      topicMode: "existing",
      topicSlug: firstNewGroup.topicSlug,
      newTopicTitle: "",
      section: firstNewGroup.section ?? "",
      lessonId: "",
    };
  }
  return {
    mode: "create_lesson",
    topicMode: "new_topic",
    topicSlug: "",
    newTopicTitle: firstNewGroup.topicTitle || firstNewGroup.groupLabel,
    section: firstNewGroup.section ?? "",
    lessonId: "",
  };
}

export function pickMajorityTarget(
  selectedItems: NewsItemDto[],
  matchByItemId: Record<string, MatchLessonsResponseDto>
): TargetSuggestionResolution {
  const majorityTopic = voteMajorityTopicTarget(selectedItems, matchByItemId);
  return (
    findAppendTarget(selectedItems, matchByItemId, majorityTopic?.topicSlug ?? null) ??
    majorityTopic ??
    resolveNewGroupTarget(selectedItems, matchByItemId)
  );
}

export function deriveLessonTitle(
  selectedItems: NewsItemDto[],
  matchByItemId: Record<string, MatchLessonsResponseDto>
): string {
  for (const item of selectedItems) {
    const suggested = matchByItemId[item.id]?.suggestedLessonTitle?.trim();
    if (suggested) return suggested;
  }
  const raw = selectedItems[0]?.title?.trim() ?? "";
  if (!raw) return "";
  const cleaned = stripNewsTitleAffixes(raw);
  return (cleaned || raw).slice(0, 120);
}
