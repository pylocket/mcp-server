/**
 * HTTP client wrapping the PyLocket REST API.
 *
 * Uses the developer's API key (X-API-Key header) for authentication.
 * Implements retry with exponential backoff on transient errors (502/503/504),
 * except for a download link, and waits as long as a 429 asks for (Retry-After).
 * Uses a SEPARATE fetch (no base URL, no auth) for S3 presigned URL operations.
 */

import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { currentCall, onAbort, wait } from "./call.js";
import { debug, reason, tracedFetch } from "./debug.js";
import {
  IDEMPOTENCY_KEY_REUSED_REASON,
  LICENSE_REPEATED,
  LicenseOutcomeUnknownError,
  PyLocketApiError,
  type ApiErrorResponse,
} from "./errors.js";
import { VERSION } from "./version.js";

const DEFAULT_BASE_URL = "https://api.pylocket.com";
/** The API's address without a slash at its end. */
export const baseUrl = (url?: string) => (url || DEFAULT_BASE_URL).replace(/\/$/, "");

const MAX_RETRIES = 3;
const RETRY_DELAYS = [1000, 2000, 4000]; // ms

// A 429 that names its wait is waited out this often, and for no longer than
// this each time.
const MAX_RATE_LIMIT_WAITS = 2;
const MAX_RATE_LIMIT_WAIT = 60_000; // ms

/** Retry-After in ms: a number of seconds, or an HTTP date. */
function retryAfter(header: string | null): number | undefined {
  if (header === null) return undefined;
  if (/^\s*\d+\s*$/.test(header)) return Number(header) * 1000;
  const at = Date.parse(header);
  return Number.isNaN(at) ? undefined : Math.max(0, at - Date.now());
}

// A file goes to storage in pieces of this size. fetch ends a request when
// nothing of it moved for 5 minutes, and it counts a piece as moved once all of
// it is sent: a file sent as one piece had 5 minutes in all.
const UPLOAD_PIECE = 256 * 1024;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** The last second of a YYYY-MM-DD day, UTC. */
const endOfDay = (date: string) => `${date}T23:59:59Z`;

/**
 * Convert a YYYY-MM-DD expiry date to the integer day count the marketplace
 * license endpoint expects (`license_config.expiry_days`, 1..36500). A date that nobody can read, or that has passed,
 * is refused: the license would be billed and of no use, or never end.
 */
function daysUntil(date: string): number {
  const target = DAY.test(date) ? Date.parse(endOfDay(date)) : NaN;
  if (Number.isNaN(target)) {
    throw new Error(`Not a date: ${JSON.stringify(date.slice(0, 60))}. Write it as YYYY-MM-DD. Nothing was created.`);
  }
  if (target <= Date.now()) {
    throw new Error(`The date ${date} has passed, so the license would have ended already. Nothing was created.`);
  }
  return Math.min(36_500, Math.ceil((target - Date.now()) / 86_400_000));
}

// An MCP client gives up on a call after 60 seconds by default. An answer the
// agent must read (the key to repeat with) has to come before that, a last
// retry delay included.
const LICENSE_DEADLINE = 50_000; // ms

// One page of licenses, and how many pages getLicense reads at most.
const LICENSE_PAGE_SIZE = 200;
const MAX_LICENSE_PAGES = 80;

interface LicensePage extends Record<string, unknown> {
  data: Record<string, unknown>[];
  meta?: { total_pages?: number };
}

/** One request to create a license. */
interface LicenseCreation {
  key: string;
  /** The tool's arguments, to know the same call when it comes again. */
  args: string;
  body: Record<string, unknown>;
}

interface LicenseOptions {
  email?: string;
  deviceLimit?: number;
  expiresAt?: string;
  licenseType?: string;
  channel?: string;
  idempotencyKey?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * An id on its way into a URL path. Every PyLocket id is a UUID, and the
 * agent supplies these: fetch resolves "/", "..", "?" and "#" in a path, so
 * any other text could send the developer's key to a different endpoint than
 * the tool's.
 */
function id(value: string): string {
  if (!UUID.test(value)) {
    throw new Error(
      `Not a valid id: ${JSON.stringify(String(value).slice(0, 60))}. Ids are UUIDs. List the apps, builds or licenses to find the right one.`
    );
  }
  return value;
}

export class PyLocketClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  // Creations whose outcome the agent was never told. In memory only: a
  // restart forgets them, so the tool's description says to look first.
  private readonly unsettled: LicenseCreation[] = [];

