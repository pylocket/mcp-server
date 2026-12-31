import { z } from "zod";
import type { PyLocketClient } from "../client.js";
import { PyLocketApiError } from "../errors.js";
import { ENDS, ENDS_EACH_TIME, SETS, appId, confirm, needConsent, tool } from "./tool.js";

const SETTINGS = "https://portal.pylocket.com/settings";
const CONNECT_FIRST = `The developer has not connected a Stripe account. Open ${SETTINGS}, go to Sales & Payments and connect it, then try again.`;
const PRICE_FIRST = `This app has no Stripe price. Set its Stripe Price ID with pylocket_update_app (stripe_price_id), or in the app's settings in the portal, then try again. ${SETTINGS} → Sales & Payments shows the connected Stripe account.`;

/** A 400 names what is missing only in prose: read the app and say what to do. */
async function withHint<T>(client: PyLocketClient, app: string, call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (err) {
    if (!(err instanceof PyLocketApiError) || err.statusCode !== 400) throw err;
    const found = await client.getApp(app).catch(() => undefined);
    if (found && !found.developer_stripe_account_id) throw new Error(CONNECT_FIRST);
    if (found && !found.stripe_price_id) throw new Error(PRICE_FIRST);
    throw err;
  }
}

const redirect = z
  .string()
  .regex(/^https:\/\//i, { error: "The address must start with https://" })
  .optional()
  .describe("Page the buyer sees after paying. Leave it out for PyLocket's own thank-you page");

export const paymentLinkTools = (client: PyLocketClient) => ({
  pylocket_create_payment_link: tool({
    annotations: SETS,
    description:
      "Get the app's Stripe payment link, a page where anyone can buy the app. Makes it if there is none, else returns the one there is. Needs a connected Stripe account and a Stripe price on the app. The link itself costs nothing: PyLocket's license fee is due on each sale. pylocket_remove_payment_link stops it.",
    schema: z.object({ app_id: appId, redirect_url: redirect }),
    handler: (args) => withHint(client, args.app_id, () => client.createPaymentLink(args.app_id, args.redirect_url)),
  }),

  pylocket_regenerate_payment_link: tool({
    annotations: ENDS_EACH_TIME,
    description:
      "Replace the app's Stripe payment link with a new one, for example after its price changed. CANNOT BE UNDONE: the old link stops working wherever it was shared. Needs confirm.",
    schema: z.object({ app_id: appId, redirect_url: redirect, confirm }),
    handler: async (args) => {
      needConsent(
        args.confirm,
        "The app's current payment link stops working for good, wherever it was shared, and a new link replaces it."
      );
      return withHint(client, args.app_id, () => client.regeneratePaymentLink(args.app_id, args.redirect_url));
    },
  }),

  pylocket_remove_payment_link: tool({
    annotations: ENDS,
    description:
      "Switch off the app's Stripe payment link, so nobody can buy through it. CANNOT BE UNDONE: a link made later has another address. Needs confirm.",
    schema: z.object({ app_id: appId, confirm }),
    handler: async (args) => {
      needConsent(
        args.confirm,
        "Nobody can buy the app through its payment link any more. A link made later has another address, so every shared copy stays dead."
      );
      return client.removePaymentLink(args.app_id);
    },
  }),
});
