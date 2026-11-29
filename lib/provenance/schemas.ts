import { z } from "zod";
import { LESSON_STATUSES } from "@/lib/roadmap/status";
import { PROVENANCE_AUTHOR_TYPES } from "./dto";

export const MAX_STATEMENTS_PER_INTEGRATION = 10;
export const MAX_STATEMENTS_PER_BATCH = 30;
export const MAX_BATCH_SOURCES = 20;
export const MAX_MATCH_BATCH_IDS = 50;
export const MAX_ARCHIVE_BATCH_IDS = 50;
export const MAX_COMPACT_SUMMARY_LENGTH = 320;
export const MAX_STATEMENT_LENGTH = 1000;
export const MAX_EXCERPT_LENGTH = 1000;

export const IntegrationStatementSchema = z.object({
  text: z.string().trim().min(1).max(MAX_STATEMENT_LENGTH),
  excerpt: z.string().trim().min(1).max(MAX_EXCERPT_LENGTH),
  authorType: z.enum(PROVENANCE_AUTHOR_TYPES),
});

const StatementsSchema = z.array(IntegrationStatementSchema).min(1).max(MAX_STATEMENTS_PER_INTEGRATION);
const RelatedLessonIdsSchema = z.array(z.string().trim().min(1)).max(10).optional();

/** Body of POST /api/news/[id]/integrate */
export const IntegrateRequestSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("create_lesson"),
    roadmapSlug: z.string().trim().min(1),
    section: z.string().trim().max(120).nullable().optional(),
    title: z.string().trim().min(1).max(240),
    description: z.string().trim().max(500).nullable().optional(),
    // New Lessons from a News Item are something the Owner wants to learn (ADR-0010)
    status: z.enum(LESSON_STATUSES).optional().default("target"),
    statements: StatementsSchema,
    relatedLessonIds: RelatedLessonIdsSchema,
  }),
  z.object({
    mode: z.literal("append_to_lesson"),
    lessonId: z.string().trim().min(1),
    statements: StatementsSchema,
    relatedLessonIds: RelatedLessonIdsSchema,
  }),
]);

export type IntegrationStatement = z.infer<typeof IntegrationStatementSchema>;
export type IntegrateRequest = z.input<typeof IntegrateRequestSchema>;
export type ParsedIntegrateRequest = z.output<typeof IntegrateRequestSchema>;

/** Response of POST /api/news/[id]/integrate (201) */
export interface IntegrateResponse {
  lesson: { id: string; slug: string; roadmapSlug: string };
  provenanceCount: number;
}

export const ProcessBatchSourceSchema = z.object({
  newsItemId: z.string().trim().min(1),
  compactSummary: z.string().trim().max(MAX_COMPACT_SUMMARY_LENGTH).nullable().optional(),
  statements: StatementsSchema,
});

const BatchSourcesSchema = z
  .array(ProcessBatchSourceSchema)
  .min(1)
  .max(MAX_BATCH_SOURCES)
  .refine(
    (sources) => new Set(sources.map((s) => s.newsItemId)).size === sources.length,
    "Duplicate newsItemId in batch"
  )
  .refine(
    (sources) =>
      sources.reduce((sum, s) => sum + s.statements.length, 0) <= MAX_STATEMENTS_PER_BATCH,
    `At most ${MAX_STATEMENTS_PER_BATCH} statements per batch`
  );

/** Body of POST /api/news/process-batch */
export const ProcessBatchRequestSchema = z
  .discriminatedUnion("mode", [
    z.object({
      mode: z.literal("create_lesson"),
      roadmapSlug: z.string().trim().min(1).optional(),
      newTopicTitle: z.string().trim().min(1).max(120).optional(),
      section: z.string().trim().max(120).nullable().optional(),
      title: z.string().trim().min(1).max(240),
      description: z.string().trim().max(500).nullable().optional(),
      status: z.enum(LESSON_STATUSES).optional().default("target"),
      sources: BatchSourcesSchema,
      relatedLessonIds: RelatedLessonIdsSchema,
    }),
    z.object({
      mode: z.literal("append_to_lesson"),
      lessonId: z.string().trim().min(1),
      sources: BatchSourcesSchema,
      relatedLessonIds: RelatedLessonIdsSchema,
    }),
  ])
  .superRefine((data, ctx) => {
    if (data.mode === "create_lesson" && !data.roadmapSlug && !data.newTopicTitle) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["roadmapSlug"],
        message: "Either roadmapSlug or newTopicTitle is required",
      });
    }
  });

export type ProcessBatchRequest = z.input<typeof ProcessBatchRequestSchema>;

export interface ProcessBatchResponse {
  lesson: { id: string; slug: string; roadmapSlug: string };
  provenanceCount: number;
  archivedCount: number;
}

/** Body of POST /api/news/archive */
export const ArchiveNewsBatchRequestSchema = z.object({
  items: z
    .array(
      z.object({
        newsItemId: z.string().trim().min(1),
        compactSummary: z.string().trim().max(MAX_COMPACT_SUMMARY_LENGTH).nullable().optional(),
      })
    )
    .min(1)
    .max(MAX_ARCHIVE_BATCH_IDS),
});

export interface ArchiveNewsBatchResponse {
  archivedCount: number;
}

/** Body of POST /api/news/match-batch */
export const MatchBatchRequestSchema = z.object({
  newsItemIds: z.array(z.string().trim().min(1)).min(1).max(MAX_MATCH_BATCH_IDS),
});
