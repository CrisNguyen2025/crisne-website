import { prisma } from "@/lib/prisma";
import { sectionsInOrder } from "@/lib/roadmap/sections";
import { normalizeTitle } from "@/lib/roadmap/titles";
import type { CollectionTarget } from "./service";

export interface ScopeLesson {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  section: string | null;
}

export interface PublicationScope {
  title: string;
  description: string | null;
  /** Set for a Section link only: the Topic it belongs to. */
  topicTitle: string | null;
  /** Lessons the link opens, in the order the Owner sees them. */
  lessons: ScopeLesson[];
}

export type PublicOutlineLesson = Pick<ScopeLesson, "slug" | "title" | "description">;

export interface PublicOutlineGroup {
  section: string | null;
  lessons: PublicOutlineLesson[];
}

/** Read-only allowlist view of a Topic or Section link (ADR-0037). */
export interface PublicOutlineDto {
  title: string;
  description: string | null;
  topicTitle: string | null;
  groups: PublicOutlineGroup[];
  lessonCount: number;
}

const sectionKey = (section: string | null): string => (section ? normalizeTitle(section) : "");

/** Every Lesson of a Topic that has content, grouped the way the Topic page groups them. */
async function loadTopicScope(roadmapId: string): Promise<PublicationScope | null> {
  const [topic, withContent] = await Promise.all([
    prisma.roadmap.findUnique({
      where: { id: roadmapId },
      select: {
        title: true,
        description: true,
        sections: { select: { title: true, order: true } },
        items: {
          orderBy: { order: "asc" },
          select: { id: true, slug: true, title: true, description: true, section: true },
        },
      },
    }),
    // Ids only: the outline never needs the Lesson bodies
    prisma.roadmapItem.findMany({
      where: { roadmapId, content: { not: null }, NOT: { content: "" } },
      select: { id: true },
    }),
  ]);
  if (!topic) return null;

  const readable = new Set(withContent.map((item) => item.id));
  const lessons = sectionsInOrder(topic.items, topic.sections).flatMap((section) =>
    topic.items.filter((item) => readable.has(item.id) && sectionKey(item.section) === sectionKey(section))
  );
  return { title: topic.title, description: topic.description, topicTitle: null, lessons };
}

async function loadSectionScope(sectionId: string): Promise<PublicationScope | null> {
  const section = await prisma.roadmapSection.findUnique({
    where: { id: sectionId },
    select: { title: true, description: true, roadmapId: true },
  });
  if (!section) return null;
  const topic = await loadTopicScope(section.roadmapId);
  if (!topic) return null;

  const wanted = sectionKey(section.title);
  return {
    title: section.title,
    description: section.description,
    topicTitle: topic.title,
    lessons: topic.lessons.filter((lesson) => sectionKey(lesson.section) === wanted),
  };
}

export function loadPublicationScope(target: CollectionTarget): Promise<PublicationScope | null> {
  return target.type === "topic" ? loadTopicScope(target.id) : loadSectionScope(target.id);
}

/**
 * The only way a sub-page of a link finds its Lesson: a slug is looked up inside the token's scope,
 * never across the site, so one token cannot open another Topic's Lesson (ADR-0037).
 */
export async function findLessonInScope(target: CollectionTarget, lessonSlug: string): Promise<string | null> {
  const scope = await loadPublicationScope(target);
  return scope?.lessons.find((lesson) => lesson.slug === lessonSlug)?.id ?? null;
}

export async function loadPublicOutline(target: CollectionTarget): Promise<PublicOutlineDto | null> {
  const scope = await loadPublicationScope(target);
  if (!scope) return null;

  const groups = new Map<string, PublicOutlineGroup>();
  for (const { slug, title, description, section } of scope.lessons) {
    const key = sectionKey(section);
    const group = groups.get(key) ?? { section, lessons: [] };
    group.lessons.push({ slug, title, description });
    groups.set(key, group);
  }
  return {
    title: scope.title,
    description: scope.description,
    topicTitle: scope.topicTitle,
    groups: [...groups.values()],
    lessonCount: scope.lessons.length,
  };
}
