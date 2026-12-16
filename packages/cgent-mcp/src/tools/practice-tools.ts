import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { CgentGatewayClient } from "../client.js";
import { savePracticeInput, validPracticeSet } from "../practice-contract.js";
import { toToolError, toToolText } from "./read-tools.js";

const lessonId = z.string().trim().min(1).max(128);
export function registerPracticeTools(
  server: McpServer,
  client: () => CgentGatewayClient
) {
  server.registerTool(
    "cgent_get_lesson_practice",
    {
      description:
        "Read Lesson text, heading anchors, sourceHash, revision and current Digest practice. Use before proposing questions.",
      annotations: { readOnlyHint: true, destructiveHint: false },
      inputSchema: { lessonId },
    },
    async ({ lessonId: id }) => {
      try {
        return toToolText(await client().lessonPractice(id));
      } catch (error) {
        return toToolError(error);
      }
    }
  );
  server.registerTool(
    "cgent_save_lesson_practice",
    {
      description:
        "Replace this Lesson’s Digest questions only after Owner reviews prompts, options, answers and source quotes. One per kind. Provide a reason for every distractor. true_false uses true/Đúng then false/Sai. Use cgent_get_lesson_practice for sourceHash and expectedRevision. Never guess on conflict.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
      },
      inputSchema: { lessonId, ...savePracticeInput.shape },
    },
    async ({ lessonId: id, ...body }) => {
      if (!validPracticeSet(body.questions))
        return toToolError(
          new Error("Kiểm tra đáp án và lý do cho từng phương án sai.")
        );
      try {
        return toToolText(await client().lessonPractice(id, body));
      } catch (error) {
        return toToolError(error);
      }
    }
  );
}
