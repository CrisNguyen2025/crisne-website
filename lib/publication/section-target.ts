import { prisma } from "@/lib/prisma";
import { notifyRoadmapChanged } from "@/lib/roadmap/rag-reindex";
import { sectionsInOrder } from "@/lib/roadmap/sections";
import { normalizeTitle } from "@/lib/roadmap/titles";

function loadSectionRows(roadmapId: string) {
  return prisma.roadmapSection.findMany({
    where: { roadmapId },
    orderBy: { order: "asc" },
    select: { id: true, title: true, order: true },
  });
}

export async function findSectionId(roadmapId: string, title: string): Promise<string | null> {
  const wanted = normalizeTitle(title);
  const rows = await loadSectionRows(roadmapId);
  return rows.find((row) => normalizeTitle(row.title) === wanted)?.id ?? null;
}

/**
 * A Section link needs a `RoadmapSection` row, which older Sections lack. Rows are created for every
 * Section that has none, in the order shown now: adding only the wanted one would move it first.
 * Returns null when the Topic has no such Section.
 */
export async function ensureSectionId(roadmapId: string, title: string): Promise<string | null> {
  const wanted = normalizeTitle(title);
  const rows = await loadSectionRows(roadmapId);
  const existing = rows.find((row) => normalizeTitle(row.title) === wanted);
  if (existing) return existing.id;

  const items = await prisma.roadmapItem.findMany({
    where: { roadmapId },
    orderBy: { order: "asc" },
    select: { section: true },
  });
  if (!items.some((item) => item.section && normalizeTitle(item.section) === wanted)) return null;

  const known = new Set(rows.map((row) => normalizeTitle(row.title)));
  const missing = sectionsInOrder(items, rows).filter(
    (name): name is string => name !== null && !known.has(normalizeTitle(name))
  );
  const lastOrder = rows.reduce((max, row) => Math.max(max, row.order), 0);
  const created = await prisma.$transaction(
    missing.map((title, index) =>
      prisma.roadmapSection.create({
        data: { roadmapId, title, order: lastOrder + index + 1 },
        select: { id: true, title: true },
      })
    )
  );
  notifyRoadmapChanged();
  return created.find((row) => normalizeTitle(row.title) === wanted)?.id ?? null;
}
