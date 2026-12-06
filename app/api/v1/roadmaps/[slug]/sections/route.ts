import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { isMissingTableError } from '@/lib/provenance/relations';
import { findTopic } from '@/lib/roadmap/resolveRoadmap';
import { requireWriteAccess } from '@/lib/auth/write-access';
import { notifyRoadmapChanged } from '@/lib/roadmap/rag-reindex';
import { normalizeTitle } from '@/lib/roadmap/duplicates';
import {
  CreateSectionSchema,
  RenameSectionSchema,
  ReorderSectionsSchema,
  parseJsonBody,
} from '@/lib/roadmap/schemas';
import { sectionSpelling, sectionsInOrder } from '@/lib/roadmap/sections';

interface RouteContext {
  params: Promise<{ slug: string }>;
}

export const dynamic = 'force-dynamic';

async function loadExplicitSections(roadmapId: string) {
  if (typeof prisma.roadmapSection?.findMany !== 'function') return [];
  try {
    return await prisma.roadmapSection.findMany({
      where: { roadmapId },
      orderBy: { order: 'asc' },
    });
  } catch (error) {
    if (isMissingTableError(error, 'RoadmapSection')) return [];
    throw error;
  }
}

export async function GET(_req: NextRequest, context: RouteContext) {
  try {
    const { slug } = await context.params;
    const topic = await findTopic(slug);
    if (!topic) return NextResponse.json({ error: 'Roadmap not found' }, { status: 404 });

    const [explicit, items] = await Promise.all([
      loadExplicitSections(topic.id),
      prisma.roadmapItem.findMany({
        where: { roadmapId: topic.id },
        orderBy: { order: 'asc' },
        select: { section: true },
      }),
    ]);

    return NextResponse.json({
      sections: sectionsInOrder(items, explicit),
      sectionRecords: explicit.map((s) => ({
        id: s.id,
        title: s.title,
        description: s.description,
        order: s.order,
      })),
    });
  } catch (error) {
    console.error('[API GET /api/v1/roadmaps/[slug]/sections] Error:', error);
    return NextResponse.json({ error: 'Failed to load sections' }, { status: 500 });
  }
}

