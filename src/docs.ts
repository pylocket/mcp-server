/**
 * The guides on docs.pylocket.com, as text for an agent. They come from the
 * site's own search index: one public file with every section of every page.
 * It is asked for without the API key, once, and kept for an hour.
 */
import { debug, reason, tracedFetch } from "./debug.js";
import { VERSION } from "./version.js";

export const DOCS_SITE = "https://docs.pylocket.com/";
const INDEX = `${DOCS_SITE}search/search_index.json`;
const KEEP = 60 * 60_000; // ms
const TIME_LIMIT = 20_000; // ms

/** One section, as the index has it: "faq/" is a page, "faq/#general" a section of it. */
interface Section {
  location: string;
  title: string;
  text: string;
}

export interface Page {
  title: string;
  url: string;
  /** The page as Markdown. The index holds a table as plain words. */
  text: string;
}

const ENTITIES: Record<string, string> = { "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&amp;": "&" };

/** The index's few tags as Markdown, and its entities as the characters they stand for. */
const markdown = (html: string) =>
  html
    .replace(/<pre>(?:<code>)?/g, "\n\n```\n")
    .replace(/\n?(?:<\/code>)?<\/pre>/g, "\n```\n\n")
    .replace(/<\/?code>/g, "`")
    .replace(/\s*<li>(?:\s*<p>)?/g, "\n- ")
    .replace(/<\/?(?:p|ul|ol)>/g, "\n\n")
    .replace(/<\/?[a-z][^>]*>/g, "")
    .replace(/&(?:lt|gt|quot|amp|#39);/g, (entity) => ENTITIES[entity])
    .replace(/\n\s*\n/g, "\n\n")
    .trim();

/** A heading and what stands under it, which can be nothing. */
const part = (mark: string, { title, text }: Section) => [`${mark} ${markdown(title)}`, markdown(text)].filter(Boolean).join("\n\n");

async function load(): Promise<Map<string, Page>> {
  let sections: Section[];
  try {
    const resp = await tracedFetch("GET the guides", INDEX, {
      headers: { "User-Agent": `pylocket-mcp/${VERSION}` },
      signal: AbortSignal.timeout(TIME_LIMIT),
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    sections = ((await resp.json()) as { docs: Section[] }).docs;
    if (!Array.isArray(sections) || sections.length === 0) throw new Error("the index is empty");
  } catch (err) {
    debug("the guides were not read: %j", reason(err));
    throw new Error(`The guides could not be read (${reason(err)}). They are at ${DOCS_SITE}. Try again in a minute.`);
  }
  const pages = new Map<string, Page>();
  for (const section of sections) {
    const [path] = section.location.split("#");
    const name = path.replace(/\/$/, "") || "index";
    const page = pages.get(name);
    // A page comes before its sections. The index does not say how deep a section is.
    if (page) page.text += `\n\n${part("##", section)}`;
    else pages.set(name, { title: markdown(section.title), url: DOCS_SITE + path, text: part("#", section) });
  }
  return pages;
}

/** Reads the guides, and keeps them for the next reader. What failed is not kept. */
export function guides(): () => Promise<Map<string, Page>> {
  let kept: { pages: Promise<Map<string, Page>>; until: number } | undefined;
  return () => {
    if (!kept || Date.now() >= kept.until) {
      const mine = { pages: load(), until: Date.now() + KEEP };
      mine.pages.catch(() => {
        if (kept === mine) kept = undefined;
      });
      kept = mine;
    }
    return kept.pages;
  };
}
