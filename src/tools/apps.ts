import { z } from "zod";
import type { PyLocketClient } from "../client.js";
import { appView, pageOf } from "../views.js";
import { ADDS, ENDS, READS, SETS, appId, confirm, needConsent, page, tool } from "./tool.js";

export const appsTools = (client: PyLocketClient) => ({
  pylocket_list_apps: tool({
    annotations: READS,
    description: "List all applications registered with your PyLocket account",
    schema: z.object({
      page,
      page_size: z.number().int().min(1).max(100).optional().describe("Items per page (default: 20)"),
    }),
    handler: async (args) => pageOf(appView, await client.listApps(args.page, args.page_size)),
  }),

  pylocket_create_app: tool({
    annotations: ADDS,
    description: "Create a new application to protect with PyLocket",
    schema: z.object({
      name: z.string().describe("Application name"),
      description: z.string().optional().describe("Application description"),
    }),
    handler: async (args) => appView(await client.createApp(args.name, args.description)),
  }),

  pylocket_get_app: tool({
    annotations: READS,
    description: "Get details of a specific application",
    schema: z.object({ app_id: appId }),
    handler: async (args) => appView(await client.getApp(args.app_id)),
  }),

  pylocket_update_app: tool({
    annotations: SETS,
    description: "Update application settings (name, description, Stripe price ID)",
    schema: z.object({
      app_id: appId,
      name: z.string().optional().describe("New app name"),
      description: z.string().optional().describe("New description"),
      stripe_price_id: z.string().optional().describe("Stripe Price ID for sales (starts with price_)"),
    }),
    handler: async ({ app_id, ...updates }) => appView(await client.updateApp(app_id, updates)),
  }),

  pylocket_delete_app: tool({
    annotations: ENDS,
    description:
      "Delete (archive) an application. CANNOT BE UNDONE: no call restores it, and it takes no new sales " +
      "or licenses. Needs confirm.",
    schema: z.object({ app_id: appId, confirm }),
    handler: async (args) => {
      needConsent(
        args.confirm,
        "Deleting this app cannot be undone: no call restores it, and it takes no new sales or licenses."
      );
      await client.deleteApp(args.app_id);
      return { deleted: true, app_id: args.app_id };
    },
  }),
});
