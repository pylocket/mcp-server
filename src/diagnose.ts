/**
 * pylocket_diagnose: what stands in the developer's way, read from the account
 * in four requests. It changes nothing, and it leaves out the e-mail address,
 * the payment provider's ids and the webhooks' addresses.
 */
import { currentCall, within } from "./call.js";
import type { PyLocketClient } from "./client.js";
import { reason } from "./debug.js";
import { KYC_PAGE, PyLocketApiError } from "./errors.js";

const SETTINGS = "https://portal.pylocket.com/settings";
const BILLING = "https://portal.pylocket.com/billing";
const SUPPORT = "https://docs.pylocket.com/part-5-license/terms/";

/** An agent's client waits 60 seconds by default. */
const TIME_LIMIT = 25_000; // ms
/** The most apps the API puts on one page. */
const APPS = 200;
/** How many builds are named one by one. */
const NAMED = 10;

interface Check {
  check: "connection" | "plan" | "license_fees" | "identity_check" | "payments" | "apps" | "builds";
  /** attention: there is something to do. info: good to know. unknown: PyLocket did not say. */
  status: "ok" | "info" | "attention" | "unknown";
  detail: string;
  what_to_do?: string;
  /** The apps or builds that `detail` is about. */
  which?: Record<string, unknown>[];
}

interface App {
  id?: string;
  name?: string;
  status?: string;
  latest_build?: { id: string; version: string; status: string; held?: boolean; created_at: string } | null;
}

const appCount = (n: number) => `${n} ${n === 1 ? "app" : "apps"}`;

const NEEDS_PRO = "The PyLocket MCP server is part of the Pro plan, which is not active on this account.";

/** Why PyLocket cannot be used at all. */
function noConnection(err: unknown): Check {
  const check = "connection";
  const status = "attention";
  if (!(err instanceof PyLocketApiError)) {
    return {
      check,
      status,
      detail: `PyLocket did not answer: ${reason(err)}.`,
      what_to_do:
        "Check the internet connection, and whether a firewall or a proxy keeps this computer from PyLocket. If PYLOCKET_API_URL is set, take it out unless PyLocket asked for it.",
    };
  }
  const id = err.requestId ? ` (request_id: ${err.requestId})` : "";
  if (err.statusCode === 401) {
    return {
      check,
      status,
      detail: "PyLocket does not accept the API key. It was not copied whole, or a newer key has replaced it.",
      what_to_do: `If the key is lost, make a new one at ${SETTINGS}#api-keys. The old one then stops working everywhere. Put the new key in the AI tool's settings and restart the tool.`,
    };
  }
  if (err.statusCode === 403 && err.message.includes("is a Pro feature")) {
    return { check: "plan", status, detail: NEEDS_PRO, what_to_do: `The developer upgrades to Pro, or pays an open Pro payment, at ${BILLING}.` };
  }
  if (err.statusCode === 403) {
    return { check, status, detail: `PyLocket refuses this account: ${err.message}${id}.`, what_to_do: `Write to PyLocket's support: ${SUPPORT}` };
  }
  return {
    check,
    status,
    detail: `PyLocket answered with an error, HTTP ${err.statusCode}${id}.`,
    what_to_do: `Try again in a few minutes. If it stays, write to PyLocket's support with the request_id: ${SUPPORT}`,
  };
}

function plan(status: unknown): Check {
  const check = "plan";
  switch (status) {
    case "active":
    case "trialing":
      return { check, status: "ok", detail: "The Pro plan is active." };
    case "free":
      return {
        check,
        status: "attention",
        detail: NEEDS_PRO,
        what_to_do: `The developer upgrades to Pro at ${BILLING}.`,
      };
    case "past_due":
      return {
        check,
        status: "attention",
        detail: "The last payment for the Pro plan did not go through. Until it is paid, protected builds can't be downloaded, new paid licenses are refused, new free trials have the Free plan's limit, and new prices, purchase options and payment links wait. Updates stay open.",
        what_to_do: `The developer pays the open invoice or changes the payment method at ${BILLING}.`,
      };
    case undefined:
      return { check, status: "unknown", detail: "PyLocket did not say which plan the account has." };
    default:
      return {
        check,
        status: "attention",
        detail: `The Pro plan is not active (${status}). Once it has ended, buy pages and the payment links that PyLocket made take no payment until it is renewed.`,
        what_to_do: `The developer can renew it at ${BILLING}.`,
      };
  }
}

/** The monthly invoice for license fees: one of its own, beside the Pro plan's. */
function licenseFees({ refuses_paid_licences }: Awaited<ReturnType<PyLocketClient["getMeteredStatus"]>>): Check {
  const check = "license_fees";
  if (refuses_paid_licences === undefined) return { check, status: "unknown", detail: "PyLocket did not say whether an invoice for license fees is unpaid." };
  return refuses_paid_licences
    ? {
        check,
        status: "attention",
        detail: "An invoice for license fees is not paid. Until it is paid, new paid licenses are refused.",
        what_to_do: `The developer pays the open invoice or changes the payment method at ${BILLING}.`,
      }
    : { check, status: "ok", detail: "No invoice for license fees holds back new licenses." };
}

