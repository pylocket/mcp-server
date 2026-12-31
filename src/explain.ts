/**
 * pylocket_explain_error: what a message of PyLocket means, and what to do.
 * A plain list, looked up here: the message is sent nowhere.
 */
import { PYTHON_VERSIONS } from "./enums.js";
import { KYC_PAGE } from "./errors.js";

const DOCS = "https://docs.pylocket.com/";
const BILLING = "https://portal.pylocket.com/billing";
const SETTINGS = "https://portal.pylocket.com/settings";
const SUPPORT = "part-5-license/terms/#support-channels";
const ERRORS = "part-3-reference/error-messages/";

interface Meaning {
  cause: string;
  steps: string[];
  /** A page of docs.pylocket.com, and a heading on it. */
  docs?: string;
}

interface Known extends Meaning {
  /** Parts of the message, in small letters. One of them is enough. */
  says: string[];
}

const AGAIN = "Then make the same call again.";
/** Stands for the Python versions that can be protected: explain() fills them in. */
const PYTHONS = "{pythons}";

/**
 * Those versions. PyLocket's own refusal names what the engine that is live
 * takes, which can be more or less than the list this server was made with.
 * That list is for a message that names none, or is cut short.
 */
function pythonsIn(text: string): string {
  const named = text.match(/(?:built with python|supported versions:) ((?:3\.\d+, (?:or )?)+3\.\d+)\.(?!\d)/)?.[1];
  return named?.replace("or ", "") ?? PYTHON_VERSIONS.join(", ");
}

