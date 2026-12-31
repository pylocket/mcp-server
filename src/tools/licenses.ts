import { z } from "zod";
import type { PyLocketClient } from "../client.js";
import { CHANNELS, LICENSE_FILTERS } from "../enums.js";
import { licenseView, pageOf } from "../views.js";
import { ADDS, ENDS, ENDS_EACH_TIME, READS, SETS, appId, confirm, licenseId, needConsent, page, tool } from "./tool.js";

// Shown with the result when an extension converted a free trial.
export const TRIAL_CONVERTED_NOTICE =
  "This free trial is now a paid license. Its $4 license fee was added to the developer's bill.";
// Shown instead when the answer says that no fee was recorded.
export const TRIAL_CONVERTED_NO_FEE_NOTICE =
  "This free trial is now a paid license. No license fee applies to this account.";

const ONLY_SUPPORT = "only PyLocket support can allow more.";
const RESETS = `A license can be reset 3 times in its life. When they are used up, PyLocket refuses, and ${ONLY_SUPPORT}`;

const times = (n: number) => (n === 1 ? "once" : `${n} times`);

/** What the answer says of the count. Without numbers, only the rule. */
function resetsLeft({ resets_used: used, resets_remaining: left }: Record<string, unknown>): string {
  if (typeof used !== "number" || typeof left !== "number") return RESETS;
  const now = `This license has now been reset ${times(used)}.`;
  return left > 0 ? `${now} It can be reset ${times(left)} more.` : `${now} No resets are left; ${ONLY_SUPPORT}`;
}

export const licensesTools = (client: PyLocketClient) => ({
  pylocket_list_licenses: tool({
    annotations: READS,
    description:
      "List an application's licenses, newest first, with the start of each key. pylocket_get_license can show a full key.",
    schema: z.object({
      app_id: appId,
      license_type: z.enum(LICENSE_FILTERS).optional().describe("Only paid licenses, or only trials"),
      license_key: z
        .string()
        .regex(/^[A-Za-z0-9-]+$/, { error: "A license key has only letters, digits and hyphens" })
        .optional()
        .describe("Find a license by its key or the start of it, with the same capital letters"),
      page,
    }),
    handler: async (args) =>
      pageOf(
        licenseView,
        await client.listLicenses(args.app_id, {
          licenseType: args.license_type,
          licenseKey: args.license_key,
          page: args.page,
        })
      ),
  }),

  pylocket_get_license: tool({
    annotations: READS,
    description:
      "Show one license: its status, customer, end date and devices. Leaves out the full key and the customer's download links unless show_key is true.",
    schema: z.object({
      license_id: licenseId,
      app_id: appId.optional().describe("Application UUID (optional, finds the license faster)"),
      show_key: z
        .boolean()
        .optional()
        .describe(
          "Set true only when the developer asks for the full key or the download links, for example to send them to the customer again. They then stay in this conversation."
        ),
    }),
    handler: async (args) => {
      const license = await client.getLicense(args.license_id, args.app_id);
      return args.show_key === true ? license : licenseView(license);
    },
  }),

  pylocket_create_license: tool({
    annotations: ADDS,
    description:
      "Create a new license key for an application. BILLABLE: each license " +
      "records the per-license fee on the developer's next invoice, so it " +
      "needs confirm, and never call this speculatively or in a loop. " +
      "After a call that timed out or was cancelled the " +
      "license may exist: look with pylocket_list_licenses. If it is not " +
      "there, call again with exactly the same arguments, which completes " +
      "that call and creates no second license. Two calls that both got an " +
      "answer create two licenses.",
    schema: z.object({
      app_id: appId,
      email: z.string().optional().describe("Customer email address"),
      device_limit: z
        .number()
        .int()
        .min(1)
        .optional()
        .describe("Max devices for this license (default: 3)"),
      expires_at: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Write the date as YYYY-MM-DD" })
        .optional()
        .describe(
          "License expiration date (YYYY-MM-DD). Converted to a day count for the API."
        ),
      license_type: z
        .enum(["standard", "demo"])
        .optional()
        .describe("License type (default: standard; 'demo' maps to a trial)"),
      channel: z
        .enum(CHANNELS)
        .optional()
        .describe("Sales channel recorded on the license for billing reconciliation (default: api)"),
      idempotency_key: z
        .string()
        .regex(/^[\x21-\x7e]{1,255}$/)
        .optional()
        .describe(
          "Only to repeat a call whose outcome is unknown: the key its error " +
            "message gave, with the same arguments. Leave it out for a new license."
        ),
      confirm,
    }),
    handler: async (args, cancelled) => {
      needConsent(
        args.confirm,
        "A new license adds the license fee to the developer's next invoice (pylocket_get_pricing shows it)."
      );
      return client.createLicense(
        args.app_id,
        {
          email: args.email,
          deviceLimit: args.device_limit,
          expiresAt: args.expires_at,
          licenseType: args.license_type,
          channel: args.channel,
          idempotencyKey: args.idempotency_key,
        },
        cancelled
      );
    },
  }),

  pylocket_revoke_license: tool({
    annotations: ENDS,
    description:
      "Revoke a license key. CANNOT BE UNDONE: the customer can no longer use the app with it, and gets no refund from this. Needs confirm.",
    schema: z.object({ license_id: licenseId, confirm }),
    handler: async (args) => {
      needConsent(
        args.confirm,
        "Revoking cannot be undone: the customer can no longer use the app with this license. It refunds nothing."
      );
      return client.revokeLicense(args.license_id);
    },
  }),

  pylocket_extend_license: tool({
    annotations: SETS,
    description:
      "Extend the expiration date of a license. On a free trial, a later end " +
      "date makes it a paid license and adds its $4 license fee to the " +
      "developer's bill: the API refuses that until convert_trial_to_paid is " +
      "true, so ask the developer first. Renewing a paid license is free.",
    schema: z.object({
      license_id: licenseId,
      expires_at: z
        .string()
        .describe(
          "New expiration date: a day (2027-06-30, until its end in UTC) or a time (2027-06-30T12:00:00Z)"
        ),
      convert_trial_to_paid: z
        .boolean()
        .optional()
        .describe(
          "Set true only after the developer has agreed that this free trial " +
            "becomes a paid license with its $4 license fee."
        ),
    }),
    // Sends the consent only when the developer gave it, and says when the
    // license was converted.
    handler: async (args) => {
      const result = await client.extendLicense(
        args.license_id,
        args.expires_at,
        args.convert_trial_to_paid === true
      );
      if (result?.converted_to_paid === true) {
        const notice =
          result?.license_fee_recorded === false ? TRIAL_CONVERTED_NO_FEE_NOTICE : TRIAL_CONVERTED_NOTICE;
        return { ...result, notice };
      }
      return result;
    },
  }),

  pylocket_reset_license_devices: tool({
    annotations: ENDS_EACH_TIME,
    description:
      "Free all the devices of a license, so that the customer can activate it on others, for example after a computer was replaced. " +
      `CANNOT BE UNDONE. ${RESETS} The answer says how many are left. Needs confirm.`,
    schema: z.object({ license_id: licenseId, confirm }),
    handler: async (args) => {
      needConsent(args.confirm, `Every device of this license has to activate again. ${RESETS}`);
      const answer = await client.resetLicenseDevices(args.license_id);
      return { ...answer, notice: resetsLeft(answer) };
    },
  }),
});