export async function POST(req: NextRequest, context: RouteContext) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  try {
    const { slug } = await context.params;
    const parsed = await parseJsonBody(req, CreateSectionSchema);
    if (!parsed.ok) return parsed.response;

    const topic = await findTopic(slug);
    if (!topic) return NextResponse.json({ error: 'Roadmap not found' }, { status: 404 });

    const existing = await loadExplicitSections(topic.id);
    const wantedKey = normalizeTitle(parsed.data.title);
    const duplicate = existing.find((s) => normalizeTitle(s.title) === wantedKey);
    if (duplicate) {
      return NextResponse.json(
        { error: `Section "${duplicate.title}" already exists in this topic` },
        { status: 409 }
      );
    }

    const nextOrder = existing.reduce((max, s) => Math.max(max, s.order ?? 0), 0) + 1;
    const created = await prisma.roadmapSection.create({
      data: {
        roadmapId: topic.id,
        title: parsed.data.title.trim().replace(/\s+/g, ' '),
        description: parsed.data.description ?? null,
        order: nextOrder,
      },
    });

    notifyRoadmapChanged();
    return NextResponse.json(
      {
        section: {
          id: created.id,
          title: created.title,
          description: created.description,
          order: created.order,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('[API POST /api/v1/roadmaps/[slug]/sections] Error:', error);
    return NextResponse.json({ error: 'Failed to create section' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest, context: RouteContext) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  try {
    const { slug } = await context.params;
    const parsed = await parseJsonBody(req, ReorderSectionsSchema);
    if (!parsed.ok) return parsed.response;

    const topic = await findTopic(slug);
    if (!topic) return NextResponse.json({ error: 'Roadmap not found' }, { status: 404 });

    const existing = await loadExplicitSections(topic.id);
    const validIds = new Set(existing.map((s) => s.id));
    const orderedIds = parsed.data.orderedSectionIds.filter((id) => validIds.has(id));
    if (orderedIds.length === 0) {
      return NextResponse.json({ error: 'No matching sections in this topic' }, { status: 400 });
    }

    await Promise.all(
      orderedIds.map((id, idx) =>
        prisma.roadmapSection.update({
          where: { id },
          data: { order: idx + 1 },
        })
      )
    );

    notifyRoadmapChanged();
    return NextResponse.json({ success: true, reordered: orderedIds.length });
  } catch (error) {
    console.error('[API PUT /api/v1/roadmaps/[slug]/sections] Error:', error);
    return NextResponse.json({ error: 'Failed to reorder sections' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest, context: RouteContext) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  try {
    const { slug } = await context.params;
    const parsed = await parseJsonBody(req, RenameSectionSchema);
    if (!parsed.ok) return parsed.response;
    const { from, to } = parsed.data;

    const topic = await findTopic(slug);
    if (!topic) return NextResponse.json({ error: 'Roadmap not found' }, { status: 404 });

    const [items, explicit] = await Promise.all([
      prisma.roadmapItem.findMany({ where: { roadmapId: topic.id } }),
      loadExplicitSections(topic.id),
    ]);
    const fromKey = normalizeTitle(from);
    const others = [
      ...explicit.map((s) => s.title),
      ...items.map((i) => i.section).filter((s): s is string => Boolean(s)),
    ];
    const target = sectionSpelling(others, to);
    const moving = items.filter((i) => i.section && normalizeTitle(i.section) === fromKey);
    const matchingExplicit = explicit.find((s) => normalizeTitle(s.title) === fromKey);

    if (moving.length === 0 && !matchingExplicit) {
      return NextResponse.json({ error: `No section "${from}" in this topic` }, { status: 404 });
    }

    if (matchingExplicit && target && typeof prisma.roadmapSection?.update === 'function') {
      const targetExisting = explicit.find(
        (s) => s.id !== matchingExplicit.id && normalizeTitle(s.title) === normalizeTitle(target)
      );
      if (targetExisting) {
        await prisma.roadmapSection.delete?.({ where: { id: matchingExplicit.id } });
      } else {
        await prisma.roadmapSection.update({
          where: { id: matchingExplicit.id },
          data: { title: target },
        });
      }
    }

    if (moving.length > 0) {
      await prisma.roadmapItem.updateMany({
        where: { id: { in: moving.map((i) => i.id) } },
        data: { section: target },
      });
    }

    notifyRoadmapChanged();
    return NextResponse.json({ success: true, renamed: moving.length, section: target });
  } catch (error) {
    console.error('[API PATCH /api/v1/roadmaps/[slug]/sections] Error:', error);
    return NextResponse.json({ error: 'Failed to rename section' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, context: RouteContext) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  try {
    const { slug } = await context.params;
    const section = req.nextUrl.searchParams.get('section');
    if (typeof section !== 'string' || !section.trim()) {
      return NextResponse.json({ error: 'section is required' }, { status: 400 });
    }

    const topic = await findTopic(slug);
    if (!topic) return NextResponse.json({ error: 'Roadmap not found' }, { status: 404 });

    const [items, explicit] = await Promise.all([
      prisma.roadmapItem.findMany({ where: { roadmapId: topic.id } }),
      loadExplicitSections(topic.id),
    ]);
    const targetKey = normalizeTitle(section);
    const moving = items.filter((i) => i.section && normalizeTitle(i.section) === targetKey);
    const matchingExplicit = explicit.find((s) => normalizeTitle(s.title) === targetKey);

    if (moving.length === 0 && !matchingExplicit) {
      return NextResponse.json({ error: `No section "${section}" in this topic` }, { status: 404 });
    }

    if (matchingExplicit && typeof prisma.roadmapSection?.delete === 'function') {
      await prisma.roadmapSection.delete({ where: { id: matchingExplicit.id } });
    }

    if (moving.length > 0) {
      await prisma.roadmapItem.updateMany({
        where: { id: { in: moving.map((i) => i.id) } },
        data: { section: null },
      });
    }

    notifyRoadmapChanged();
    return NextResponse.json({ success: true, dissolved: moving.length });
  } catch (error) {
    console.error('[API DELETE /api/v1/roadmaps/[slug]/sections] Error:', error);
    return NextResponse.json({ error: 'Failed to dissolve section' }, { status: 500 });
  }
}