/** The first that fits is the answer, so what is more exact stands higher. */
const KNOWN: Known[] = [
  // ── This server's own messages ──
  {
    says: ["nothing was done."],
    cause: "The tool wants the developer's yes first, because the call costs money, reaches the developer's customers or cannot be undone.",
    steps: ["Tell the developer what the message says would happen, and ask.", "If they agree, make the same call with confirm set to true."],
  },
  {
    says: ["the license may have been created"],
    cause: "The connection broke before PyLocket's answer arrived, so it is not known whether the license exists.",
    steps: ["Call pylocket_create_license again with the same arguments and the idempotency_key from the message. That finds the license, or creates it once.", "Do not leave the idempotency_key out: that can create and bill a second license."],
  },
  {
    says: ["already created a license, with other arguments", "idempotency_key_reused"],
    cause: "This idempotency_key belongs to an earlier call with other arguments. No new license was created.",
    steps: ["Find the first license with pylocket_list_licenses.", "To create one more license, which can add another fee, leave idempotency_key out."],
    docs: "part-3-reference/api/#marketplace-endpoints",
  },
  {
    says: ["later end date makes it a paid license", "trial_conversion_needs_consent"],
    cause: "The license is a free trial. A later end date makes it a paid license, which adds the license fee to the developer's bill.",
    steps: ["Ask the developer whether to go ahead. Nothing was changed yet.", "If they agree, call pylocket_extend_license again with convert_trial_to_paid set to true."],
    docs: "part-4-topics/billing/#license-fee",
  },
  {
    says: ["please specify"],
    cause: "The file does not say for which system or Python version it was built, and PyLocket does not guess.",
    steps: ["Ask the developer for what the message names.", "Call pylocket_protect again with it. Nothing was uploaded."],
    docs: "part-3-reference/supported-platforms/",
  },
  // The command line's two messages about a list stand above this server's own.
  {
    says: ["check the spelling, or update the pylocket command line"],
    cause: "The project's pylocket.toml has a list that this PyLocket command line does not know. Its name is misspelt, or the command line is older than the list.",
    steps: [
      "Compare the name in the message with the names in the guide, and correct it in pylocket.toml. Take the list out only if the developer does not want it: the app is then protected without it.",
      "If the name is right, update the command line: pip install --upgrade pylocket",
      "Run the same command again. Nothing was uploaded.",
    ],
    docs: "part-2-how-to/module-selection/",
  },
  {
    says: ["a server build reads only"],
    cause: "The [protect] part of the project's pylocket.toml has a list, and a server build cannot use it.",
    steps: [
      "Ask the developer whether another build of the project uses that file.",
      "If one does, leave the file as it is. Put the wheel in a folder of its own, with a pylocket.toml that holds only [server].",
      "If none does, take the lists that the message names out of the file.",
      "Run the same command again. Nothing was uploaded.",
    ],
    docs: "part-2-how-to/module-selection/",
  },
  {
    says: ["for this upload, so nothing was uploaded."],
    cause: "The project's pylocket.toml says what to protect or what to leave out, and pylocket_protect cannot send that. Without it the app would not be protected as the file says.",
    steps: [
      "Tell the developer which lists the message names, and ask what to do.",
      "To protect the app with them, the developer uses the PyLocket command line, if the message names it.",
      "To protect it without them, take them out of pylocket.toml if the developer agrees, and call pylocket_protect again.",
    ],
    docs: "part-2-how-to/module-selection/",
  },
  {
    says: ["is not valid toml"],
    cause: "The project's pylocket.toml has a mistake in it, so PyLocket cannot tell what it asks for.",
    steps: ["Correct the file the message names.", AGAIN],
    docs: "part-2-how-to/module-selection/",
  },
  {
    says: ["nothing was uploaded."],
    cause: "This file cannot be protected as it is.",
    steps: ["Make from it what the message asks for: a program made with PyInstaller, a zip of the app's folder, a wheel, or a .py, .pyw or .pyz file.", "Call pylocket_protect with the new file."],
    docs: "part-3-reference/supported-platforms/#packaging-formats",
  },
  {
    says: ["did not complete within 5 minutes"],
    cause: "The build takes longer than the tool waits. It goes on without the tool.",
    steps: ["Look at it later with pylocket_get_build.", "If it does not move for 15 minutes, write to PyLocket's support with the build_id."],
    docs: `${ERRORS}#build-is-stuck-in-pending-or-processing`,
  },
  {
    says: ["s3 upload failed", "the upload stopped", "the upload did not finish", "the file storage did not answer"],
    cause: "The file did not reach PyLocket's storage. The connection broke, or the address for the upload had run out.",
    steps: ["Call pylocket_protect again. Nothing was protected.", "If it fails again, check whether a firewall or a proxy stops large uploads."],
    docs: `${ERRORS}#artifact-errors`,
  },
  {
    says: ["not a valid id:"],
    cause: "The id is not one of PyLocket's. It was shortened, or made up.",
    steps: ["Find the right one with pylocket_list_apps, pylocket_list_builds or pylocket_list_licenses.", AGAIN],
  },

  // ── The account ──
  {
    says: ["pylocket_api_key", "missing authentication credentials", "developer account not found", "does not accept this api key", "does not accept the api key"],
    cause: "The API key is missing or wrong, or a newer key has replaced it.",
    steps: [
      `If the key is lost, make a new one at ${SETTINGS}#api-keys. The old one then stops working everywhere.`,
      "Put the key in the AI tool's settings, as PYLOCKET_API_KEY in the env block, and restart the tool.",
      "Run pylocket_diagnose to see that it works.",
    ],
    docs: "part-3-reference/api/#authentication",
  },
  {
    says: ["account is suspended", "account is banned"],
    cause: "PyLocket has suspended the account.",
    steps: ["The developer writes to PyLocket's support from the account's e-mail address."],
    docs: SUPPORT,
  },
  {
    says: ["publisher_verification_pending"],
    cause: "A customer opened a link before the developer's identity check was finished. The link stays good.",
    steps: [`The developer completes the check at ${KYC_PAGE}.`, "The customer then opens the same link again."],
    docs: "part-3-reference/api/#identity-verification-refusals",
  },
  {
    says: ["identity verification", "kyc"],
    cause: "The account's one-time identity check is not finished. Until it is, no protected build can be downloaded, shared or sold.",
    steps: [`The developer completes it at ${KYC_PAGE}.`, `${AGAIN} Nothing was used up.`],
    docs: "part-3-reference/api/#identity-verification-refusals",
  },
  {
    says: ["free tier exhausted", "free_tier_exhausted"],
    cause: "The app's free downloads are used up. The build itself is finished and stays.",
    steps: [`To go on downloading, the developer subscribes to the Pro plan at ${BILLING}.`, AGAIN],
    docs: "part-4-topics/billing/#what-happens-after-10-downloads",
  },
  {
    says: ["free tier license limit reached"],
    cause: "The Free plan's licenses are used up. Licenses that were revoked count too. An account whose Pro plan was never paid, is paused, or was stopped because a payment did not arrive has the same limit, and so have new free trials while the yearly Pro payment is late.",
    steps: [`To create more, the developer subscribes to the Pro plan, or pays or renews it, at ${BILLING}.`, AGAIN],
    docs: "part-4-topics/billing/#free-tier",
  },
  {
    says: ["your last pylocket payment failed", "your yearly pro payment has not arrived yet", "past_due"],
    cause: "A payment to PyLocket did not go through. Until it is paid, new paid licenses are refused. If it was the payment for the Pro plan, the developer can't download protected builds either, new free trials have the Free plan's limit, and new prices, purchase options and payment links wait too. Updates stay open, and what is already on sale stays on sale.",
    steps: [`The developer pays the open invoice or changes the payment method at ${BILLING}.`, AGAIN],
    docs: "part-4-topics/billing/#managing-billing",
  },
  {
    says: ["no billing method for the", "needs a billing account for its"],
    cause: "The account has no payment method that the license fee could go on.",
    steps: [`The developer adds one at ${BILLING}. No license was created or changed.`, AGAIN],
    docs: "part-4-topics/billing/#adding-a-payment-method",
  },
  {
    says: ["pro subscription has been canceled", "pylocket subscription has ended or is not active"],
    cause: "The Pro plan has ended. Until it is renewed, the buy pages and the payment links that PyLocket made take no payment. Installed apps go on working.",
    steps: [`The developer renews it at ${BILLING}.`, AGAIN],
    docs: "part-4-topics/billing/#managing-billing",
  },
  {
    says: ["active pro subscription required", "is a pro feature", "are a pro feature", "requires a pro subscription"],
    cause: "This needs the Pro plan, which is not active on this account.",
    steps: [`The developer decides about it at ${BILLING}. pylocket_get_pricing shows what it costs.`, AGAIN],
    docs: "part-4-topics/billing/#pricing",
  },

  // ── Selling ──
  {
    says: ["stripe connect not configured", "not connected a stripe account"],
    cause: "No Stripe account is connected, so there is nowhere for a customer's payment to go.",
    steps: [`The developer connects Stripe at ${SETTINGS}, under Sales & Payments.`, AGAIN],
    docs: "part-2-how-to/stripe-connect-setup/#step-1-connect-your-stripe-account-to-pylocket",
  },
  {
    says: ["save a stripe price id", "no stripe price"],
    cause: "The app has no price to sell at.",
    steps: ["The developer makes a product and a price in Stripe and gives you the price's id, which starts with price_.", "Save it with pylocket_update_app as stripe_price_id.", AGAIN],
    docs: "part-2-how-to/stripe-connect-setup/#step-3-save-the-price-id-in-pylocket",
  },
  {
    says: ["price id is already in use"],
    cause: "Another app of this account sells with the same Stripe price, and a sale could not be told apart.",
    steps: ["The developer makes a second price in Stripe for this app.", "Save its id with pylocket_update_app as stripe_price_id."],
    docs: "part-2-how-to/stripe-connect-setup/#step-2-create-a-product-and-price-in-stripe",
  },

  // ── A build that failed ──
  {
    says: ["av engines"],
    cause: "Antivirus programs flagged the uploaded file, so PyLocket refused the build. With packed Python apps this is often a mistake of theirs.",
    steps: ["If the file could really be infected, scan the computer it was built on first.", "Otherwise follow the guide: it says how to have the file cleared, and how to build it so that it is flagged less.", "Then protect the new file with pylocket_protect."],
    docs: "part-2-how-to/av-false-positive/",
  },
  {
    says: ["specify a python version"],
    cause: "The file does not say with which Python version it was built.",
    steps: [`Ask the developer for the version: ${PYTHONS} can be protected.`, "Call pylocket_protect again with python_version."],
    docs: "part-3-reference/supported-platforms/#python-versions",
  },
  {
    says: ["is not supported. pylocket protects apps built with"],
    cause: `The app was built with a Python version that PyLocket does not support. It supports ${PYTHONS}.`,
    steps: ["The developer builds the app again with one of these versions.", "Protect the new file with pylocket_protect."],
    docs: "part-3-reference/supported-platforms/#python-versions",
  },
  {
    says: ["must be built with --onedir"],
    cause: "The Mac app was built with PyInstaller's --onefile option.",
    steps: ["The developer builds it again with --onedir instead.", "Zip the new .app and protect it with pylocket_protect."],
    docs: "part-2-how-to/protect-pyinstaller/#recommended-build-mode",
  },
  {
    says: ["unrecognised artifact format", "installer files are not supported", "unsupported artifact type"],
    cause: "The file is not a build that PyLocket knows. An installer or a tar archive, for example, cannot be protected.",
    steps: ["Take the program itself, before it was put into an installer, or zip the app's folder.", "Protect that file with pylocket_protect. Make the installer afterwards, from the protected files."],
    docs: "part-1-tutorials/multi-os-publishing/#what-to-upload",
  },
  {
    says: ["caused by symbolic links"],
    cause: "The zip of the Mac app lost the links inside the app. Finder and the zip command do that.",
    steps: ["Zip the app in Terminal: ditto -c -k --keepParent MyApp.app MyApp.app.zip", "Protect the new zip with pylocket_protect."],
    docs: "part-2-how-to/protect-pyinstaller/",
  },
  {
    says: ["but 0 functions were protected"],
    cause: "PyLocket found nothing of the developer's own code to protect in the file. The Python version may be wrong, or the code is left out by the module selection.",
    steps: ["Check that python_version is the version the app was built with.", "If modules were chosen for this app, check that they name the app's own code.", "Protect the file again with pylocket_protect."],
    docs: "part-2-how-to/module-selection/",
  },
  {
    says: ["exceeds the maximum upload size"],
    cause: "The file is larger than PyLocket takes.",
    steps: ["Leave data out of the build that the app can load from elsewhere, such as models and videos.", "Protect the smaller file with pylocket_protect."],
    docs: `${ERRORS}#artifact-errors`,
  },
  {
    says: ["pylocket is checking this build"],
    cause: "PyLocket is looking at this build before it can be downloaded. That is not an error.",
    steps: ["Wait. Look at the build later with pylocket_get_build. Earlier builds are not affected.", "If it is urgent, the developer writes to PyLocket's support with the build_id."],
    docs: SUPPORT,
  },
  {
    says: ["did not pass pylocket's review"],
    cause: "PyLocket looked at this build and does not deliver it.",
    steps: ["If this looks like a mistake, the developer writes to PyLocket's support with the build_id."],
    docs: SUPPORT,
  },

  // ── A build that cannot be used yet ──
  {
    says: ["protected artifact not found for this build"],
    cause: "The build is there, but its protected file is not.",
    steps: ["Protect the file again with pylocket_protect.", "If that does not help, the developer writes to PyLocket's support with the build_id."],
    docs: SUPPORT,
  },
  {
    says: ["no released build", "is not released.", "release a build before"],
    cause: "This app hands out only builds that the developer has released, and this one is not released.",
    steps: ["The developer opens the app at https://portal.pylocket.com/apps and releases the build on its Builds page.", AGAIN],
    docs: "part-2-how-to/push-updates/#if-your-app-serves-only-released-builds",
  },
  {
    says: ["build is not ready", ", not ready.", "has no ready builds", "at least one ready build"],
    cause: "There is no finished build yet: it is still being protected, or it failed.",
    steps: ["Look at the app's builds with pylocket_list_builds.", "If the newest one failed, read why with pylocket_get_build and give that text to pylocket_explain_error."],
    docs: ERRORS,
  },
  {
    says: ["is already active as the push target"],
    cause: "The app's users are already offered a newer build than this one.",
    steps: ["Leave it as it is, or push the newest build.", "To go back to an older build on purpose, stop the offer first with pylocket_clear_app_push."],
    docs: "part-2-how-to/push-updates/#clearing-an-active-push",
  },
  {
    says: ["no webhook configured"],
    cause: "The app has no webhook, so there is nothing to test.",
    steps: ["Set one with pylocket_set_webhook."],
  },

  // ── Licenses ──
  {
    says: ["allow free trials"],
    cause: "This app does not give free trials.",
    steps: ["The developer turns on \"Allow free trials\" on the app's page at https://portal.pylocket.com/apps, or asks for a paid license instead.", AGAIN],
    docs: "part-2-how-to/free-trial-links/",
  },
  {
    says: ["trial licenses are limited to"],
    cause: "A free trial cannot run that long.",
    steps: ["Choose an end date within the days that the message names, or create a paid license."],
    docs: "part-2-how-to/free-trial-links/",
  },
  {
    says: ["this license has been reset"],
    cause: "A license's devices can be freed only a few times in its life, and this license has used them up.",
    steps: ["If the customer has a good reason, the developer writes to PyLocket's support with the license_id.", "A license's device limit is set when it is created. For more devices at once, create another license with a higher device_limit. That can add a fee."],
    docs: "part-2-how-to/configure-licensing/#resetting-device-activations",
  },
  {
    says: ["expiry date must be in the future", "would have ended already"],
    cause: "The end date has passed.",
    steps: ["Ask the developer for a later date.", AGAIN],
    docs: "part-2-how-to/configure-licensing/#license-expiration",
  },

  // ── The app ──
  {
    says: ["pylocket has disabled this app", "disabled by the platform administrator", "app_disabled"],
    cause: "PyLocket has disabled this app. Until it is restored it cannot be changed, downloaded, sold or activated.",
    steps: ["The developer writes to PyLocket's support with the app_id."],
    docs: "part-3-reference/api/#disabled-apps",
  },
  {
    says: ["this app has been deleted", "app_archived"],
    cause: "The developer has deleted this app, so nothing of it can be sold.",
    steps: ["Find the right app with pylocket_list_apps, or create a new one with pylocket_create_app."],
  },
  {
    says: ["deleting the app does not revoke them"],
    cause: "Customers still have licenses for this app, and deleting it would not take them away.",
    steps: ["Tell the developer how many licenses the message names.", "If the customers should lose access, revoke the licenses first. Otherwise leave the app as it is."],
    docs: "part-2-how-to/configure-licensing/#revoking-licenses",
  },

  // ── What the developer's customer sees ──
  {
    says: ["trial_already_used", "free trial has already been used", "free trial for this application has already been used"],
    cause: "This computer has already used the app's free trial.",
    steps: ["The customer needs a paid license to go on."],
    docs: "part-2-how-to/free-trial-links/#anti-abuse-one-trial-per-person",
  },
  {
    says: ["device limit", "device_limit_exceeded", "maximum number of devices"],
    cause: "The license runs on as many devices as it allows.",
    steps: ["If the customer has a new computer, free the license's devices with pylocket_reset_license_devices. That works only a few times for each license.", "A license's device limit is set when it is created. For more devices at once, create another license with a higher device_limit. That can add a fee."],
    docs: "part-2-how-to/post-sale-support/#i-got-a-new-computer-and-the-app-wont-activate",
  },
  {
    says: ["license is revoked", "your license has been revoked"],
    cause: "This license was revoked: by the developer, by the store that sold it, or because its payment was refunded or disputed.",
    steps: [
      "If a store ended it together with a subscription, the same license works again when the customer subscribes again. Do not create a new one.",
      "If the developer revoked it by mistake, that cannot be undone: create a new license for the customer with pylocket_create_license. It can add a fee.",
    ],
    docs: "part-2-how-to/post-sale-support/#the-app-shows-a-license-error-on-launch",
  },
  {
    says: ["license has expired", "license is expired"],
    cause: "The license's end date has passed.",
    steps: ["If the customer should go on, move the end date with pylocket_extend_license. On a free trial that can add a fee.", "Otherwise the customer buys a new license."],
    docs: "part-2-how-to/configure-licensing/#license-expiration",
  },
  {
    says: ["license key not found", "license not recognized", "your license is no longer valid"],
    cause: "The license key does not belong to this app, or was not typed whole.",
    steps: ["Find the license by the first 8 characters of its key with pylocket_list_licenses.", "Send the customer the whole key again, to copy and paste."],
    docs: "part-2-how-to/post-sale-support/#i-lost-my-license-key",
  },

  // ── The connection ──
  {
    says: ["rate_limit_exceeded", "rate limit"],
    cause: "Too many requests came in a short time.",
    steps: ["Wait as long as the message says, or a minute.", "Then go on with fewer calls."],
    docs: "part-3-reference/api/#rate-limiting",
  },
  {
    says: ["did not answer", "fetch failed", "getaddrinfo", "eai_again", "econnrefused", "econnreset", "etimedout"],
    cause: "This computer could not reach PyLocket.",
    steps: ["Check the internet connection, and whether a firewall or a proxy stops the way to api.pylocket.com.", "Run pylocket_diagnose to see whether it works again."],
    docs: `${ERRORS}#network-errors`,
  },
  {
    says: ["app not found", "build not found", "license not found"],
    cause: "This account has nothing with that id. It was deleted, or it belongs to another account.",
    steps: ["Find the right id with pylocket_list_apps, pylocket_list_builds or pylocket_list_licenses.", "If it should be there, look with pylocket_whoami whether the API key is of the right account."],
  },
];

