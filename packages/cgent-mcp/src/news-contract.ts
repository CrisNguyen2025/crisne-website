import { z } from "zod";

export const agentItem = z
  .object({
    newsItemId: z.string().trim().min(1).max(128),
    expectedUpdatedAt: z
      .string()
      .datetime()
      .describe("Exact updatedAt from the latest cgent_list_news result"),
  })
  .strict();

export const agentAnalysis = agentItem.extend({
  title: z.string().trim().min(3).max(180),
  tldr: z.string().trim().min(10).max(400),
  takeaways: z.array(z.string().trim().min(5).max(320)).min(1).max(20),
  tags: z.array(z.string().trim().min(1).max(32)).min(1).max(5),
  whyItMatters: z.string().trim().min(5).max(360).optional(),
  signalLevel: z.enum(["high", "medium", "low"]).optional(),
  caveats: z.array(z.string().trim().min(5).max(280)).max(5).optional(),
  codeOrCommands: z
    .array(
      z.object({
        label: z.string().trim().max(120).optional(),
        language: z.string().trim().max(24).optional(),
        code: z.string().trim().min(1).max(600),
      })
    )
    .max(4)
    .optional(),
  replaceReady: z
    .boolean()
    .optional()
    .describe("Only with Owner authorization to supersede the active analysis"),
});

export const agentBatch = z.array(agentAnalysis).min(1).max(20);
export const agentCommand = z.discriminatedUnion("action", [
  z.object({ action: z.literal("extract"), item: agentItem }).strict(),
  z.object({ action: z.literal("analyze"), items: agentBatch }).strict(),
]);
export type AgentCommand = z.infer<typeof agentCommand>;