  constructor(apiKey: string, apiUrl?: string) {
    this.apiKey = apiKey;
    this.baseUrl = baseUrl(apiUrl);
  }

  // ── Core HTTP ────────────────────────────────────────────────────

  private async request<T = unknown>(
    method: string,
    path: string,
    options?: {
      body?: unknown;
      params?: Record<string, string | number | undefined>;
      headers?: Record<string, string>;
      signal?: AbortSignal;
      /** When (Date.now()) an answer has to be there: no wait goes past it. */
      deadline?: number;
      /** false: not sent again after a 5xx, because PyLocket may have carried it out. */
      repeatable?: boolean;
    }
  ): Promise<T> {
    let url = `${this.baseUrl}${path}`;

    // Query params
    if (options?.params) {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(options.params)) {
        if (v !== undefined) qs.set(k, String(v));
      }
      const qsStr = qs.toString();
      if (qsStr) url += `?${qsStr}`;
    }

    const headers: Record<string, string> = {
      "X-API-Key": this.apiKey,
      "Content-Type": "application/json",
      "User-Agent": `pylocket-mcp/${VERSION}`,
      ...options?.headers,
    };

    const signal = options?.signal ?? currentCall.getStore()?.signal;
    // A redirect is an answer, not followed: the key goes to this address only.
    const fetchOpts: RequestInit = { method, headers, signal, redirect: "manual" };
    if (options?.body) fetchOpts.body = JSON.stringify(options.body);

