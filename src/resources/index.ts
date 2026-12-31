import {
  ResourceTemplate,
  type McpServer,
} from "@modelcontextprotocol/sdk/server/mcp.js";
import type { PyLocketClient } from "../client.js";
import { DOCS_SITE, guides } from "../docs.js";
import { appView, pageOf } from "../views.js";

const json = (uri: URL, value: unknown) => ({
  contents: [
    {
      uri: uri.href,
      mimeType: "application/json",
      text: JSON.stringify(value, null, 2),
    },
  ],
});

// One for the process: over HTTP every session reads the same guides.
const readGuides = guides();

export const registerResources = (
  server: McpServer,
  client: PyLocketClient
) => {
  // pylocket://apps — list all apps
  server.resource("apps", "pylocket://apps", async (uri) =>
    json(uri, pageOf(appView, await client.listApps(1, 50)))
  );

  // The two below take an id, so each is a ResourceTemplate: a plain string
  // registers one fixed address, braces included, that no id can match.
  // `list: undefined`: the ids come from pylocket://apps and the list tools.

  // pylocket://apps/{app_id} — single app details
  server.resource(
    "app-detail",
    new ResourceTemplate("pylocket://apps/{app_id}", { list: undefined }),
    async (uri, variables) => {
      const appId = String(variables.app_id);
      const app = appView(await client.getApp(appId));
      const recentBuilds = await client.listBuilds(appId, 1, 5);
      return json(uri, { app, recent_builds: recentBuilds });
    }
  );

  // pylocket://builds/{build_id} — build status
  server.resource(
    "build-detail",
    new ResourceTemplate("pylocket://builds/{build_id}", { list: undefined }),
    async (uri, variables) =>
      json(uri, await client.getBuild(String(variables.build_id)))
  );

  // pylocket://docs — the guides on docs.pylocket.com, page by page
  server.resource("docs", "pylocket://docs", async (uri) => {
    const pages = [...(await readGuides())].map(([name, { title, url }]) => ({ title, uri: `${uri.href}/${name}`, url }));
    return json(uri, { site: DOCS_SITE, pages });
  });

  // pylocket://docs/{page} — one of them as text. {+page}: the name has slashes.
  server.resource(
    "docs-page",
    new ResourceTemplate("pylocket://docs/{+page}", { list: undefined }),
    async (uri) => {
      // Looked up in the list, never put into an address.
      const name = uri.pathname.replace(/^\/+|\/+$/g, "");
      const page = (await readGuides()).get(name);
      if (!page) throw new Error(`There is no guide ${JSON.stringify(name.slice(0, 100))}. pylocket://docs lists them.`);
      return { contents: [{ uri: uri.href, mimeType: "text/markdown", text: `${page.text}\n\n${page.url}\n` }] };
    }
  );
};
