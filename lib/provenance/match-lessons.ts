import { z } from "zod";
import { parseJsonStringArray, parseNewsSummaryMeta } from "@/lib/news/schemas";
import type {
  MatchLessonsResponseDto,
  MatchRecommendedAction,
  SuggestedNewGroupDto,
} from "@/lib/provenance/relations";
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
    contradiction_warning: z.boolean().optional(),
  })
  .passthrough();

const RecommendedActionSchema = z.enum([
  "append_update",
  "append_existing",
  "create_in_section",
  "create_in_topic",
  "new_section",
  "new_topic",
  "archive_reference",
]);

const UpstreamSuggestedGroupSchema = z.object({
  kind: z.enum(["new_section", "new_topic"]),
  group_key: z.string(),
  group_label: z.string(),
  topic_slug: z.string().nullable().optional(),
  topic_title: z.string().nullable().optional(),
  section: z.string().nullable().optional(),
});

const UpstreamMatchResponseSchema = z
  .object({
    suggested_topic_slug: z.string().nullable().optional(),
    suggested_topic_title: z.string().nullable().optional(),
    suggested_section: z.string().nullable().optional(),
    matches: z.array(UpstreamMatchItemSchema).optional(),
    confidence: z.number().optional(),
    recommended_action: RecommendedActionSchema.optional(),
    match_reason: z.string().optional(),
    suggested_lesson_title: z.string().nullable().optional(),
  })
  .passthrough();

const UpstreamBatchMatchItemSchema = UpstreamMatchResponseSchema.extend({
  suggested_new_group: UpstreamSuggestedGroupSchema.nullable().optional(),
});

const UpstreamMatchBatchResponseSchema = z
  .object({
    results: z.record(z.string(), UpstreamBatchMatchItemSchema).optional(),
    failed_ids: z.array(z.string()).optional(),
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

export class AbotBatchEndpointUnsupportedError extends Error {
  constructor() {
    super("Batch match endpoint unavailable on Abot");
    this.name = "AbotBatchEndpointUnsupportedError";
  }
}

export interface MatchCandidateItem {
  title: string;
  tldr: string | null;
  takeaways: string;
  summaryMeta?: string | null;
  tags: string;
}

export interface BatchMatchCandidateItem extends MatchCandidateItem {
  id: string;
}

function extractMetaPayload(summaryMeta?: string | null): {
  why_it_matters?: string;
  caveats?: string[];
} {
  const parsed = parseNewsSummaryMeta(summaryMeta);
  if (!parsed) return {};
  return {
    ...(parsed.whyItMatters ? { why_it_matters: parsed.whyItMatters } : {}),
    ...(parsed.caveats.length > 0 ? { caveats: parsed.caveats } : {}),
  };
}

function mapSuggestedGroup(
  group: z.infer<typeof UpstreamSuggestedGroupSchema>
): SuggestedNewGroupDto {
  return {
    kind: group.kind,
    groupKey: group.group_key,
    groupLabel: group.group_label,
    topicSlug: group.topic_slug ?? null,
    topicTitle: group.topic_title ?? null,
    section: group.section ?? null,
  };
}

function mapMatchResponse(
  raw: z.infer<typeof UpstreamMatchResponseSchema> & {
    suggested_new_group?: z.infer<typeof UpstreamSuggestedGroupSchema> | null;
  }
): MatchLessonsResponseDto {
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
      contradictionWarning: Boolean(m.contradiction_warning),
    })),
    ...(raw.suggested_new_group
      ? { suggestedNewGroup: mapSuggestedGroup(raw.suggested_new_group) }
      : {}),
    ...(raw.confidence !== undefined ? { confidence: raw.confidence } : {}),
    ...(raw.recommended_action !== undefined
      ? { recommendedAction: raw.recommended_action as MatchRecommendedAction }
      : {}),
    ...(raw.match_reason !== undefined ? { matchReason: raw.match_reason } : {}),
    ...(raw.suggested_lesson_title !== undefined
      ? { suggestedLessonTitle: raw.suggested_lesson_title }
      : {}),
  };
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
      ...extractMetaPayload(newsItem.summaryMeta),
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

  return mapMatchResponse(parsedRaw.data);
}

export async function fetchMatchLessonsBatchFromAbot(
  items: BatchMatchCandidateItem[],
  config: { baseUrl: string; internalKey: string }
): Promise<{ results: Record<string, MatchLessonsResponseDto>; failedIds: string[] }> {
  if (items.length === 0) return { results: {}, failedIds: [] };

  const upstream = await fetch(
    `${trimTrailingChar(config.baseUrl, "/")}/internal/match-lessons-batch`,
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
          takeaways: parseJsonStringArray(item.takeaways),
          ...extractMetaPayload(item.summaryMeta),
          tags: parseJsonStringArray(item.tags),
        })),
        limit: 5,
      }),
      signal: AbortSignal.timeout(22_000),
    }
  );

  if (upstream.status === 404 || upstream.status === 405) {
    throw new AbotBatchEndpointUnsupportedError();
  }
  if (!upstream.ok) {
    throw new AbotMatchError(`Không thể đối chiếu Lesson từ Abot (HTTP ${upstream.status}).`, 502);
  }

  const parsedRaw = UpstreamMatchBatchResponseSchema.safeParse(await upstream.json());
  if (!parsedRaw.success) {
    throw new AbotMatchError("Phản hồi batch từ Abot không đúng định dạng.", 502);
  }

  const results: Record<string, MatchLessonsResponseDto> = {};
  for (const [id, entry] of Object.entries(parsedRaw.data.results ?? {})) {
    results[id] = mapMatchResponse(entry);
  }
  return {
    results,
    failedIds: parsedRaw.data.failed_ids ?? [],
  };
}

const UpstreamSuggestGroupsResponseSchema = z.object({
  groups_by_item_id: z.record(z.string(), UpstreamSuggestedGroupSchema).optional(),
});

export async function suggestNewGroupsFromAbot(
  items: {
    id: string;
    title: string;
    tldr: string | null;
    takeaways?: string;
    summaryMeta?: string | null;
    tags: string;
  }[],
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
            takeaways: parseJsonStringArray(item.takeaways),
            ...extractMetaPayload(item.summaryMeta),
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
      out[id] = mapSuggestedGroup(group);
    }
    return out;
  } catch {
    return {};
  }
}
