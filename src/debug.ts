/**
 * A trace for whoever looks into a problem: on stderr, and only with
 * PYLOCKET_DEBUG=1. stdout belongs to the protocol. A developer may send the
 * trace on, so it never holds a key, a URL's query or storage address, or
 * what a request or an answer contains.
 */
import { format } from "node:util";

export function debug(message: string, ...args: unknown[]): void {
  if (process.env.PYLOCKET_DEBUG !== "1") return;
  process.stderr.write(`${new Date().toISOString()} [pylocket] ${format(message, ...args)}\n`);
}

/** Why there was no answer: the system's own code for it, if it has one. */
export function reason(err: unknown): string {
  const { message, cause } = err instanceof Error ? err : { message: String(err), cause: undefined };
  return (cause as { code?: string } | undefined)?.code ?? message;
}

/** fetch, with its start and its end in the trace. `what` stands for the URL, which can hold a secret. */
export async function tracedFetch(what: string, url: string, init: RequestInit): Promise<Response> {
  debug("-> %s", what);
  const start = Date.now();
  try {
    const resp = await fetch(url, init);
    const requestId = resp.headers.get("X-Request-ID");
    debug("<- %s: HTTP %d after %d ms%s", what, resp.status, Date.now() - start, requestId ? ` (request_id ${requestId})` : "");
    return resp;
  } catch (err) {
    debug("<- %s: no answer after %d ms: %j", what, Date.now() - start, reason(err));
    throw err;
  }
}