    const what = `${method} ${path}`; // for the trace: without the query
    let retries = 0;
    let rateLimitWaits = 0;
    for (;;) {
      const resp = await tracedFetch(what, url, fetchOpts);

      // Retry on transient errors
      if ([502, 503, 504].includes(resp.status) && options?.repeatable !== false && retries < MAX_RETRIES) {
        const ms = RETRY_DELAYS[retries++];
        debug("%s: retry %d of %d in %d ms", what, retries, MAX_RETRIES, ms);
        await wait(ms, signal);
        continue;
      }

      // A 429 without the header is no matter of waiting (a license that has
      // used up its device resets), so it is the answer.
      const asked = resp.status === 429 ? retryAfter(resp.headers.get("Retry-After")) : undefined;
      if (asked !== undefined && rateLimitWaits < MAX_RATE_LIMIT_WAITS) {
        const ms = Math.min(asked, MAX_RATE_LIMIT_WAIT);
        if (Date.now() + ms < (options?.deadline ?? currentCall.getStore()?.deadline ?? Infinity)) {
          rateLimitWaits++;
          debug("%s: waits %d ms, as PyLocket asked", what, ms);
          currentCall.getStore()?.report?.(`PyLocket asked to wait ${Math.ceil(ms / 1000)} s before the next request`);
          await wait(ms, signal);
          continue;
        }
      }

      if (!resp.ok) {
        let body: ApiErrorResponse;
        try {
          body = (await resp.json()) as ApiErrorResponse;
        } catch {
          body = {
            error: { code: "http_error", message: `HTTP ${resp.status}` },
          };
        }
        // An attempt that ended in a 5xx may still have been carried out,
        // whatever the last one says.
        throw new PyLocketApiError(resp.status, body, retries > 0 || resp.status >= 500, asked);
      }

      // 204 No Content
      if (resp.status === 204) return undefined as T;

      return (await resp.json()) as T;
    }
  }

  // ── Auth ──────────────────────────────────────────────────────────

  async getProfile(): Promise<Record<string, unknown>> {
    return this.request("GET", "/v1/auth/me");
  }

  /** The account's identity check, and whether PyLocket asks for one. */
  async getKycStatus(): Promise<{ kyc_status?: string; platform_kyc_required?: boolean }> {
    return this.request("GET", "/v1/developer/kyc/status");
  }

  /** Whether an unpaid license-fee invoice holds back new paid licenses. */
  async getMeteredStatus(): Promise<{ refuses_paid_licences?: boolean }> {
    return this.request("GET", "/v1/billing/metered-status");
  }

  /** The prices anyone can read on pylocket.com. */
  async getPricing(): Promise<Record<string, unknown>> {
    return this.request("GET", "/v1/public/pricing");
  }

  // ── Apps ──────────────────────────────────────────────────────────

  async listApps(
    page = 1,
    pageSize = 20
  ): Promise<Record<string, unknown>> {
    return this.request("GET", "/v1/apps", {
      params: { page, page_size: pageSize },
    });
  }

  async createApp(
    name: string,
    description?: string
  ): Promise<Record<string, unknown>> {
    return this.request("POST", "/v1/apps", {
      body: { name, description },
    });
  }

  async getApp(appId: string): Promise<Record<string, unknown>> {
    return this.request("GET", `/v1/apps/${id(appId)}`);
  }

  async updateApp(
    appId: string,
    updates: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    return this.request("PATCH", `/v1/apps/${id(appId)}`, { body: updates });
  }

  async deleteApp(appId: string): Promise<void> {
    await this.request("DELETE", `/v1/apps/${id(appId)}`);
  }

  // ── Builds ────────────────────────────────────────────────────────

  async createBuild(
    appId: string,
    body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    return this.request("POST", `/v1/apps/${id(appId)}/builds`, { body });
  }

  async confirmBuild(
    appId: string,
    buildId: string
  ): Promise<Record<string, unknown>> {
    return this.request(
      "POST",
      `/v1/apps/${id(appId)}/builds/${id(buildId)}/confirm`
    );
  }

  async getBuild(
    buildId: string,
    appId?: string
  ): Promise<Record<string, unknown>> {
    const path = appId
      ? `/v1/apps/${id(appId)}/builds/${id(buildId)}`
      : `/v1/builds/${id(buildId)}`;
    return this.request("GET", path);
  }

  async listBuilds(
    appId: string,
    page = 1,
    pageSize = 20
  ): Promise<Record<string, unknown>> {
    return this.request("GET", `/v1/apps/${id(appId)}/builds`, {
      params: { page, page_size: pageSize },
    });
  }

  /** Never repeated on its own: every link counts as a download. */
  async downloadBuild(
    buildId: string,
    appId?: string
  ): Promise<Record<string, unknown>> {
    const path = appId
      ? `/v1/apps/${id(appId)}/builds/${id(buildId)}/download`
      : `/v1/builds/${id(buildId)}/download`;
    return this.request("GET", path, { repeatable: false });
  }

  /**
   * Upload file bytes to S3 via presigned URL.
   * Uses a SEPARATE fetch with no auth headers.
   */
  async uploadToS3(
    presignedUrl: string,
    filePath: string,
    onSent?: (sent: number, total: number) => void
  ): Promise<void> {
    const signal = currentCall.getStore()?.signal;
    const data = await readFile(filePath, { signal }).catch((err: unknown) => {
      // Node reads no file over 2 GB at once, and none that does not fit into the memory.
      if (!(err instanceof RangeError)) throw err;
      throw new Error(
        "This file is too large to be uploaded from here: it is over 2 GB, or this computer has too little free memory for it. Upload it in the PyLocket portal instead."
      );
    });
    async function* pieces() {
      for (let at = 0; at < data.length; at += UPLOAD_PIECE) {
        const piece = data.subarray(at, at + UPLOAD_PIECE);
        yield piece;
        onSent?.(at + piece.length, data.length);
      }
    }
    // Storage refuses an upload that does not say its length first. The types
    // are a browser's: they know neither such a body nor `duplex`.
    const init = {
      method: "PUT",
      body: pieces(),
      duplex: "half",
      headers: { "Content-Type": "application/octet-stream", "Content-Length": String(data.length) },
      signal,
    } as unknown as RequestInit;
    const resp = await tracedFetch(`PUT to storage (${data.length} bytes)`, presignedUrl, init).catch((err: unknown) => {
      if (signal?.aborted) throw err;
      const why = reason(err);
      const what =
        why === "UND_ERR_HEADERS_TIMEOUT"
          ? "The upload stopped: nothing moved for 5 minutes."
          : `The upload did not finish: the connection to the file storage was lost (${why}).`;
      throw new Error(`${what} Check the internet connection, then protect the file again.`);
    });
    if (!resp.ok) {
      throw new Error(`S3 upload failed: HTTP ${resp.status}`);
    }
  }

  /**
   * Full protection flow: create build → S3 upload → confirm → poll until it
   * is finished or `held`. The download is a separate call: it can
   * use up a free one.
   */
  async protect(
    appId: string,
    filePath: string,
    options: {
      version: string;
      artifactType: string;
      platform: string;
      pythonVersion: string;
    },
    onProgress?: (percent: number, message: string) => void
  ): Promise<Record<string, unknown>> {
    const { stat } = await import("node:fs/promises");
    const fileStats = await stat(filePath);
    // The file's own name, never its folder. A name with a quote is left out.
    const name = basename(filePath);

    // Step 1: Create build
    const build = await this.createBuild(appId, {
      version: options.version,
      artifact_type: options.artifactType,
      platform: options.platform,
      python_version: options.pythonVersion,
      file_size_bytes: fileStats.size,
      ...(/['"]/.test(name) ? {} : { original_filename: name }),
    });

    const buildId = build.id as string;
    const uploadUrl = build.upload_url as string;
    onProgress?.(10, "Build created, uploading artifact...");

    // Step 2: Upload to S3 (separate client, no auth). An MCP client that
    // hears nothing for a minute may give up on the call: it is told how far
    // a long upload is.
    let told = Date.now();
    await this.uploadToS3(uploadUrl, filePath, (sent, total) => {
      if (Date.now() - told < 5_000) return;
      told = Date.now();
      onProgress?.(10 + (10 * sent) / total, `Uploading: ${Math.floor((100 * sent) / total)}%`);
    });
    onProgress?.(20, "Upload complete, confirming...");

    // Step 3: Confirm
    await this.confirmBuild(appId, buildId);
    onProgress?.(25, "Confirmed, protection pipeline starting...");

    // Step 4: Poll until ready/failed/rejected (max 5 minutes)
    const maxPollTime = 300_000;
    const pollInterval = 5_000;
    const start = Date.now();

    while (Date.now() - start < maxPollTime) {
      await wait(pollInterval);
      const status = await this.getBuild(buildId, appId);
      debug("build %s is %s", buildId, status.status);
      // For a `held` build, progress_message says what follows.
      const finished = status.held === true || ["ready", "failed", "rejected"].includes(status.status as string);
      const pct = (status.progress_percent as number) || 25;
      const msg = (status.progress_message as string) || "Processing...";
      // Not for the last status: the result says it, and an MCP client that
      // reads progress and result together takes the progress for a stray.
      if (!finished) onProgress?.(pct, msg);
      else return { ...status, id: buildId };
    }

    throw new Error(
      `Build ${buildId} did not complete within 5 minutes. Check status later with pylocket_get_build.`
    );
  }

  // ── Licenses ──────────────────────────────────────────────────────

  /**
   * `licenseKey` is a key or the start of one. Only its first 8 characters
   * are sent; the exact match is made here.
   */
  async listLicenses(
    appId?: string,
    options?: { licenseType?: string; licenseKey?: string; page?: number; pageSize?: number }
  ): Promise<LicensePage> {
    const key = options?.licenseKey;
    const found = await this.request<LicensePage>("GET", "/v1/licenses", {
      params: {
        app_id: appId,
        license_type: options?.licenseType,
        search: key?.slice(0, 8),
        page: options?.page,
        page_size: options?.pageSize,
      },
    });
    if (!key || key.length <= 8) return found;
    return { ...found, data: found.data.filter((row) => String(row.license_key).startsWith(key)) };
  }

  /**
   * One license by its id. The API has no such request, so this reads the
   * list, newest first, as the CLI does. An app id makes the list shorter.
   */
  async getLicense(licenseId: string, appId?: string): Promise<Record<string, unknown>> {
    const wanted = id(licenseId).toLowerCase();
    for (let page = 1; page <= MAX_LICENSE_PAGES; page++) {
      const { data, meta } = await this.listLicenses(appId, { page, pageSize: LICENSE_PAGE_SIZE });
      const license = data.find((row) => row.id === wanted);
      if (license) return license;
      if (data.length === 0 || page >= (meta?.total_pages ?? 1)) {
        throw new Error(`No license ${wanted} ${appId ? "in this app" : "in your apps"}. List the licenses to find the right one.`);
      }
    }
    throw new Error(
      `License ${wanted} is not among the newest ${MAX_LICENSE_PAGES * LICENSE_PAGE_SIZE}. ${
        appId ? "Find it in the portal." : "Call again with its app_id."
      }`
    );
  }

  /**
   * Mint a license.
   *
   * There is NO generic `POST /v1/licenses` — that path returns 405. Licenses
   * are minted through the marketplace provisioning route, which also takes a
   * different body shape: `channel` is REQUIRED, and the per-license settings
   * nest under `license_config` (with an integer `expiry_days`, not a date).
   *
   * ⚠️ This BILLS the per-license fee on the developer's next invoice, so a
   * request whose answer was lost must not create a second license: every
   * request carries an Idempotency-Key, the same one on request()'s retries,
   * and the API answers a repeat with the first license. When no attempt was
   * answered the error names the key, for a call that repeats this one.
   *
   * An agent that gave up on a call (`cancelled`) never reads that error. So a
   * creation without a settled answer is kept, and the next call with the same
   * arguments repeats it, key and body, instead of starting another. One that
   * was answered is not: two such calls are two licenses.
   */
  async createLicense(
    appId: string,
    options?: LicenseOptions,
    cancelled?: AbortSignal
  ): Promise<Record<string, unknown>> {
    const args = JSON.stringify([
      appId,
      options?.email,
      options?.deviceLimit,
      options?.expiresAt,
      options?.licenseType,
      options?.channel,
    ]);
    const given = options?.idempotencyKey;
    const at = this.unsettled.findIndex((c) => (given ? c.key === given : c.args === args));
    // Made first: a date it refuses must not settle an earlier call.
    const creation: LicenseCreation =
      this.unsettled[at]?.args === args
        ? this.unsettled[at]
        : { key: given ?? randomUUID(), args, body: this.licenseBody(appId, options) };
    const earlier = at < 0 ? undefined : this.unsettled.splice(at, 1)[0];

    // Kept the moment the agent gives up, not when the request has ended: the
    // agent's next call can come first.
    const keep = () => {
      if (!this.unsettled.includes(creation)) this.unsettled.push(creation);
    };
    onAbort(cancelled, keep);
    const deadline = Date.now() + LICENSE_DEADLINE;
    const stop = new AbortController();
    onAbort(cancelled, () => stop.abort(new Error("the call was cancelled")));
    onAbort(AbortSignal.timeout(LICENSE_DEADLINE), () =>
      stop.abort(new Error(`no answer within ${LICENSE_DEADLINE / 1000} seconds`))
    );
    try {
      const license = await this.request<Record<string, unknown>>("POST", "/v1/marketplace/licenses", {
        headers: { "Idempotency-Key": creation.key },
        body: creation.body,
        signal: stop.signal,
        deadline,
      });
      return earlier && !given ? { ...license, notice: LICENSE_REPEATED } : license;
    } catch (err) {
      const refusal = err instanceof PyLocketApiError && !err.outcomeUnknown ? err : undefined;
      // A refusal says that this request created nothing. It does not settle
      // an earlier one with the same key.
      const repeat = earlier !== undefined || given !== undefined;
      const open = !refusal || (repeat && refusal.reason !== IDEMPOTENCY_KEY_REUSED_REASON);
      if (open && !cancelled?.aborted) keep();
      if (refusal) throw refusal;
      // Anything else: a dropped connection, an unreadable answer, a 5xx on
      // any attempt, no answer in time.
      throw new LicenseOutcomeUnknownError(creation.key, err);
    }
  }

  private licenseBody(appId: string, options?: LicenseOptions): Record<string, unknown> {
    const licenseConfig: Record<string, unknown> = {};
    if (options?.deviceLimit !== undefined) {
      licenseConfig.device_limit = options.deviceLimit;
    }
    if (options?.expiresAt) {
      licenseConfig.expiry_days = daysUntil(options.expiresAt);
    }
    if (options?.licenseType) {
      // CLI/MCP vocabulary -> API vocabulary. The API rejects anything outside
      // perpetual|subscription|trial.
      licenseConfig.license_type =
        options.licenseType === "demo" ? "trial" : "perpetual";
    }
    return {
      app_id: appId,
      channel: options?.channel ?? "api",
      customer_email: options?.email,
      license_config: licenseConfig,
    };
  }

  async revokeLicense(licenseId: string): Promise<Record<string, unknown>> {
    return this.request("POST", `/v1/licenses/${id(licenseId)}/revoke`);
  }

  /** Free every device of a license. The API allows three in its life. */
  async resetLicenseDevices(licenseId: string): Promise<Record<string, unknown>> {
    return this.request("POST", `/v1/licenses/${id(licenseId)}/reset-activations`);
  }

  // confirm_trial_conversion is the developer's consent when the new end makes
  // a free trial a paid license with its $4 license fee; without it the API
  // refuses the change (409, reason trial_conversion_needs_consent).
  async extendLicense(
    licenseId: string,
    expiryDate: string,
    confirmTrialConversion = false
  ): Promise<Record<string, unknown>> {
    const body: Record<string, unknown> = { expiry_date: DAY.test(expiryDate) ? endOfDay(expiryDate) : expiryDate };
    if (confirmTrialConversion) body.confirm_trial_conversion = true;
    return this.request("PATCH", `/v1/licenses/${id(licenseId)}`, { body });
  }

  // ── Distribution ──────────────────────────────────────────────────

  async createDirectLink(
    appId: string
  ): Promise<Record<string, unknown>> {
    return this.request("POST", `/v1/apps/${id(appId)}/direct-links`);
  }

  // ── Payment links ─────────────────────────────────────────────────

  async createPaymentLink(appId: string, redirectUrl?: string): Promise<Record<string, unknown>> {
    return this.request("POST", `/v1/apps/${id(appId)}/payment-link`, {
      body: { redirect_url: redirectUrl },
    });
  }

  async regeneratePaymentLink(appId: string, redirectUrl?: string): Promise<Record<string, unknown>> {
    return this.request("POST", `/v1/apps/${id(appId)}/payment-link/regenerate`, {
      body: { redirect_url: redirectUrl },
    });
  }

  async removePaymentLink(appId: string): Promise<Record<string, unknown>> {
    return this.request("DELETE", `/v1/apps/${id(appId)}/payment-link`);
  }

  // ── Push updates ──────────────────────────────────────────────────

  /** How many devices a push would reach. Changes nothing. */
  async previewAppPush(appId: string, buildId?: string): Promise<Record<string, unknown>> {
    return this.request("GET", `/v1/apps/${id(appId)}/push-update/preflight`, {
      params: { target_build_id: buildId },
    });
  }

  async pushAppUpdate(
    appId: string,
    buildId?: string,
    releaseNotes?: string
  ): Promise<Record<string, unknown>> {
    return this.request("POST", `/v1/apps/${id(appId)}/push-update`, {
      body: { target_build_id: buildId, release_notes: releaseNotes },
    });
  }

  async clearAppPush(appId: string): Promise<Record<string, unknown>> {
    return this.request("DELETE", `/v1/apps/${id(appId)}/push-update`);
  }

  async previewLicensePush(licenseId: string, buildId?: string): Promise<Record<string, unknown>> {
    return this.request("GET", `/v1/licenses/${id(licenseId)}/push-update/preflight`, {
      params: { target_build_id: buildId },
    });
  }

  async pushLicenseUpdate(licenseId: string, buildId?: string): Promise<Record<string, unknown>> {
    return this.request("POST", `/v1/licenses/${id(licenseId)}/push-update`, {
      body: { target_build_id: buildId },
    });
  }

  async clearLicensePush(licenseId: string): Promise<Record<string, unknown>> {
    return this.request("DELETE", `/v1/licenses/${id(licenseId)}/push-update`);
  }

  // ── Webhooks ──────────────────────────────────────────────────────

  async setWebhook(appId: string, url: string): Promise<Record<string, unknown>> {
    return this.request("PUT", `/v1/apps/${id(appId)}/webhook`, { body: { url } });
  }

  async removeWebhook(appId: string): Promise<Record<string, unknown>> {
    return this.request("DELETE", `/v1/apps/${id(appId)}/webhook`);
  }

  async testWebhook(appId: string): Promise<Record<string, unknown>> {
    return this.request("POST", `/v1/apps/${id(appId)}/webhook/test`);
  }

  async listWebhookDeliveries(appId: string, limit: number): Promise<Record<string, unknown>> {
    return this.request("GET", `/v1/apps/${id(appId)}/webhook/deliveries`, { params: { limit } });
  }
}
