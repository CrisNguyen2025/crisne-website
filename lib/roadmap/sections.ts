import type { ChecklistItem, SectionGroup } from './types';
import { normalizeTitle } from './titles';

/**
 * The spelling a section already has in its topic, so "rag" and "RAG " are one section (ADR-0009).
 * Blank input means no section. A new name is trimmed and its inner spaces collapsed.
 */
export function sectionSpelling(existing: (string | null | undefined)[], input: string | null | undefined): string | null {
  const cleaned = (input ?? '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return null;
  const wanted = normalizeTitle(cleaned);
  const found = existing.find((s): s is string => Boolean(s) && normalizeTitle(s as string) === wanted);
  return found ?? cleaned;
}

function sectionsFromItemsOnly(items: { section: string | null }[]): (string | null)[] {
  const seen = new Map<string, string | null>();
  for (const item of items) {
    const key = item.section ? normalizeTitle(item.section) : '';
    if (!seen.has(key)) seen.set(key, item.section);
  }
  return [...seen.values()];
}

function addExplicitSectionTitles(
  seen: Map<string, string | null>,
  explicitSections: { title: string; order?: number }[]
): void {
  const sortedExplicit = [...explicitSections].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  for (const sec of sortedExplicit) {
    const cleaned = sec.title.trim();
    if (!cleaned) continue;
    const key = normalizeTitle(cleaned);
    if (!seen.has(key)) seen.set(key, cleaned);
  }
}

/**
 * Section names of a topic in explicit chapter order (ADR-0024) when `explicitSections` are provided,
 * falling back to first-appearance item order (ADR-0009); `null` appears once if any lesson has none.
 */
export function sectionsInOrder(
  items: { section: string | null }[],
  explicitSections?: { title: string; order?: number }[]
): (string | null)[] {
  if (!explicitSections || explicitSections.length === 0) {
    return sectionsFromItemsOnly(items);
  }

  const seen = new Map<string, string | null>();
  if (items.length > 0 && !items[0].section) {
    seen.set('', null);
  }
  addExplicitSectionTitles(seen, explicitSections);

  for (const item of items) {
    const key = item.section ? normalizeTitle(item.section) : '';
    if (!seen.has(key)) seen.set(key, item.section);
  }
  return [...seen.values()];
}

export function groupBySection(items: ChecklistItem[], sections: (string | null)[]): SectionGroup[] {
  return sections.map((section) => {
    const sectionKey = section ? normalizeTitle(section) : '';
    return {
      section,
      items: items.filter((item) => (item.section ? normalizeTitle(item.section) : '') === sectionKey),
    };
  });
}