/** For a message that is not in the list but names its HTTP status. */
const BY_STATUS: Record<string, Meaning> = {
  400: { cause: "PyLocket could not use what the call sent.", steps: ["Read the message: it names what is wrong. Correct it and call again."] },
  401: { cause: "The API key is missing or wrong, or a newer key has replaced it.", steps: ["Run pylocket_diagnose. It says whether the key works, and what to do."] },
  402: { cause: "The account's plan does not cover this, or a payment did not go through.", steps: [`Run pylocket_diagnose to see the plan. The developer puts it right at ${BILLING}.`] },
  403: { cause: "The account may not do this now. The plan or the identity check is the usual reason.", steps: ["Run pylocket_diagnose. It names what is missing."] },
  404: { cause: "This account has nothing with that id. It was deleted, or it belongs to another account.", steps: ["List the apps, builds or licenses to find the right id."] },
  409: { cause: "The app, build or license is in a state that does not allow this.", steps: ["Read the message, look at the app or build with pylocket_get_app or pylocket_get_build, and call again when it fits."] },
  422: { cause: "A field of the call has the wrong form.", steps: ["Read the message: it names the field. Correct it and call again."] },
  429: { cause: "Too many requests came in a short time, or a limit is reached.", steps: ["Wait a minute, then try once more. If the message names a limit, waiting does not help."] },
  500: { cause: "Something went wrong at PyLocket.", steps: ["Try again in a few minutes. Before you repeat a call that creates something, list what is there.", "If it stays, the developer writes to PyLocket's support with the request_id from the message."] },
};

