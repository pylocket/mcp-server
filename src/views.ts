/**
 * What the agent is shown of a record. The API returns the whole record to
 * its owner; what a tool returns also goes to the AI service and stays in the
 * conversation, so anything that works like a key is left out unless the tool
 * is there to hand it over.
 */
type Row = Record<string, unknown>;

const without = (row: Row, ...fields: string[]): Row =>
  Object.fromEntries(Object.entries(row).filter(([field]) => !fields.includes(field)));

/** An app, without the two webhook addresses: such an address holds a token. */
export const appView = (app: Row): Row => ({
  ...without(app, "webhook_url", "partner_webhook_url"),
  webhook_configured: Boolean(app.webhook_url),
});

/** A license, without its key and the links that download the app with it. */
export const licenseView = (license: Row): Row =>
  without(license, "license_key", "delivery_url", "direct_link_url", "stripe_checkout_session_id");

/** One page of the API's lists, `{data, meta}`, with each row as `view` shows it. */
export const pageOf = (view: (row: Row) => Row, page: Row): Row =>
  Array.isArray(page.data) ? { ...page, data: page.data.map(view) } : page;