function identity({ platform_kyc_required, kyc_status }: Awaited<ReturnType<PyLocketClient["getKycStatus"]>>): Check {
  const check = "identity_check";
  if (platform_kyc_required === undefined) return { check, status: "unknown", detail: "PyLocket did not say whether the identity check is done." };
  if (!platform_kyc_required) return { check, status: "ok", detail: "No identity check is needed." };
  const until = "Until it is done, no protected build can be downloaded, shared or sold.";
  switch (kyc_status) {
    case "approved":
      return { check, status: "ok", detail: "The identity check is done." };
    case "manual_review":
      return { check, status: "info", detail: `PyLocket's team is looking at the identity check, and writes an e-mail when it is done. ${until}` };
    case "rejected":
      return {
        check,
        status: "attention",
        detail: `The identity check was not successful. ${until}`,
        what_to_do: `The developer reads why, and starts it again, at ${KYC_PAGE}.`,
      };
    default:
      return {
        check,
        status: "attention",
        detail: `The account's one-time identity check is not finished. ${until}`,
        what_to_do: `The developer completes it at ${KYC_PAGE}.`,
      };
  }
}

function payments(account: unknown): Check {
  const check = "payments";
  return account
    ? { check, status: "ok", detail: "A Stripe account is connected." }
    : {
        check,
        status: "info",
        detail: "No Stripe account is connected, so the apps cannot be sold through a payment link. Licenses sold elsewhere work without one.",
        what_to_do: `To use payment links, the developer connects Stripe at ${SETTINGS}, under Sales & Payments.`,
      };
}

function apps(rows: App[], total: number): Check[] {
  const check = "apps";
  if (total === 0) return [{ check, status: "info", detail: "There is no app yet.", what_to_do: "Create one with pylocket_create_app, then protect a file for it with pylocket_protect." }];
  const more = total > rows.length ? ` Only the first ${rows.length} were looked at.` : "";
  const disabled = rows.filter((app) => app.status === "killed");
  const found: Check = disabled.length
    ? {
        check,
        status: "attention",
        detail: `PyLocket has disabled ${appCount(disabled.length)} of ${total}. A disabled app cannot be changed, downloaded or sold.${more}`,
        what_to_do: `Write to PyLocket's support: ${SUPPORT}`,
        which: disabled.slice(0, NAMED).map(({ id, name }) => ({ app: name, app_id: id })),
      }
    : { check, status: "ok", detail: `The account has ${appCount(total)}.${more}` };
  return [found, builds(rows)];
}

function builds(rows: App[]): Check {
  const check = "builds";
  const latest = rows.flatMap(({ id: app_id, name: app, latest_build: build }) =>
    // The apps list writes the status in capitals, a single build in small letters.
    build ? [{ app, app_id, build_id: build.id, version: build.version, status: build.status.toLowerCase(), created_at: build.created_at, held: build.held }] : []
  );
  const which = (found: typeof latest) => found.slice(0, NAMED).map(({ held, ...build }) => build);
  const failed = latest.filter(({ status }) => status === "failed" || status === "rejected");
  if (failed.length) {
    return {
      check,
      status: "attention",
      detail: `The newest build of ${appCount(failed.length)} failed or was refused.`,
      what_to_do: "Read why with pylocket_get_build, then give that text to pylocket_explain_error.",
      which: which(failed),
    };
  }
  const held = latest.filter((build) => build.held);
  if (held.length) {
    return {
      check,
      status: "info",
      detail: `PyLocket is checking the newest build of ${appCount(held.length)} before it can be downloaded. There is nothing to do, and earlier builds are not affected.`,
      which: which(held),
    };
  }
  return latest.length
    ? { check, status: "ok", detail: "No app's newest build has failed." }
    : { check, status: "info", detail: "Nothing has been protected yet.", what_to_do: "Protect a file with pylocket_protect." };
}

async function look(client: PyLocketClient): Promise<Check[]> {
  const agent = currentCall.getStore()?.signal;
  return within(TIME_LIMIT, async () => {
    // A call the agent gave up on is not a finding.
    const unless = <T>(err: unknown, finding: T): T => {
      if (agent?.aborted) throw err;
      return finding;
    };
    let profile: Record<string, unknown>;
    try {
      profile = await client.getProfile();
    } catch (err) {
      return unless(err, [noConnection(err)]);
    }
    const unread = (check: Check["check"]) => (err: unknown) =>
      unless<Check>(err, {
        check,
        status: "unknown",
        detail: err instanceof PyLocketApiError ? `PyLocket answered this question with an error, HTTP ${err.statusCode}.` : `PyLocket did not answer: ${reason(err)}.`,
      });
    const [fees, kyc, list] = await Promise.all([
      client.getMeteredStatus().then(licenseFees).catch(unread("license_fees")),
      client.getKycStatus().then(identity).catch(unread("identity_check")),
      client
        .listApps(1, APPS)
        .then(({ data, meta }) => {
          if (!Array.isArray(data)) throw new Error("the answer holds no list");
          const rows: App[] = data;
          return apps(rows, (meta as { total?: number } | undefined)?.total ?? rows.length);
        })
        .catch((err) => [unread("apps")(err)]),
    ]);
    return [
      { check: "connection", status: "ok", detail: "PyLocket answers and accepts the API key." },
      plan(profile.subscription_status),
      fees,
      kyc,
      payments(profile.stripe_account_id),
      ...list,
    ];
  });
}

/** `ok` means that nothing needs attention and everything could be read. */
export async function diagnose(client: PyLocketClient) {
  const checks = await look(client);
  return { ok: checks.every(({ status }) => status === "ok" || status === "info"), checks };
}
