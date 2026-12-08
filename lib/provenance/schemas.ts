import { z } from "zod";
import { LESSON_STATUSES } from "@/lib/roadmap/status";
import { PROVENANCE_AUTHOR_TYPES } from "./dto";
import { RELATION_TYPES } from "./relations";

export const MAX_STATEMENTS_PER_INTEGRATION = 14;
export const MAX_STATEMENTS_PER_BATCH = 30;
export const MAX_BATCH_SOURCES = 20;
export const MAX_MATCH_BATCH_IDS = 50;
export const MAX_ARCHIVE_BATCH_IDS = 50;
export const MAX_COMPACT_SUMMARY_LENGTH = 320;
export const MAX_STATEMENT_LENGTH = 1000;
export const MAX_EXCERPT_LENGTH = 1000;
export const MAX_DRAFT_SECTIONS = 6;
export const MAX_BLOCKS_PER_SECTION = 10;

export const IntegrationStatementSchema = z.object({
  statementId: z.string().trim().min(1).max(16).optional(),
  text: z.string().trim().min(1).max(MAX_STATEMENT_LENGTH),
  excerpt: z.string().trim().min(1).max(MAX_EXCERPT_LENGTH),
  authorType: z.enum(PROVENANCE_AUTHOR_TYPES),
});

const StatementsSchema = z.array(IntegrationStatementSchema).min(1).max(MAX_STATEMENTS_PER_INTEGRATION);
const RelatedLessonIdsSchema = z.array(z.string().trim().min(1)).max(10).optional();

export type IntegrationStatement = z.infer<typeof IntegrationStatementSchema>;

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

export const DRAFT_BLOCK_KINDS = ["paragraph", "bullet_list", "callout", "code"] as const;
export type DraftBlockKind = (typeof DRAFT_BLOCK_KINDS)[number];
export const CALLOUT_TONES = ["info", "warning", "success", "error"] as const;
export type DraftCalloutTone = (typeof CALLOUT_TONES)[number];
export const MAX_DRAFT_BLOCK_TEXT_LENGTH = 1200;

export const DraftBlockSchema = z.object({
  kind: z.enum(DRAFT_BLOCK_KINDS).optional(),
  subheading: z.string().trim().max(120).nullable().optional(),
  text: z.string().trim().min(1).max(MAX_DRAFT_BLOCK_TEXT_LENGTH),
  items: z.array(z.string().trim().min(1).max(320)).min(1).max(8).nullable().optional(),
  calloutTone: z.enum(CALLOUT_TONES).nullable().optional(),
  language: z.string().trim().max(24).nullable().optional(),
  statementIds: z.array(z.string().trim().min(1)).min(1),
});

export const RelatedLessonLinkSchema = z.object({
  lessonId: z.string().trim().min(1),
  type: z.enum(RELATION_TYPES),
});
export type RelatedLessonLinkInput = z.infer<typeof RelatedLessonLinkSchema>;

export const DraftSectionSchema = z.object({
  placement: z.enum(["existing_h2", "replace_h2", "new_h2"]),
  heading: z.string().trim().min(1).max(120),
  blocks: z.array(DraftBlockSchema).min(1).max(MAX_BLOCKS_PER_SECTION),
});

export const DraftSkippedSchema = z.object({
  statementId: z.string().trim().min(1).max(16),
  reason: z.enum(["covered_in_lesson", "merged_duplicate", "noise"]),
});

export const DraftResultSchema = z.object({
  sections: z.array(DraftSectionSchema).max(MAX_DRAFT_SECTIONS),
  skipped: z.array(DraftSkippedSchema),
  traceId: z.string().nullable(),
});

export type DraftResult = z.infer<typeof DraftResultSchema>;

export const DraftLessonStatementSchema = z.object({
  id: z.string().regex(/^S\d{1,2}$/),
  newsItemId: z.string().trim().min(1),
  text: z.string().trim().min(1).max(600),
});

export const DraftLessonRequestSchema = z
  .object({
    mode: z.enum(["create_lesson", "append_to_lesson"]),
    lessonId: z.string().trim().min(1).optional(),
    roadmapSlug: z.string().trim().min(1).optional(),
    newTopicTitle: z.string().trim().min(1).max(120).optional(),
    section: z.string().trim().max(120).nullable().optional(),
    title: z.string().trim().min(1).max(240),
    statements: z.array(DraftLessonStatementSchema).min(1).max(MAX_STATEMENTS_PER_BATCH),
  })
  .superRefine((data, ctx) => {
    if (data.mode === "append_to_lesson" && !data.lessonId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["lessonId"],
        message: "lessonId is required when mode is append_to_lesson",
      });
    }
  });

export type DraftLessonRequest = z.input<typeof DraftLessonRequestSchema>;

export const DraftMetaSchema = z.object({
  traceId: z.string().nullable(),
  totalBlocks: z.number().int().min(0),
  editedBlocks: z.number().int().min(0),
  removedBlocks: z.number().int().min(0),
  restoredSkipped: z.number().int().min(0),
});

export type DraftMeta = z.infer<typeof DraftMetaSchema>;

export const ProcessBatchDraftSchema = z.object({
  sections: z.array(DraftSectionSchema).min(1).max(MAX_DRAFT_SECTIONS),
});

function validateDraftStatementIds(
  sources: z.infer<typeof BatchSourcesSchema>,
  draft: z.infer<typeof ProcessBatchDraftSchema>,
  ctx: z.RefinementCtx
): void {
  const seenIds = new Set<string>();
  for (const [srcIdx, src] of sources.entries()) {
    for (const [stIdx, st] of src.statements.entries()) {
      if (!st.statementId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["sources", srcIdx, "statements", stIdx, "statementId"],
          message: "statementId is required when draft is provided",
        });
        continue;
      }
      if (seenIds.has(st.statementId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["sources", srcIdx, "statements", stIdx, "statementId"],
          message: `Duplicate statementId: ${st.statementId}`,
        });
      }
      seenIds.add(st.statementId);
    }
  }
  for (const [secIdx, sec] of draft.sections.entries()) {
    for (const [blkIdx, blk] of sec.blocks.entries()) {
      const missing = blk.statementIds.some((id) => !seenIds.has(id));
      if (missing) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["draft", "sections", secIdx, "blocks", blkIdx, "statementIds"],
          message: "Unknown statementId in draft",
        });
      }
    }
  }
}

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
      relatedLessons: z.array(RelatedLessonLinkSchema).max(10).optional(),
      draft: ProcessBatchDraftSchema.optional(),
      draftMeta: DraftMetaSchema.optional(),
    }),
    z.object({
      mode: z.literal("append_to_lesson"),
      lessonId: z.string().trim().min(1),
      sources: BatchSourcesSchema,
      relatedLessonIds: RelatedLessonIdsSchema,
      relatedLessons: z.array(RelatedLessonLinkSchema).max(10).optional(),
      draft: ProcessBatchDraftSchema.optional(),
      draftMeta: DraftMetaSchema.optional(),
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
    if (data.draft) {
      validateDraftStatementIds(data.sources, data.draft, ctx);
    }
  });

export type ProcessBatchRequest = z.input<typeof ProcessBatchRequestSchema>;

export interface ProcessBatchResponse {
  lesson: { id: string; slug: string; roadmapSlug: string };
  provenanceCount: number;
  archivedCount: number;
  relocatedSections?: string[];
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
