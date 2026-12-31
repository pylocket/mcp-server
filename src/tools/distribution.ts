import { z } from "zod";
import type { PyLocketClient } from "../client.js";
import { ADDS, READS, appId, confirm, needConsent, tool } from "./tool.js";

export const distributionTools = (client: PyLocketClient) => ({
  pylocket_create_direct_link: tool({
    annotations: ADDS,
    description:
      "Generate a one-time download link for sharing a protected app with an end-user. The link shows a branded " +
      "download page where the recipient enters their name and email to receive the app. BILLABLE: whoever uses " +
      "the link gets a license, and its license fee goes on the developer's next invoice. " +
      "It works once, within 30 days. Needs confirm.",
    schema: z.object({
      app_id: appId.describe("Application UUID (must have at least one completed build)"),
      confirm,
    }),
    handler: async (args) => {
      needConsent(
        args.confirm,
        "Whoever uses this link gets the app and a license. The license fee then goes on the developer's next invoice."
      );
      return client.createDirectLink(args.app_id);
    },
  }),

  pylocket_whoami: tool({
    annotations: READS,
    description: "Show the current developer profile, subscription status, and API key info",
    schema: z.object({}),
    handler: async () => client.getProfile(),
  }),

  pylocket_get_pricing: tool({
    annotations: READS,
    description:
      "Show PyLocket's own current prices: the yearly subscription, the fee per license, the free downloads per app and yearly totals at several storage sizes. These are what the developer pays PyLocket, not what the developer's customers pay.",
    schema: z.object({}),
    handler: async () => {
      const p = await client.getPricing();
      return {
        annual_subscription_price_cents: p.annual_subscription_price_cents,
        annual_subscription_price_label: p.annual_subscription_price_label,
        license_fee_cents: p.license_fee_cents,
        license_fee_label: p.license_fee_label,
        free_build_download_limit: p.free_build_download_limit,
        example_fees: p.example_fees,
        features: p.features,
      };
    },
  }),
});
