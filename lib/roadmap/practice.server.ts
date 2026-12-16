import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import {
  practicePayload,
  validPracticeSet,
  practiceKinds,
  type PracticeQuestion,
} from "@/packages/cgent-mcp/src/practice-contract";
import { plainTextExcerpt, withHeadingIds } from "./content-utils";
import type { DigestReviewItem } from "./digest-types";

type Source = { title: string; content: string | null };
function normalize(text: string) {
  return text.normalize("NFC").replace(/\s+/g, " ").trim();
}
export function practiceHash(source: Source) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        normalize(source.title),
        (source.content ?? "").normalize("NFC").replaceAll("\r\n", "\n").trim(),
      ])
    )
    .digest("hex");
}
export function practiceSource(source: Source) {
  const text = normalize(
    plainTextExcerpt(source.content, Number.MAX_SAFE_INTEGER)
  );
  const { headings } = withHeadingIds(source.content ?? "");
  return { text, headings };
}
export function matchesSource(questions: PracticeQuestion[], source: Source) {
  const { text, headings } = practiceSource(source);
  return (
    validPracticeSet(questions) &&
    questions.every(
      ({ evidence }) =>
        text.includes(normalize(evidence.quote)) &&
        (!evidence.anchor || headings.some((h) => h.id === evidence.anchor))
    )
  );
}
function parseSet(payload: string, source: Source) {
  try {
    const data = practicePayload.safeParse(JSON.parse(payload));
    return data.success && matchesSource(data.data.questions, source)
      ? data.data.questions
      : [];
  } catch {
    return [];
  }
}

function choice(
  questions: PracticeQuestion[],
  pinned: string | undefined,
  used: Set<string>,
  day: number
) {
  if (pinned) return questions.find((q) => q.id === pinned);
  const ordered = practiceKinds.map((_, i) => practiceKinds[(i + day) % 3]);
  const candidates = ordered
    .map((k) => questions.find((q) => q.kind === k))
    .filter((q) => q !== undefined);
  return candidates.find((q) => !used.has(q.kind)) ?? candidates[0];
}

// Only one question per eligible Lesson crosses the server/client boundary.
export async function attachPractice(
  items: DigestReviewItem[],
  sources: Map<string, Source>,
  now: Date,
  pins?: Record<string, string>
) {
  const ids = items.filter((i) => i.prompt).map((i) => i.id);
  if (!ids.length) return;
  const sets = await prisma.lessonPracticeSet
    .findMany({ where: { lessonId: { in: ids } } })
    .catch(() => []);
  const byId = new Map(sets.map((s) => [s.lessonId, s]));
  const used = new Set<string>();
  const day = Math.floor((now.getTime() + 7 * 3600000) / 86400000);
  for (const item of items) {
    const set = byId.get(item.id);
    const source = sources.get(item.id);
    if (!set || !source || practiceHash(source) !== set.sourceHash) continue;
    const question = choice(
      parseSet(set.payload, source),
      pins?.[item.id],
      used,
      day
    );
    if (!question) continue;
    item.practice = { question, revision: set.revision };
    used.add(question.kind);
    if (used.size === 3) used.clear();
  }
}
