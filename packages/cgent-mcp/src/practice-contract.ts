import { z } from "zod";

const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((s) => !/<[a-z!/][^>]*>/i.test(s), "Chỉ dùng văn bản thuần");
const id = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/i);
const option = z
  .object({ id, text: text(180), reason: text(320).optional() })
  .strict();
const base = z
  .object({
    id,
    prompt: text(540),
    correctOptionId: id,
    explanation: text(500),
    evidence: z
      .object({
        quote: text(480).refine((s) => s.length >= 12),
        anchor: text(150).optional(),
      })
      .strict(),
  })
  .strict();

export const practiceKinds = ["true_false", "comparison", "scenario"] as const;
export const practiceQuestion = z.discriminatedUnion("kind", [
  base.extend({
    kind: z.literal("true_false"),
    options: z.array(option).length(2),
  }),
  base.extend({
    kind: z.literal("comparison"),
    options: z.array(option).length(2),
  }),
  base.extend({
    kind: z.literal("scenario"),
    options: z.array(option).length(3),
  }),
]);
export type PracticeQuestion = z.infer<typeof practiceQuestion>;
export const practicePayload = z
  .object({
    schemaVersion: z.literal(1),
    questions: z.array(practiceQuestion).min(1).max(3),
  })
  .strict();
export const savePracticeInput = practicePayload.extend({
  sourceHash: z.string().regex(/^[a-f0-9]{64}$/),
  expectedRevision: z.number().int().nonnegative(),
  confirmReviewed: z.literal(true),
});

const canonical = (s: string) =>
  s.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
export function validPracticeSet(questions: PracticeQuestion[]): boolean {
  if (
    new Set(questions.map((q) => q.id)).size !== questions.length ||
    new Set(questions.map((q) => q.kind)).size !== questions.length
  )
    return false;
  return questions.every((q) => {
    const { options, correctOptionId } = q;
    const ids = new Set(options.map((o) => o.id));
    if (!ids.has(correctOptionId) || ids.size !== options.length) return false;
    if (new Set(options.map((o) => canonical(o.text))).size !== options.length)
      return false;
    if (options.some((o) => o.id !== correctOptionId && !o.reason))
      return false;
    return (
      q.kind !== "true_false" ||
      (options[0].id === "true" &&
        options[0].text === "Đúng" &&
        options[1].id === "false" &&
        options[1].text === "Sai")
    );
  });
}
