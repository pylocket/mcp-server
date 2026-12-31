import { z } from "zod";
import type { PyLocketClient } from "../client.js";
import { diagnose } from "../diagnose.js";
import { explain } from "../explain.js";
import { READS, tool } from "./tool.js";

export const helpTools = (client: PyLocketClient) => ({
  pylocket_diagnose: tool({
    annotations: READS,
    description:
      "Find out what stands in the developer's way, in one call: the connection and the API key, the plan, unpaid " +
      "license fees, the identity check, the Stripe connection, the apps and each app's newest build. Each check " +
      "says whether it is in order and what to do. Use it when a call fails and the message does not say why, or " +
      "before the first build. Changes nothing.",
    schema: z.object({}),
    handler: async () => diagnose(client),
  }),

  pylocket_explain_error: tool({
    // It looks the message up in a list of its own, and asks nobody.
    annotations: { ...READS, openWorldHint: false },
    description:
      "Explain an error of PyLocket: the likely cause, the steps that put it right and the guide to read. Takes the " +
      "message of a failed tool, the reason a build failed (pylocket_get_build shows it), or what a protected app " +
      "showed to a customer. Changes nothing, and sends the message to nobody.",
    schema: z.object({
      error: z.string().min(1).max(20_000).describe("The whole message, as it was shown"),
    }),
    handler: async ({ error }) => explain(error),
  }),
});
