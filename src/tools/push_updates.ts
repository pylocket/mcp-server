import { z } from "zod";
import type { PyLocketClient } from "../client.js";
import { ENDS, ENDS_EACH_TIME, appId, buildId, confirm, licenseId, needConsent, tool } from "./tool.js";

const target = buildId
  .optional()
  .describe("Build UUID to push. Leave it out for the newest build the app gives its users");

/** Ask with the numbers, and name the build, so that the yes is to this one. */
const ask = (who: string, p: Record<string, unknown>) =>
  needConsent(
    false,
    `This offers version ${p.target_version} (build_id ${p.target_build_id}) to ${who}. ${p.will_produce_popups} of ${p.total_active_devices} active devices would show an update prompt, and those that install it cannot be moved back from here.`
  );

export const pushUpdateTools = (client: PyLocketClient) => ({
  pylocket_push_app_update: tool({
    annotations: ENDS_EACH_TIME,
    description:
      "Offer a build as an update to EVERY user of an app: each active device on another build shows an update prompt at its next start. CANNOT BE UNDONE for a device that has installed it. Needs confirm: a call without it changes nothing and says how many devices it would reach. Pro plan only.",
    schema: z.object({
      app_id: appId,
      build_id: target,
      release_notes: z.string().max(4000).optional().describe("What is new, shown to the users in the prompt"),
      confirm,
    }),
    handler: async (args) => {
      if (args.confirm !== true) ask("every user of this app", await client.previewAppPush(args.app_id, args.build_id));
      return client.pushAppUpdate(args.app_id, args.build_id, args.release_notes);
    },
  }),

  pylocket_clear_app_push: tool({
    annotations: ENDS,
    description:
      "Stop offering the update that pylocket_push_app_update started. Devices that already installed it keep it. An update pushed to a single license stays.",
    schema: z.object({ app_id: appId }),
    handler: (args) => client.clearAppPush(args.app_id),
  }),

  pylocket_push_license_update: tool({
    annotations: ENDS_EACH_TIME,
    description:
      "Offer a build as an update to the devices of ONE license. It goes before the app's own update. CANNOT BE UNDONE for a device that has installed it. Needs confirm: a call without it changes nothing and says how many devices it would reach. Pro plan only.",
    schema: z.object({ license_id: licenseId, build_id: target, confirm }),
    handler: async (args) => {
      if (args.confirm !== true) ask("the devices of this license", await client.previewLicensePush(args.license_id, args.build_id));
      return client.pushLicenseUpdate(args.license_id, args.build_id);
    },
  }),

  pylocket_clear_license_push: tool({
    annotations: ENDS,
    description:
      "Stop offering the update that pylocket_push_license_update started. The license follows the app's own update again. Devices that already installed it keep it.",
    schema: z.object({ license_id: licenseId }),
    handler: (args) => client.clearLicensePush(args.license_id),
  }),
});
