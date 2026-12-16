import { registerPracticeTools } from "./tools/practice-tools.js";
import dns from "node:dns";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { CgentGatewayClient, type FetchLike } from "./client.js";
import { resolveCgentConfig } from "./config.js";
import { registerEditorialResources } from "./editorial-contract.js";
import { CGENT_SERVER_INSTRUCTIONS } from "./instructions.js";
import { registerWorkflowPrompts } from "./prompts.js";
import { registerChangeTools } from "./tools/change-tools.js";
import { registerMemoryAndNewsTools } from "./tools/memory-news-tools.js";
import { registerReadTools } from "./tools/read-tools.js";

// Prefer IPv4 so parallel Node undici fetches to Cloudflare-fronted domains do not stall on broken IPv6 routes
dns.setDefaultResultOrder("ipv4first");

export interface CreateCgentMcpServerOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: FetchLike;
}

export function createCgentMcpServer(
  options?: CreateCgentMcpServerOptions
): McpServer {
  const server = new McpServer(
    {
      name: "cgent-mcp",
      version: "0.1.0",
    },
    { instructions: CGENT_SERVER_INSTRUCTIONS }
  );

  let cachedClient: CgentGatewayClient | null = null;
  const getClient = (): CgentGatewayClient => {
    if (!cachedClient) {
      const config = resolveCgentConfig(options?.env ?? process.env);
      cachedClient = new CgentGatewayClient(config, options?.fetchImpl);
    }
    return cachedClient;
  };

  registerEditorialResources(server);
  registerWorkflowPrompts(server);
  registerReadTools(server, getClient);
  registerChangeTools(server, getClient);
  registerMemoryAndNewsTools(server, getClient);
  registerPracticeTools(server, getClient);
  return server;
}
