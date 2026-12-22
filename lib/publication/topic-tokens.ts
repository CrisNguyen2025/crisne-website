import { prisma } from "@/lib/prisma";
import { normalizeTitle } from "@/lib/roadmap/titles";

export interface TopicPublicationTokens {
  topic: string | null;
  /** Keyed by `normalizeTitle(section)`, the way the Topic page groups Lessons. */
  sections: Record<string, string>;
}

/** Owner view of which links are live for a Topic and its Sections (ADR-0037). */
export async function getTopicPublicationTokens(roadmapId: string): Promise<TopicPublicationTokens> {
  const rows = await prisma.publication.findMany({
    where: { OR: [{ roadmapId }, { section: { roadmapId } }] },
    select: { token: true, roadmapId: true, section: { select: { title: true } } },
  });

  const tokens: TopicPublicationTokens = { topic: null, sections: {} };
  for (const row of rows) {
    if (row.section) tokens.sections[normalizeTitle(row.section.title)] = row.token;
    else if (row.roadmapId) tokens.topic = row.token;
  }
  return tokens;
}

/** Which wider link already makes a Lesson readable, if any. */
export async function getCollectionShare(lesson: {
  roadmapId: string;
  section: string | null;
}): Promise<"topic" | "section" | null> {
  const tokens = await getTopicPublicationTokens(lesson.roadmapId);
  if (tokens.topic) return "topic";
  return lesson.section && tokens.sections[normalizeTitle(lesson.section)] ? "section" : null;
}
