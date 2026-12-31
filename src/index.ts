#!/usr/bin/env node

/**
 * PyLocket MCP Server
 *
 * Lets AI agents protect, license, and distribute Python applications
 * through natural language. Works with Claude Code, Cursor, Windsurf,
 * and any MCP-compatible AI tool.
 *
 * Configuration:
 *   PYLOCKET_API_KEY  — Your PyLocket API key (required; not used with --http)
 *   PYLOCKET_API_URL  — API base URL (default: https://api.pylocket.com)
 *   PYLOCKET_DEBUG    — 1: a trace on stderr (debug.ts)
 *   PYLOCKET_TELEMETRY, PYLOCKET_NO_TELEMETRY — usage data, off by default (telemetry.ts)
 */

import type { AddressInfo } from "node:net";
import { parseArgs } from "node:util";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { currentCall } from "./call.js";
import { PyLocketClient, baseUrl } from "./client.js";
import { debug, reason } from "./debug.js";
import { KYC_WARNING } from "./errors.js";
import { createServer } from "./server.js";
import { telemetry } from "./telemetry.js";
import { VERSION } from "./version.js";

const USAGE = `Usage: pylocket-mcp [--http [--port 3000] [--host 127.0.0.1]]

Without options it talks to one AI tool over standard input and output, with
the key in PYLOCKET_API_KEY.

  --http         Serve over HTTP at /mcp. Every request brings its own key:
                 Authorization: Bearer <PyLocket API key>
  --port <n>     Port for --http (default: 3000)
  --host <name>  Address for --http (default: 127.0.0.1, this computer only)
  --version      Print the version
  --help         Print this

PYLOCKET_DEBUG=1 writes what it does to standard error.
`;

const WRONG_ADDRESS =
  "Error: PYLOCKET_API_URL must be an address that starts with https://, such as https://api.pylocket.com, " +
  "with no user name, password or query. Leave it out to use PyLocket's own.\n";

function fail(message: string): never {
  process.stderr.write(message);
  process.exit(1);
}

/**
 * PYLOCKET_API_URL, checked: every request to it carries the API key, so plain
 * http is for this computer only. A wrong one is not printed, here or later by
 * fetch: it can hold a password.
 */
function apiAddress(raw: string): string {
  const url = URL.canParse(raw) ? new URL(raw) : fail(WRONG_ADDRESS);
  const here = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const safe = url.protocol === "https:" || (url.protocol === "http:" && here);
  if (!safe || url.username || url.password || url.search || url.hash) fail(WRONG_ADDRESS);
  return url.origin + url.pathname;
}

function options() {
  try {
    const { values } = parseArgs({
      options: {
        http: { type: "boolean", default: false },
        port: { type: "string" },
        host: { type: "string" },
        version: { type: "boolean", default: false },
        help: { type: "boolean", default: false },
      },
    });
    if (!values.http && (values.port ?? values.host) !== undefined) throw new Error("--port and --host need --http");
    const port = values.port ?? "3000";
    if (!/^\d{1,5}$/.test(port) || Number(port) > 65_535) throw new Error(`--port ${port} is not a port`);
    return { ...values, port: Number(port), host: values.host ?? "127.0.0.1" };
  } catch (err) {
    return fail(`Error: ${err instanceof Error ? err.message : err}\n\n${USAGE}`);
  }
}

/** Without the account's identity check a finished build cannot be downloaded: say so now, not then. */
async function warnOfIdentityCheck(client: PyLocketClient): Promise<void> {
  try {
    const kyc = await currentCall.run({ signal: AbortSignal.timeout(10_000) }, () => client.getKycStatus());
    if (kyc.platform_kyc_required && kyc.kyc_status !== "approved") process.stderr.write(`${KYC_WARNING}\n`);
  } catch (err) {
    // The first call that needs the API says what is wrong.
    debug("identity check not read: %j", reason(err));
  }
}

async function stdio(apiUrl?: string): Promise<void> {
  const apiKey = process.env.PYLOCKET_API_KEY?.trim();
  if (!apiKey) {
    fail(
      "Error: PYLOCKET_API_KEY environment variable is required.\n" +
        "Get your API key at https://portal.pylocket.com/settings\n"
    );
  }
  // fetch refuses such a key with an error that quotes it, which the agent would read.
  if (/[^\x21-\x7e]/.test(apiKey)) {
    fail("Error: PYLOCKET_API_KEY holds a space, a line break or another character that no API key has. Copy the key again.\n");
  }
  const client = new PyLocketClient(apiKey, apiUrl);
  const onCall = telemetry(apiUrl);
  debug("version %s, Node %s, %s, usage data %s", VERSION, process.versions.node, baseUrl(apiUrl), onCall ? "on" : "off");
  await createServer(client, { localFiles: true, onCall }).connect(new StdioServerTransport());
  process.stderr.write("PyLocket MCP server running on stdio\n");
  await warnOfIdentityCheck(client);
}

async function http(host: string, port: number, apiUrl?: string): Promise<void> {
  // Loaded here only: a server on stdio needs none of it. No usage data from
  // here: the calls are other people's, who turned nothing on.
  const { serveHttp } = await import("./http.js");
  const server = await serveHttp({ host, port, apiUrl });
  const { address, family, port: at } = server.address() as AddressInfo;
  if (process.env.PYLOCKET_API_KEY) {
    process.stderr.write("PYLOCKET_API_KEY is not used with --http: every request brings its own key.\n");
  }
  if (!/^(127\.|::1$)/.test(address)) {
    process.stderr.write("Other computers can reach this address. Put HTTPS in front of it: the requests carry API keys.\n");
  }
  // Last, so that whoever waits for this line has read the others.
  process.stderr.write(`PyLocket MCP server running on http://${family === "IPv6" ? `[${address}]` : address}:${at}/mcp\n`);
}

async function main(): Promise<void> {
  const { help, version, http: overHttp, host, port } = options();
  if (help) process.stdout.write(USAGE);
  else if (version) process.stdout.write(`${VERSION}\n`);
  else {
    const given = process.env.PYLOCKET_API_URL;
    const apiUrl = given ? apiAddress(given) : undefined;
    await (overHttp ? http(host, port, apiUrl) : stdio(apiUrl));
  }
}

main().catch((err) => fail(`Fatal: ${err}\n`));