/** "HTTP 402", "status: 402", "error 402", or a message that starts with the number. */
const STATUS = /(?:http|status|code|error)\W{0,3}([45]\d\d)\b|^\W*([45]\d\d)\b/;

function byStatus(text: string): Meaning | undefined {
  const found = text.match(STATUS);
  if (!found) return undefined;
  const status = found[1] ?? found[2];
  return BY_STATUS[status.startsWith("5") ? "500" : status];
}

const UNKNOWN: Meaning = {
  cause: "This message is not in PyLocket's list.",
  steps: [
    "Read the message again: most say what to do.",
    "Run pylocket_diagnose to see whether the account is in order.",
    "If neither helps, the developer writes to PyLocket's support with the whole message, and the request_id if it names one.",
  ],
  docs: ERRORS,
};

export function explain(error: string) {
  const text = error.toLowerCase().replaceAll("\u2019", "'").replace(/\s+/g, " ");
  const known = KNOWN.find(({ says }) => says.some((phrase) => text.includes(phrase)));
  const general = known ? undefined : byStatus(text);
  const { cause, steps, docs = `${ERRORS}#http-status-codes` } = known ?? general ?? UNKNOWN;
  const say = (line: string) => line.replace(PYTHONS, pythonsIn(text));
  return {
    // What told: the message itself, only the number in it, or nothing.
    known_by: known ? "message" : general ? "http_status" : "nothing",
    likely_cause: say(cause),
    remediation_steps: steps.map(say),
    docs: DOCS + docs,
  };
}
