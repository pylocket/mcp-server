/**
 * What the tool call being served shares with the API client: that the agent
 * gave up on it, and how to tell the agent how far it is. Kept beside the
 * call, not passed to every method.
 */
import { AsyncLocalStorage } from "node:async_hooks";

export interface Call {
  /** Aborted when the agent gives up on the call. */
  signal?: AbortSignal;
  /** When (Date.now()) the call has to be over: a 429 is not waited out past it. */
  deadline?: number;
  /** Tell the agent how far the call is. Without `percent`, where it was. */
  report?: (message: string, percent?: number) => void;
}

export const currentCall = new AsyncLocalStorage<Call>();

/** Call `then` when the signal aborts; at once if it already has. */
export function onAbort(signal: AbortSignal | undefined, then: () => void): void {
  if (signal?.aborted) then();
  else signal?.addEventListener("abort", then, { once: true });
}

/** Wait `ms`, or until the signal aborts: then throw its reason. */
export function wait(ms: number, signal = currentCall.getStore()?.signal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const stop = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, ms);
    signal?.addEventListener("abort", stop, { once: true });
  });
}

/**
 * Run `work` with `ms` for all of its requests and waits together. They end
 * when that time is over, with an error that says so, and before it when the
 * agent gives up on the call.
 */
export async function within<T>(ms: number, work: () => Promise<T>): Promise<T> {
  const call = currentCall.getStore();
  const stop = new AbortController();
  onAbort(call?.signal, () => stop.abort(call?.signal?.reason));
  const timer = setTimeout(() => stop.abort(new Error(`no answer within ${ms / 1000} seconds`)), ms);
  try {
    return await currentCall.run({ ...call, signal: stop.signal, deadline: Date.now() + ms }, work);
  } finally {
    clearTimeout(timer);
  }
}
