import { z } from "zod";
import { DraftResultSchema, type DraftResult } from "@/lib/provenance/schemas";

export type DraftFallbackReason = "unavailable" | "invalid_draft" | "timeout";

export class AbotDraftError extends Error {
  constructor(
    public readonly reason: DraftFallbackReason,
    message: string
  ) {
    super(message);
  }
}

const UpstreamDraftResponseSchema = z.object({
  sections: z.array(
    z.object({
      placement: z.enum(["existing_h2", "replace_h2", "new_h2"]),
      heading: z.string(),
      blocks: z.array(
        z.object({
          kind: z.enum(["paragraph", "bullet_list", "callout", "code"]).optional(),
          subheading: z.string().nullable().optional(),
          text: z.string(),
          items: z.array(z.string()).nullable().optional(),
          callout_tone: z.enum(["info", "warning", "success", "error"]).nullable().optional(),
          language: z.string().nullable().optional(),
          statement_ids: z.array(z.string()),
        })
      ),
    })
  ),
  skipped: z.array(
    z.object({
      statement_id: z.string(),
      reason: z.enum(["covered_in_lesson", "merged_duplicate", "noise"]),
    })
  ),
  trace_id: z.string().nullable().optional(),
});

export interface AbotDraftPayload {
  mode: "create_lesson" | "append_to_lesson";
  topic: string;
  section?: string | null;
  lessonTitle: string;
  lessonContent: string;
  statements: Array<{ id: string; text: string; sourceTitle: string }>;
}

function trimTrailingSlash(url: string): string {
  let end = url.length;
  while (end > 0 && url.charCodeAt(end - 1) === 47) end -= 1;
  return url.slice(0, end);
}

export async function fetchNewsLessonDraftFromAbot(
  payload: AbotDraftPayload,
  config: { baseUrl: string; internalKey: string }
): Promise<DraftResult> {
  let upstream: Response;
  try {
    upstream = await fetch(`${trimTrailingSlash(config.baseUrl)}/internal/draft-news-lesson`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-internal-key": config.internalKey,
      },
      body: JSON.stringify({
        mode: payload.mode,
        topic: payload.topic,
        section: payload.section ?? null,
        lesson_title: payload.lessonTitle,
        lesson_content: payload.lessonContent,
        statements: payload.statements.map((s) => ({
          id: s.id,
          text: s.text,
          source_title: s.sourceTitle,
        })),
      }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (err) {
    const isTimeout =
      err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    throw new AbotDraftError(
      isTimeout ? "timeout" : "unavailable",
      isTimeout ? "Cbot draft timed out" : "Cbot draft unavailable"
    );
  }

  if (!upstream.ok) {
    if (upstream.status === 422) {
      throw new AbotDraftError("invalid_draft", "Cbot returned invalid draft");
    }
    if (upstream.status === 504) {
      throw new AbotDraftError("timeout", "Cbot draft timed out");
    }
    throw new AbotDraftError("unavailable", `Cbot draft HTTP ${upstream.status}`);
  }

  let rawJson: unknown;
  try {
    rawJson = await upstream.json();
  } catch {
    throw new AbotDraftError("invalid_draft", "Cbot returned non-JSON response");
  }

  const parsedRaw = UpstreamDraftResponseSchema.safeParse(rawJson);
  if (!parsedRaw.success) {
    throw new AbotDraftError("invalid_draft", "Cbot draft schema mismatch");
  }

  const mapped: DraftResult = {
    sections: parsedRaw.data.sections.map((sec) => ({
      placement: sec.placement,
      heading: sec.heading,
      blocks: sec.blocks.map((b) => ({
        kind: b.kind ?? "paragraph",
        subheading: b.subheading ?? null,
        text: b.text,
        items: b.items ?? null,
        calloutTone: b.callout_tone ?? null,
        language: b.language ?? null,
        statementIds: b.statement_ids,
      })),
    })),
    skipped: parsedRaw.data.skipped.map((s) => ({
      statementId: s.statement_id,
      reason: s.reason,
    })),
    traceId: parsedRaw.data.trace_id ?? null,
  };

  const validated = DraftResultSchema.safeParse(mapped);
  if (!validated.success) {
    throw new AbotDraftError("invalid_draft", "Mapped draft failed validation");
  }

  return validated.data;
}
