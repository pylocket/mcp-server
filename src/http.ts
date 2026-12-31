/**
 * The server over HTTP (--http): one process for several people, or for a
 * client that cannot start a program.
 *
 * Each request brings its own PyLocket API key, so the server has none of its
 * own to lend: PYLOCKET_API_KEY is not read here. A session belongs to the
 * key that opened it, and the key is checked with PyLocket before there is a
 * session, so nobody without an account can fill the server with them.
 */
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer as createHttpServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { currentCall } from "./call.js";
import { PyLocketClient } from "./client.js";
import { PyLocketApiError } from "./errors.js";
import { createServer } from "./server.js";

export interface HttpOptions {
  port: number;
  host: string;
  apiUrl?: string;
  maxSessions?: number;
  maxSessionsPerKey?: number;
  /** Keys that PyLocket refused, from one address in a minute. Further new ones are not asked about. */
  maxRefused?: number;
  /** A session with no request for this long is closed. */
  idleMs?: number;
}

interface Session {
  transport: StreamableHTTPServerTransport;
  client: PyLocketClient;
  /** SHA-256 of the key. The key itself is only in the client. */
  owner: Buffer;
  /** Requests being answered, the open event stream included. */
  active: number;
  lastUsed: number;
}

const digest = (key: string) => createHash("sha256").update(key).digest();

/** The caller's PyLocket API key: `Authorization: Bearer`, or X-API-Key. */
function apiKey(req: IncomingMessage): string | undefined {
  const bearer = req.headers.authorization?.match(/^Bearer +(\S+) *$/i)?.[1];
  const header = req.headers["x-api-key"];
  return bearer ?? (typeof header === "string" && header !== "" ? header : undefined);
}

function refuse(res: ServerResponse, status: number, message: string, headers = {}): void {
  res
    .writeHead(status, { "Content-Type": "application/json", ...headers })
    .end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }));
}

/** Resolves once the server listens. */
export async function serveHttp(options: HttpOptions): Promise<Server> {
  const { maxSessions = 1000, maxSessionsPerKey = 20, maxRefused = 20, idleMs = 30 * 60_000 } = options;
  const sessions = new Map<string, Session>();
  // PyLocket limits what this server may ask in a minute, so wrong keys must
  // not use that up for everybody. Counted before the answer is known.
  const refused = new Map<string, number>();
  const owned = (owner: Buffer) => [...sessions].filter(([, s]) => timingSafeEqual(s.owner, owner));

  /** Hand the request to its session, which stays in use until the answer is out. */
  async function answer(session: Session, req: IncomingMessage, res: ServerResponse): Promise<void> {
    session.active++;
    // An answer cannot be fetched again later, so a connection that breaks
    // before it is out ends the call: as when the agent gives up on it.
    const gone = new AbortController();
    res.on("close", () => {
      session.active--;
      session.lastUsed = Date.now();
      if (!res.writableFinished) gone.abort(new Error("the connection was closed"));
    });
    await currentCall.run({ signal: gone.signal }, () => session.transport.handleRequest(req, res));
  }

  async function open(key: string, owner: Buffer, req: IncomingMessage, res: ServerResponse): Promise<void> {
    // One client for a key, so that a license whose answer was lost is still
    // known when its agent connects again.
    const known = owned(owner)[0]?.[1].client;
    const client = known ?? new PyLocketClient(key, options.apiUrl);
    const from = req.socket.remoteAddress ?? "";
    const wrong = refused.get(from) ?? 0;
    if (!known && wrong >= maxRefused) {
      return refuse(res, 429, "Too many API keys from this address were not accepted. Try again in a minute.", { "Retry-After": "60" });
    }
    refused.set(from, wrong + 1);
    const accepted = () => refused.set(from, Math.max(0, (refused.get(from) ?? 0) - 1));
    try {
      await currentCall.run({ signal: AbortSignal.timeout(15_000) }, () => client.getProfile());
      accepted();
    } catch (err) {
      if (err instanceof PyLocketApiError && [401, 403].includes(err.statusCode)) {
        return refuse(res, 401, "PyLocket does not accept this API key.", { "WWW-Authenticate": "Bearer" });
      }
      accepted(); // or at least not refused
      return refuse(res, 503, "PyLocket could not check the API key. Try again in a minute.", { "Retry-After": "60" });
    }
    const mine = owned(owner).sort(([, a], [, b]) => a.lastUsed - b.lastUsed);
    if (mine.length >= maxSessionsPerKey) await mine[0][1].transport.close();
    if (sessions.size >= maxSessions) return refuse(res, 503, "The server is full. Try again later.", { "Retry-After": "60" });

    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: randomUUID,
      onsessioninitialized: (id) => {
        sessions.set(id, session);
      },
    });
    const session: Session = { transport, client, owner, active: 0, lastUsed: Date.now() };
    await createServer(client, { localFiles: false }).connect(transport);
    const { onclose } = transport; // the protocol's own
    transport.onclose = () => {
      if (transport.sessionId) sessions.delete(transport.sessionId);
      onclose?.();
    };
    await answer(session, req, res);
    if (!transport.sessionId) await transport.close(); // not an initialize request: refused
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (new URL(req.url ?? "/", "http://localhost").pathname !== "/mcp") return refuse(res, 404, "The server is at /mcp.");
    // Only browsers send Origin, for a page that asks on its visitor's behalf.
    if (req.headers.origin !== undefined) return refuse(res, 403, "Requests from web pages are not served.");
    const key = apiKey(req);
    if (key === undefined) {
      return refuse(res, 401, "Send your PyLocket API key as Authorization: Bearer <key>.", { "WWW-Authenticate": "Bearer" });
    }
    const owner = digest(key);
    const id = req.headers["mcp-session-id"];
    if (id !== undefined) {
      const session = typeof id === "string" ? sessions.get(id) : undefined;
      // Another key's session is not there for this one. The client then opens its own.
      if (!session || !timingSafeEqual(session.owner, owner)) return refuse(res, 404, "No such session. Connect again.");
      return answer(session, req, res);
    }
    if (req.method !== "POST") return refuse(res, 400, "Connect first: POST an initialize request.");
    return open(key, owner, req, res);
  }

  const server = createHttpServer((req, res) => {
    handle(req, res).catch((err) => {
      process.stderr.write(`[pylocket] ${err instanceof Error ? err.message : err}\n`);
      if (!res.headersSent) refuse(res, 500, "The server failed to answer.");
      else res.destroy();
    });
  });
  const sweep = setInterval(() => {
    for (const { transport, active, lastUsed } of [...sessions.values()]) {
      if (active === 0 && Date.now() - lastUsed >= idleMs) void transport.close();
    }
  }, Math.min(idleMs, 60_000));
  sweep.unref();
  const forget = setInterval(() => refused.clear(), 60_000);
  forget.unref();
  server.on("close", () => (clearInterval(sweep), clearInterval(forget)));

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, options.host, resolve);
  });
  return server;
}
