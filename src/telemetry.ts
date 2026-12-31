/**
 * Usage data. Nothing is sent unless the developer asks for it with
 * PYLOCKET_TELEMETRY=1, and PYLOCKET_NO_TELEMETRY wins over that. Then each
 * finished tool call sends the fields below and nothing else: no API key, so
 * no account, and nothing of what the call was about. The README's table
 * names each field.
 */
import { baseUrl } from "./client.js";
import { tracedFetch } from "./debug.js";
import { VERSION } from "./version.js";

export interface ToolCall {
  tool: string;
  status: "ok" | "error" | "cancelled";
  /** What PyLocket answered, when that is why the call failed. */
  http_status?: number;
  latency_ms: number;
}

/** What to do with a finished call, or undefined: nothing. */
export function telemetry(apiUrl?: string): ((call: ToolCall) => void) | undefined {
  const { PYLOCKET_TELEMETRY: on, PYLOCKET_NO_TELEMETRY: off = "" } = process.env;
  if (on !== "1" || !["", "0"].includes(off)) return undefined;
  const url = `${baseUrl(apiUrl)}/v1/public/telemetry/mcp`;
  // Nobody waits for it, and nobody hears of it when it fails.
  return (call) => {
    tracedFetch("POST /v1/public/telemetry/mcp", url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...call, server_version: VERSION, node_version: process.versions.node }),
      signal: AbortSignal.timeout(5_000),
    })
      .then((resp) => resp.body?.cancel())
      .catch(() => {});
  };
}
