import { z } from "zod";

const id = z.string().min(1).max(100);
const ids = z.array(id).min(1).max(50);
export const writeOptionsSchema = z.object({
  versions: z.record(id, z.number().int().nonnegative()).optional(),
  publication: z.enum(["keep", "revoke"]).optional(),
  undoable: z.boolean().optional(),
});
export type WriteRequest = z.infer<typeof writeOptionsSchema>;
export const reasons = {
  known: "Đã biết",
  duplicate: "Trùng nội dung",
  irrelevant: "Không liên quan",
  uninterested: "Không quan tâm",
  quality: "Nguồn kém chất lượng",
  outdated: "Lỗi thời",
};
export const lifecycleSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("undo"), ids }),
  z.object({
    action: z.literal("move"),
    ids,
    destination: z.enum(["inbox", "saved", "archive"]),
    ...writeOptionsSchema.shape,
  }),
  z.object({
    action: z.literal("extend"),
    ids,
    versions: z.record(id, z.number().int().nonnegative()),
  }),
  z.object({
    action: z.literal("reason"),
    id,
    reason: z.enum(["known", "duplicate", "irrelevant", "uninterested", "quality", "outdated"]),
  }),
  z.object({ action: z.literal("pin"), id, pinned: z.boolean() }),
  z.object({
    action: z.literal("remind"),
    id,
    days: z.union([z.literal(0), z.literal(7), z.literal(30), z.literal(90)]),
  }),
  z.object({ action: z.literal("block"), id, blocked: z.boolean() }),
  z.object({ action: z.literal("unblock"), url: z.string().min(1) }),
  z.object({
    action: z.literal("source"),
    id,
    change: z.enum(["pause", "resume", "daily", "three", "weekly"]),
  }),
  z.object({ action: z.literal("insights") }),
  z.object({
    action: z.literal("preview"),
    ids: ids.optional(),
    filter: z.string().max(2048).optional(),
  }),
  z.object({
    action: z.literal("delete"),
    confirmDelete: z.literal(true),
    targets: z
      .array(
        z.object({
          id,
          version: z.number().int().nonnegative(),
          updatedAt: z.string().datetime(),
          published: z.boolean(),
          references: z.number().int().nonnegative(),
        })
      )
      .min(1)
      .max(50),
  }),
]);
export type LifecycleRequest = z.infer<typeof lifecycleSchema>;
export type DeletePreview = {
  id: string;
  version: number;
  updatedAt: string;
  published: boolean;
  references: number;
};
export type SourceStat = {
  id: string;
  name: string;
  total: number;
  suggestLowerFrequency: boolean;
  dismissed: number;
  reasons: Record<string, number>;
  pausedUntil: string | null;
  interval: number;
};
export type LifecycleResponse = {
  affectedCount: number;
  undoIds?: string[];
  targets?: DeletePreview[];
  sources?: SourceStat[];
  blocked?: string[];
};
