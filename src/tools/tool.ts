/** What every tool module is made of. */
import type { ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

export interface Tool<S extends z.ZodRawShape = z.ZodRawShape> {
  description: string;
  /** What the agent's client may assume, one of the kinds below. */
  annotations: ToolAnnotations;
  /** Reads a file of the computer it runs on, so it is not offered over HTTP. */
  readsFiles?: true;
  schema: z.ZodObject<S>;
  handler: (args: z.infer<z.ZodObject<S>>, cancelled?: AbortSignal) => Promise<unknown>;
}

/** A tool whose handler takes what its own schema describes. */
export const tool = <S extends z.ZodRawShape>(definition: Tool<S>): Tool<S> => definition;

// The kinds of tool. Each hint is stated: a client takes a missing one for
// the worst case.
/** Only shows something. */
export const READS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
/** Adds something; again adds another. */
export const ADDS = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
/** Sets something that the same tool can set back; again changes nothing more. */
export const SETS = { ...ADDS, idempotentHint: true };
/** Ends or replaces something; again changes nothing more. */
export const ENDS = { ...SETS, destructiveHint: true };
/** Ends or replaces something, each time. */
export const ENDS_EACH_TIME = { ...ENDS, idempotentHint: false };

/**
 * An id argument. Refused here, with what to do about it, when the agent
 * made it up; the client checks it again on its way into a URL.
 */
const uuid = (what: string) =>
  z
    .guid({
      error: (issue) =>
        typeof issue.input === "string"
          ? `Not a valid id: ${JSON.stringify(issue.input.slice(0, 60))}. Ids are UUIDs. List the apps, builds or licenses to find the right one.`
          : undefined,
    })
    .describe(what);

export const appId = uuid("Application UUID");
export const buildId = uuid("Build UUID");
export const licenseId = uuid("License UUID");
export const page = z.number().int().min(1).optional().describe("Page number (default: 1)");

/**
 * On every tool that can add a license fee or cannot be undone;
 * pylocket_extend_license has convert_trial_to_paid instead.
 */
export const confirm = z
  .boolean()
  .optional()
  .describe(
    "Set true only after the developer has agreed to exactly this. Without it nothing is done, and the answer says what would happen."
  );

/** Stop here unless the developer agreed. `what` says what the call would do. */
export function needConsent(given: boolean | undefined, what: string): void {
  if (given !== true) {
    throw new Error(
      `Nothing was done. ${what} Ask the developer. If they agree, make the same call with confirm set to true.`
    );
  }
}
