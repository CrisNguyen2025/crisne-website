#!/usr/bin/env node
import path from "node:path";
import { pathToFileURL } from "node:url";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createCgentMcpServer } from "./server.js";

async function main(): Promise<void> {
  const server = createCgentMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

const entryArg = process.argv[1];
if (
  entryArg &&
  import.meta.url === pathToFileURL(path.resolve(entryArg)).href
) {
  main().catch((error: unknown) => {
    console.error("[cgent-mcp] Fatal startup error:", error);
    process.exit(1);
  });
}

export { createCgentMcpServer } from "./server.js";
export { CgentGatewayClient, CgentApiError } from "./client.js";
export { resolveCgentConfig } from "./config.js";
export {
  appendOrMergeLessonHtml,
  extractProvenanceMarkerKeys,
  htmlToMarkdown,
  markdownToLessonHtml,
  replaceH2InLessonHtml,
} from "./markdown.js";
