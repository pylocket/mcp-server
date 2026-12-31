import { z } from "zod";
import type { PyLocketClient } from "../client.js";
import { ADDS, ENDS, ENDS_EACH_TIME, READS, appId, confirm, needConsent, tool } from "./tool.js";

// The webhook's address is the developer's own and often holds a token, so
// the tools show its host only, and take it out of an error that quotes it.
const hide = (text: unknown, address: unknown) =>
  typeof text === "string" && address ? text.replaceAll(String(address), "<the webhook address>") : text;

interface Delivery {
  [field: string]: unknown;
  url?: string;
  error_message?: string | null;
}

export const webhookTools = (client: PyLocketClient) => ({
  pylocket_set_webhook: tool({
    annotations: ENDS_EACH_TIME,
    description:
      "Send an app's build events (finished, failed, rejected, released, unreleased) to an HTTPS address. PyLocket makes the signing secret and returns it ONCE: give it to the developer to store, because no call shows it again. If the app has a webhook already, its secret stops working, so that needs confirm.",
    schema: z.object({
      app_id: appId,
      url: z
        .string()
        .regex(/^https:\/\//i, { error: "The address must start with https://" })
        .describe("HTTPS address that receives the events"),
      confirm,
    }),
    handler: async (args) => {
      if (args.confirm !== true && (await client.getApp(args.app_id)).webhook_url) {
        needConsent(
          false,
          "This app already has a webhook. Setting it again makes a new signing secret, and the old one stops working at once."
        );
      }
      return client.setWebhook(args.app_id, args.url);
    },
  }),

  pylocket_remove_webhook: tool({
    annotations: ENDS,
    description:
      "Stop sending an app's build events. CANNOT BE UNDONE: the signing secret is gone, and a webhook set later gets a new one. Needs confirm.",
    schema: z.object({ app_id: appId, confirm }),
    handler: async (args) => {
      needConsent(
        args.confirm,
        "The app's build events are no longer sent, and the signing secret is gone: a webhook set later gets a new one."
      );
      return client.removeWebhook(args.app_id);
    },
  }),

  pylocket_test_webhook: tool({
    annotations: ADDS,
    description: "Send a test event to an app's webhook and say whether the receiver accepted it",
    schema: z.object({ app_id: appId }),
    handler: async (args) => {
      const { url, error, ...result } = await client.testWebhook(args.app_id);
      return error === undefined ? result : { ...result, error: hide(error, url) };
    },
  }),

  pylocket_get_webhook_status: tool({
    annotations: READS,
    description:
      "Show whether an app has a webhook, the host it sends to, and its last deliveries. Never shows the full address or the signing secret.",
    schema: z.object({
      app_id: appId,
      limit: z.number().int().min(1).max(100).optional().describe("How many deliveries to show (default: 5)"),
    }),
    handler: async (args) => {
      const { webhook_url } = await client.getApp(args.app_id);
      const { total, deliveries } = await client.listWebhookDeliveries(args.app_id, args.limit ?? 5);
      return {
        configured: Boolean(webhook_url),
        host: webhook_url ? new URL(String(webhook_url)).host : null,
        total_deliveries: total,
        recent_deliveries: (deliveries as Delivery[]).map(({ url, error_message, ...delivery }) => ({
          ...delivery,
          error_message: hide(error_message, url),
        })),
      };
    },
  }),
});
