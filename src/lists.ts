/**
 * A project's pylocket.toml can list what to protect and what to leave out.
 * This server sends none of these lists, and PyLocket would protect the app as
 * if they were not there, so pylocket_protect stops at one. No TOML parser is
 * at hand: this reads only as much as shows which lists there are, and takes a
 * doubtful one for a list.
 */
import { readFile, realpath, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

/** The PyLocket command line sends these. An empty one says nothing. */
const NAMES = ["functions", "modules", "exclude"];
/** An empty one of these says "none", whatever the app's own setting is. */
const ANSWERS = ["files", "paid_only"];

/** A string in one of the four ways that TOML writes it, or a comment. */
const STRING_OR_COMMENT =
  /'{3}[\s\S]*?'{3,5}|"{3}[^\\]*?(?:\\[\s\S][^\\]*?)*?"{3,5}|"[^"\\\n]*(?:\\[^\n][^"\\\n]*)*"|'[^'\n]*'|#[^\n]*/g;
/** The same, or a quote that opens a string without an end. */
const PART = new RegExp(`${STRING_OR_COMMENT.source}|["']`, "g");
const NO_WORD = /[^\w-]/g;
const HEADER = /^\[\[?([\w. \t-]+)\]\]?$/;
const ENTRY = /^([\w. \t-]+)=\s*(\S[\s\S]*)$/;
const EMPTY = /^\[[\s,]*\]$/;

/** The parts of a text, split where no bracket is open. */
function split(text: string, separator: string): string[] {
  const parts = [""];
  let open = 0;
  for (const c of text) {
    if (c === "[" || c === "{") open++;
    if (c === "]" || c === "}") open--;
    if (open < 0) break;
    if (c === separator && open === 0) parts.push("");
    else parts[parts.length - 1] += c;
  }
  if (open !== 0) throw new Error("a bracket too many or too few");
  return parts.map((part) => part.trim()).filter((part) => part !== "");
}

/** The lists in [protect] that say something. Throws for a text that is not TOML. */
export function listsIn(toml: string): string[] {
  // Without comments, and with a plain word for each string, only TOML's own signs are left.
  const text = toml
    .replace(/^\uFEFF/, "")
    .replace(PART, (part) => {
      // Said at the first one: looking on would take a time that grows with the square of the text.
      if (part.length === 1 && part !== "#") throw new Error("a string without an end");
      return part[0] === "#" ? "" : part.slice(1, -1).replace(NO_WORD, "_") || "_";
    });

  const found = new Set<string>();
  const read = (line: string, table: string) => {
    const entry = ENTRY.exec(line);
    if (!entry) throw new Error("neither a table nor a value");
    const keys = (table + entry[1]).replace(/[ \t]/g, "").split(".");
    const value = entry[2];
    if (keys[0] !== "protect") return;
    const list = keys[1] ?? "protect";
    if (keys.length === 1 && value[0] === "{") {
      for (const part of split(value.slice(1, -1), ",")) read(part, "protect.");
    } else if (NAMES.includes(list) ? !EMPTY.test(value) : ANSWERS.includes(list) || value.includes("[")) {
      found.add(list);
    }
  };
  let table = "";
  for (const line of split(text, "\n")) {
    const header = HEADER.exec(line);
    if (header) table = `${header[1]}.`;
    else read(line, table);
  }
  return [...found];
}

/** The message that stops the upload. */
export function cannotUse(path: string, lists: string[]): string {
  const quoted = lists.map((list) => `"${list}"`);
  const last = quoted.pop();
  const named = quoted.length ? `lists ${quoted.join(", ")} and ${last}` : `list ${last}`;
  const it = quoted.length ? "them" : "it";
  const instead = lists.every((list) => NAMES.includes(list)) ? ` To upload with ${it}, use the PyLocket command line instead.` : "";
  return `PyLocket cannot use the ${named} in ${path} for this upload, so nothing was uploaded.${instead} To upload without ${it}, remove ${it} from that file.`;
}

/** A Windows path that names another computer. WSL's folders and \\?\C:\ are on this one. */
const NETWORK_PATH = /^[\\/](?:[\\/](?![?.][\\/][a-z]:|wsl(?:\$|\.localhost)[\\/])|\?\?[\\/](?![a-z]:))/i;

/**
 * Throws for a network path on Windows. Only looking at one signs the developer
 * in at the computer it names, and the path may come from what an agent has read.
 */
export function stopAtNetworkPath(file: string, system: string = process.platform): void {
  if (system !== "win32" || !NETWORK_PATH.test(file)) return;
  throw new Error("This is a file on another computer (a network path). Copy it to this computer first, then give its new path. Nothing was uploaded.");
}

const MAX_TOML = 1024 * 1024;

/**
 * Throws if the nearest pylocket.toml at or above the file holds a list. As in
 * the PyLocket command line, that is where the file really is: a link is followed.
 */
export async function stopAtLists(file: string): Promise<void> {
  const real = await realpath(file).catch(() => resolve(file));
  for (let here = dirname(real); ; here = dirname(here)) {
    const path = join(here, "pylocket.toml");
    const info = await stat(path).catch(() => undefined);
    if (info?.isFile()) {
      if (info.size > MAX_TOML) throw new Error(`${path} is over 1 MB, which is too large for a settings file. Nothing was uploaded.`);
      const toml = await readFile(path, "utf8");
      let lists: string[];
      try {
        lists = listsIn(toml);
      } catch {
        throw new Error(`${path} is not valid TOML. Correct it and try again.`);
      }
      // The reader is an assistant, which could take the list out by itself.
      if (lists.length) throw new Error(`${cannotUse(path, lists)} Ask the developer before you change that file.`);
      return;
    }
    if (dirname(here) === here) return;
  }
}
