import type { PyLocketClient } from "../client.js";
import { appsTools } from "./apps.js";
import { buildsTools } from "./builds.js";
import { distributionTools } from "./distribution.js";
import { helpTools } from "./help.js";
import { licensesTools } from "./licenses.js";
import { paymentLinkTools } from "./payment_links.js";
import { pushUpdateTools } from "./push_updates.js";
import { webhookTools } from "./webhooks.js";

/** Every tool of the server, by name. */
export const allTools = (client: PyLocketClient) => ({
  ...appsTools(client),
  ...buildsTools(client),
  ...licensesTools(client),
  ...distributionTools(client),
  ...paymentLinkTools(client),
  ...pushUpdateTools(client),
  ...webhookTools(client),
  ...helpTools(client),
});
