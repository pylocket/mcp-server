/** The MCP server for one developer: the tools, resources and prompts. */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { RequestHandlerExtra } from "@modelcontextprotocol/sdk/shared/protocol.js";
import type { ServerNotification, ServerRequest } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { currentCall, onAbort, type Call } from "./call.js";
import type { PyLocketClient } from "./client.js";
import { debug } from "./debug.js";
import { PyLocketApiError, errorText } from "./errors.js";
import { prompts } from "./prompts/index.js";
import { registerResources } from "./resources/index.js";
import type { ToolCall } from "./telemetry.js";
import { allTools } from "./tools/index.js";
import type { Tool } from "./tools/tool.js";
import { VERSION } from "./version.js";

type Extra = RequestHandlerExtra<ServerRequest, ServerNotification>;

/** Progress for a client that asked for it. The protocol wants each number higher than the last. */
function reporter(extra: Extra): Call["report"] {
  const progressToken = extra._meta?.progressToken;
  if (progressToken === undefined) return undefined;
  let last = 0;
  return (message, percent = 0) => {
    last = Math.max(last + 0.01, percent);
    extra
      .sendNotification({ method: "notifications/progress", params: { progressToken, progress: last, total: 100, message } })
      .catch(() => {}); // the client has gone
  };
}

/** pylocket_get_license -> "Get license" */
const title = (name: string) => {
  const words = name.replace(/^pylocket_/, "").replaceAll("_", " ");
  return words[0].toUpperCase() + words.slice(1);
};

export interface ServerOptions {
  /**
   * The server runs on the developer's own computer. Otherwise it offers
   * nothing that reads a file: the file would be the server's.
   */
  localFiles: boolean;
  /** Hears of every finished tool call. */
  onCall?: (call: ToolCall) => void;
}

export function createServer(client: PyLocketClient, { localFiles, onCall }: ServerOptions): McpServer {
  const server = new McpServer({
    name: "pylocket",
    version: VERSION,
    description:
      "Protect, license, and distribute Python applications with PyLocket",
  });

  for (const [name, tool] of Object.entries<Tool<any>>(allTools(client))) {
    if (tool.readsFiles && !localFiles) continue;
    server.registerTool(
      name,
      { title: title(name), description: tool.description, inputSchema: tool.schema.shape, annotations: tool.annotations },
      async (args: any, extra: Extra) => {
        // The agent gave up on the call, or the connection for its answer broke.
        const stop = new AbortController();
        for (const signal of [extra.signal, currentCall.getStore()?.signal]) {
          onAbort(signal, () => stop.abort(signal?.reason));
        }
        const call: Call = { signal: stop.signal, report: reporter(extra) };
        const start = performance.now();
        const ended = (status: ToolCall["status"], http_status?: number) => {
          const latency_ms = Math.round(performance.now() - start);
          debug("%s: %s after %d ms", name, status, latency_ms);
          onCall?.({ tool: name, status, http_status, latency_ms });
        };
        try {
          const result = await currentCall.run(call, () => tool.handler(args, stop.signal));
          ended("ok");
          return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] };
        } catch (err) {
          ended(stop.signal.aborted ? "cancelled" : "error", err instanceof PyLocketApiError ? err.statusCode : undefined);
          return { content: [{ type: "text" as const, text: errorText(err) }], isError: true };
        }
      }
    );
  }

  registerResources(server, client);

  // Build Zod schemas for prompt arguments
  const promptSchemas: Record<string, Record<string, z.ZodType>> = {
    "protect-my-app": { file_path: z.string().optional().describe("Path to the artifact to protect") },
    "setup-licensing": { app_id: z.string().optional().describe("Application UUID") },
    "distribute-app": { app_id: z.string().optional().describe("Application UUID") },
  };
  for (const prompt of Object.values(prompts)) {
    if (prompt.name === "protect-my-app" && !localFiles) continue;
    server.prompt(prompt.name, prompt.description, promptSchemas[prompt.name] || {}, (args: any) => prompt.handler(args));
  }
  return server;
}
