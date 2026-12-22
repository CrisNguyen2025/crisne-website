import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { CgentGatewayClient } from "../client.js";
import { agentAnalysis, agentBatch, agentItem } from "../news-contract.js";
import { toToolError, toToolText } from "./read-tools.js";

async function run(action: () => Promise<unknown>) {
  try {
    return toToolText(await action());
  } catch (error) {
    return toToolError(error);
  }
}

const annotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
};

export function registerNewsAgentTools(
  server: McpServer,
  getClient: () => CgentGatewayClient
) {
  server.registerTool(
    "cgent_extract_news",
    {
      title: "Extract one news source",
      description:
        "Request an extract-only snapshot for an existing News Item. No server AI. Read cgent_list_news with includeRawText again after extraction and refresh updatedAt before writing.",
      inputSchema: agentItem.shape,
      annotations,
    },
    (item) =>
      run(() => getClient().processAgentNews({ action: "extract", item }))
  );

  for (const name of [
    "cgent_update_news_summary",
    "cgent_analyze_news",
  ] as const) {
    server.registerTool(
      name,
      {
        title:
          name === "cgent_analyze_news"
            ? "Save a deep analysis"
            : "Save a news summary",
        description:
          "Save your own grounded analysis as the active revision of a News Item (cron, shared or pasted). Read the original first. Write the detailed version from cgent://contracts/editorial: mechanisms, numbers, trade-offs, caveats and code found in the source. Preserves previous revisions. Use replaceReady only with Owner approval.",
        inputSchema: agentAnalysis.shape,
        annotations,
      },
      (item) =>
        run(() =>
          getClient().processAgentNews({ action: "analyze", items: [item] })
        )
    );
  }
  server.registerTool(
    "cgent_process_news_batch",
    {
      title: "Save up to 20 Agent-authored analyses",
      description:
        "Atomic write of original, verified, detailed analyses (see cgent://contracts/editorial) for the News Items the Owner picked. Ready items need replaceReady with Owner approval. On conflict read fresh items before retry. No server AI or Lesson mutation.",
      inputSchema: { items: agentBatch },
      annotations,
    },
    ({ items }) =>
      run(() => getClient().processAgentNews({ action: "analyze", items }))
  );
  server.registerTool(
    "cgent_manage_news_sources",
    {
      title: "Inspect or schedule news sources",
      description:
        "List sources or update one source's Vietnam scan hour, interval or enabled state as requested by the Owner. Scans collect metadata only.",
      inputSchema: {
        action: z.enum(["list", "update"]),
        sourceId: z.string().trim().min(1).max(128).optional(),
        fetchHour: z.number().int().min(0).max(23).optional(),
        fetchIntervalDays: z
          .union([z.literal(1), z.literal(3), z.literal(7)])
          .optional(),
        enabled: z.boolean().optional(),
      },
      annotations: { ...annotations, idempotentHint: true },
    },
    ({ action, sourceId, ...patch }) =>
      run(async () => {
        const client = getClient();
        if (action === "list") return client.newsSources();
        if (
          !sourceId ||
          !Object.values(patch).some((value) => value !== undefined)
        )
          throw new Error("Specify sourceId and a schedule change.");
        return client.newsSources(sourceId, patch);
      })
  );
}
