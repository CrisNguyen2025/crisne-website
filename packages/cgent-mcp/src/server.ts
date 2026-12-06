import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { CgentGatewayClient, type FetchLike } from "./client.js";
import { resolveCgentConfig } from "./config.js";
import { registerChangeTools } from "./tools/change-tools.js";
import { registerReadTools } from "./tools/read-tools.js";

export interface CreateCgentMcpServerOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: FetchLike;
}

export function createCgentMcpServer(options?: CreateCgentMcpServerOptions): McpServer {
  const server = new McpServer({
    name: "cgent-mcp",
    version: "0.1.0",
  });

  let cachedClient: CgentGatewayClient | null = null;
  const getClient = (): CgentGatewayClient => {
    if (!cachedClient) {
      const config = resolveCgentConfig(options?.env ?? process.env);
      cachedClient = new CgentGatewayClient(config, options?.fetchImpl);
    }
    return cachedClient;
  };

  registerReadTools(server, getClient);
  registerChangeTools(server, getClient);
  return server;
}
