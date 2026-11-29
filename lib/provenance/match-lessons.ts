import { z } from "zod";
import { parseJsonStringArray } from "@/lib/news/schemas";
import type { MatchLessonsResponseDto, SuggestedNewGroupDto } from "@/lib/provenance/relations";
import { trimTrailingChar } from "@/lib/utils";

const UpstreamMatchItemSchema = z
  .object({
    lesson_id: z.string(),
    lesson_slug: z.string(),
    title: z.string(),
    topic_slug: z.string(),
    topic_title: z.string(),
    section: z.string().nullable().optional(),
    score: z.number(),
    duplicate_warning: z.boolean().optional(),
    version_update_hint: z.boolean().optional(),
  })
  .passthrough();

const UpstreamMatchResponseSchema = z
  .object({
    suggested_topic_slug: z.string().nullable().optional(),
    suggested_topic_title: z.string().nullable().optional(),
    suggested_section: z.string().nullable().optional(),
    matches: z.array(UpstreamMatchItemSchema).optional(),
  })
  .passthrough();

export class AbotMatchError extends Error {
  readonly status: number;

  constructor(message: string, status = 502) {
    super(message);
    this.name = "AbotMatchError";
    this.status = status;
  }
}

export interface MatchCandidateItem {
  title: string;
  tldr: string | null;
  takeaways: string;
  tags: string;
}

export async function fetchMatchLessonsFromAbot(
  newsItem: MatchCandidateItem,
  config: { baseUrl: string; internalKey: string }
): Promise<MatchLessonsResponseDto> {
  const upstream = await fetch(`${trimTrailingChar(config.baseUrl, "/")}/internal/match-lessons`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-internal-key": config.internalKey,
    },
    body: JSON.stringify({
      title: newsItem.title,
      tldr: newsItem.tldr ?? "",
      takeaways: parseJsonStringArray(newsItem.takeaways),
      tags: parseJsonStringArray(newsItem.tags),
      limit: 5,
    }),
    signal: AbortSignal.timeout(10_000),
  });

  if (!upstream.ok) {
    throw new AbotMatchError(`Không thể lấy gợi ý từ Abot (HTTP ${upstream.status}).`, 502);
  }

  const parsedRaw = UpstreamMatchResponseSchema.safeParse(await upstream.json());
  if (!parsedRaw.success) {
    throw new AbotMatchError("Phản hồi từ Abot không đúng định dạng.", 502);
  }

  const raw = parsedRaw.data;
  return {
    suggestedTopicSlug: raw.suggested_topic_slug ?? null,
    suggestedTopicTitle: raw.suggested_topic_title ?? null,
    suggestedSection: raw.suggested_section ?? null,
    matches: (raw.matches ?? []).map((m) => ({
      lessonId: m.lesson_id,
      lessonSlug: m.lesson_slug,
      title: m.title,
      topicSlug: m.topic_slug,
      topicTitle: m.topic_title,
      section: m.section ?? null,
      score: m.score,
      duplicateWarning: Boolean(m.duplicate_warning),
      versionUpdateHint: Boolean(m.version_update_hint),
    })),
  };
}

const UpstreamSuggestedGroupSchema = z.object({
  kind: z.enum(["new_section", "new_topic"]),
  group_key: z.string(),
  group_label: z.string(),
  topic_slug: z.string().nullable().optional(),
  topic_title: z.string().nullable().optional(),
  section: z.string().nullable().optional(),
});

const UpstreamSuggestGroupsResponseSchema = z.object({
  groups_by_item_id: z.record(z.string(), UpstreamSuggestedGroupSchema).optional(),
});

export async function suggestNewGroupsFromAbot(
  items: { id: string; title: string; tldr: string | null; tags: string }[],
  config: { baseUrl: string; internalKey: string }
): Promise<Record<string, SuggestedNewGroupDto>> {
  if (items.length === 0) return {};
  try {
    const upstream = await fetch(
      `${trimTrailingChar(config.baseUrl, "/")}/internal/suggest-news-groups`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-internal-key": config.internalKey,
        },
        body: JSON.stringify({
          items: items.map((item) => ({
            news_item_id: item.id,
            title: item.title,
            tldr: item.tldr ?? "",
            tags: parseJsonStringArray(item.tags),
          })),
        }),
        signal: AbortSignal.timeout(12_000),
      }
    );
    if (!upstream.ok) return {};
    const parsed = UpstreamSuggestGroupsResponseSchema.safeParse(await upstream.json());
    if (!parsed.success) return {};

    const out: Record<string, SuggestedNewGroupDto> = {};
    for (const [id, group] of Object.entries(parsed.data.groups_by_item_id ?? {})) {
      out[id] = {
        kind: group.kind,
        groupKey: group.group_key,
        groupLabel: group.group_label,
        topicSlug: group.topic_slug ?? null,
        topicTitle: group.topic_title ?? null,
        section: group.section ?? null,
      };
    }
    return out;
  } catch {
    return {};
  }
}
