/**
 * The API's errors, and what the agent reads of them.
 */

export interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
    field?: string;
    // The machine-readable reason of a refusal.
    reason?: string;
  };
  request_id?: string;
}

// PATCH /v1/licenses/{id} refuses, with this reason, a new end
// that would make a free trial a paid license, until the call carries the
// developer's consent (pylocket_extend_license's convert_trial_to_paid).
export const TRIAL_CONVERSION_CONSENT_REASON = "trial_conversion_needs_consent";
// This server's own text for that refusal. The
// server's text is written for a developer at a terminal or in the portal
// (it sends them to the portal's Licenses page); the agent needs what to do.
export const TRIAL_CONVERSION_NEEDS_CONSENT =
  "This license is a free trial. A later end date makes it a paid license and adds its $4 license fee to the developer's bill. Nothing was changed. Ask the developer whether to go ahead. If they agree, call pylocket_extend_license again with convert_trial_to_paid set to true.";

// Handing out or selling an app before the account's one-time identity check:
// every such route refuses with a 403 and this reason.
export const KYC_REASON = "kyc_required";
export const KYC_PAGE = "https://portal.pylocket.com/settings#kyc";
export const KYC_NEEDED =
  `Error: This developer has not completed identity verification. Visit ${KYC_PAGE} to complete verification, then retry.`;
/** On stderr when the server starts, before a finished build is refused. */
export const KYC_WARNING = `Warning: Identity verification required to download protected builds. Complete at ${KYC_PAGE}.`;

// POST /v1/marketplace/licenses refuses a key that has already created a
// license when the request differs. The server's text is for the author of an
// integration ("use a new key"); an agent that did would buy a second license.
export const IDEMPOTENCY_KEY_REUSED_REASON = "idempotency_key_reused";
export const IDEMPOTENCY_KEY_REUSED =
  "This idempotency_key has already created a license, with other arguments. Nothing was created now. Find that license with pylocket_list_licenses. expires_at is sent as a number of days from today, so the same date on another day counts as other arguments. Leave idempotency_key out only to create one more license.";

// Shown with the license when the call repeated an earlier one by itself.
export const LICENSE_REPEATED =
  "An earlier call with the same arguments ended without an answer, so this call repeated it. This is the one license for both calls. To create one more, call again.";

/** Every attempt to create a license ended without an answer that settles it. */
export class LicenseOutcomeUnknownError extends Error {
  constructor(
    public readonly idempotencyKey: string,
    cause: unknown
  ) {
    super(
      `The license may have been created, and its fee recorded: no attempt got a clear answer (${
        cause instanceof Error ? cause.message : String(cause)
      }). To find out, call pylocket_create_license again with the same arguments and ` +
        `idempotency_key set to "${idempotencyKey}". That returns the license if it exists and creates it if it ` +
        "does not. Without that idempotency_key the call can create and bill a second license.",
      { cause }
    );
    this.name = "LicenseOutcomeUnknownError";
  }
}

export class PyLocketApiError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly reason?: string;
  public readonly requestId?: string;

  constructor(
    statusCode: number,
    body: ApiErrorResponse,
    /** The request may have been carried out although this is an error. */
    public readonly outcomeUnknown = false,
    /** What a 429 asked for, in ms. */
    public readonly retryAfter?: number
  ) {
    const msg = body.error?.message || `HTTP ${statusCode}`;
    super(msg);
    this.name = "PyLocketApiError";
    this.statusCode = statusCode;
    this.code = body.error?.code || "unknown";
    this.reason = body.error?.reason;
    this.requestId = body.request_id;
  }

  /** Format for MCP tool error response */
  toMcpError(): string {
    const message = this.message.replace(/\.$/, "");
    if (this.statusCode === 401) {
      return `Authentication failed: ${message}. Check your PYLOCKET_API_KEY.`;
    }
    if (this.reason === KYC_REASON) {
      return KYC_NEEDED;
    }
    if (this.statusCode === 429 && this.retryAfter !== undefined) {
      return `Rate limited: ${message}. Try again in ${Math.max(1, Math.ceil(this.retryAfter / 1000))} seconds, not sooner.`;
    }
    if (this.statusCode === 429) {
      return `Limit reached: ${message}.`;
    }
    if (this.reason === TRIAL_CONVERSION_CONSENT_REASON) {
      return TRIAL_CONVERSION_NEEDS_CONSENT;
    }
    if (this.reason === IDEMPOTENCY_KEY_REUSED_REASON) {
      return IDEMPOTENCY_KEY_REUSED;
    }
    const parts = [`Error: ${this.message}`];
    if (this.requestId) parts.push(`(request_id: ${this.requestId})`);
    return parts.join(" ");
  }
}

/** What the agent reads when a tool failed. */
export const errorText = (err: unknown): string =>
  err instanceof PyLocketApiError ? err.toMcpError() : err instanceof Error ? err.message : String(err);
