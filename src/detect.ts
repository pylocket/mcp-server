/**
 * What pylocket_protect was not told about a file, read from the file: its
 * artifact type, the platform it runs on and the Python it was built with.
 * Nothing is guessed. What the file does not say, or says twice, stays open,
 * with the reason.
 */
import { createReadStream } from "node:fs";
import { open, stat, type FileHandle } from "node:fs/promises";
import { basename } from "node:path";
import type { Readable } from "node:stream";
import { PYTHON_VERSIONS } from "./enums.js";
import { openEntry, zipEntries, type ZipEntry } from "./zip.js";

type Field = "artifact_type" | "platform" | "python_version";

export interface Detected {
  found: Partial<Record<Field, string>>;
  /** Why a field that is not in `found` is not. */
  open: Partial<Record<Field, string>>;
}

const SOURCE_PLATFORM = "it is plain Python, which runs on any system: say which one your users have";
const SOURCE_PYTHON = "it does not say which Python it is for";

// ── Platforms, from the first bytes of a program or library ────────────

const X64 = 0x01000007;
const ARM64 = 0x0100000c;
const macPlatform = (cpus: number[]): string | undefined => {
  const [x64, arm64] = [cpus.includes(X64), cpus.includes(ARM64)];
  return x64 && arm64 ? "macos-universal" : x64 ? "macos-x64" : arm64 ? "macos-arm64" : undefined;
};

/** What a native file runs on; `other` when it is one that PyLocket has no version for. */
function nativePlatform(head: Buffer): { kind: "exe" | "elf" | "macho"; platform?: string } | undefined {
  if (head.length < 64) return undefined;
  if (head.toString("latin1", 0, 2) === "MZ") {
    const pe = head.readUInt32LE(0x3c);
    const machine = pe + 6 <= head.length && head.toString("latin1", pe, pe + 4) === "PE\0\0" ? head.readUInt16LE(pe + 4) : 0;
    return { kind: "exe", platform: machine === 0x8664 ? "win-x64" : undefined };
  }
  if (head.toString("latin1", 0, 4) === "\x7fELF") {
    const machine = head.readUInt16LE(18);
    return { kind: "elf", platform: machine === 62 ? "linux-x64" : machine === 183 ? "linux-arm64" : undefined };
  }
  const magic = head.readUInt32BE(0);
  if (magic === 0xcffaedfe) return { kind: "macho", platform: macPlatform([head.readUInt32LE(4)]) };
  // A universal file: a count, then 20 bytes for each processor. A Java class
  // begins with the same four bytes, and then has a far higher number.
  const count = head.readUInt32BE(4);
  if (magic === 0xcafebabe && count >= 1 && count <= 8 && 8 + count * 20 <= head.length) {
    return { kind: "macho", platform: macPlatform(Array.from({ length: count }, (_, i) => head.readUInt32BE(8 + i * 20))) };
  }
  return undefined;
}

// ── Python versions ────────────────────────────────────────────────────

/** The interpreter's own library, by its name. */
const LIBRARY = [
  /(?:^|\/)python3(\d{2})\.dll$/i,
  /(?:^|\/)libpython3\.(\d{1,2})[^/]*\.(?:so|dylib)(?:\.[\d.]+)?$/,
  /(?:^|\/)Python\.framework\/Versions\/3\.(\d{1,2})\/Python$/,
];
/** The same on macOS, where its name may have no version: cx_Freeze's lib/Python. */
const MAC_LIBRARY = /(?:^|\/)Python$/;
/** From the names of files that only one version loads. */
const COMPILED = [/\.cpython-3(\d{1,2})[^/]*\.(?:pyc|so)$/, /\.cp3(\d{2})-[^/]*\.pyd$/];

const versionsIn = (names: string[], patterns: RegExp[]) =>
  new Set(names.flatMap((name) => patterns.map((p) => name.match(p)?.[1]).filter((v) => v !== undefined).map((v) => `3.${v}`)));

const COOKIE = Buffer.from("MEI\x0c\x0b\x0a\x0b\x0e", "latin1");
const COOKIE_SIZE = 88;

/**
 * The version a program was packed with: from PyInstaller's own record, the
 * last one in the file, else from the interpreter's name in it.
 */
async function versionsInProgram(content: Readable): Promise<Set<string>> {
  let packed: string | undefined;
  const named = new Set<string>();
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of content) {
    const part = Buffer.concat([rest, chunk as Buffer]);
    for (let at = part.indexOf(COOKIE); at >= 0; at = part.indexOf(COOKIE, at + 1)) {
      if (at + COOKIE_SIZE > part.length) break; // whole in the next part
      const version = [part.readUInt32BE(at + 20), part.readUInt32LE(at + 20)].find((v) => v >= 300 && v < 400);
      if (version) packed = `3.${version - 300}`;
    }
    for (const [, dotted, joined] of part.toString("latin1").matchAll(/libpython3\.(\d{1,2})(?!\d)|python3(\d{2})\.dll/gi)) {
      named.add(`3.${dotted ?? joined}`);
    }
    rest = part.subarray(Math.max(0, part.length - 2 * COOKIE_SIZE));
  }
  return packed ? new Set([packed]) : named;
}

function setPython(result: Detected, versions: Set<string>, none: string): void {
  const all = [...versions].sort();
  if (all.length === 1 && !(PYTHON_VERSIONS as readonly string[]).includes(all[0])) {
    result.open.python_version = `it was built with Python ${all[0]}, and PyLocket protects apps built with ${PYTHON_VERSIONS.join(", ")}`;
  } else if (all.length === 1) {
    result.found.python_version = all[0];
  } else {
    result.open.python_version = all.length ? `it holds files of Python ${all.join(" and ")}` : none;
  }
}

function setPlatform(result: Detected, platforms: Set<string | undefined>, none: string): void {
  const all = [...platforms];
  if (all.length === 1 && all[0]) result.found.platform = all[0];
  else if (all.length === 0) result.open.platform = none;
  else if (all.includes(undefined)) result.open.platform = "it holds a program for a processor that PyLocket has no version for";
  else result.open.platform = `it holds programs for ${all.sort().join(" and ")}`;
}

// ── Files ──────────────────────────────────────────────────────────────

/** The first bytes of an entry: enough for nativePlatform. */
async function headOf(path: string, file: FileHandle, entry: ZipEntry): Promise<Buffer> {
  const parts: Buffer[] = [];
  let length = 0;
  for await (const chunk of (await openEntry(path, file, entry)) ?? []) {
    parts.push(chunk as Buffer);
    length += (chunk as Buffer).length;
    if (length >= 4096) break;
  }
  return Buffer.concat(parts);
}

/** The tags of a wheel: what pip reads to decide where it installs. */
async function detectWheel(result: Detected, path: string, file: FileHandle, entries: ZipEntry[], tags: ZipEntry) {
  const text = (await headOf(path, file, tags)).toString("utf8");
  const found = [...text.matchAll(/^Tag: *([^-\s]+)-([^-\s]+)-(\S+)/gm)];
  const platforms = new Set<string | undefined>();
  for (const [, , , tag] of found) {
    if (tag === "any") continue;
    if (tag === "win_amd64") platforms.add("win-x64");
    else if (/linux.*_x86_64$/.test(tag)) platforms.add("linux-x64");
    else if (/linux.*_aarch64$/.test(tag)) platforms.add("linux-arm64");
    else if (/^macosx.*_universal2$/.test(tag)) platforms.add("macos-universal");
    else if (/^macosx.*_arm64$/.test(tag)) platforms.add("macos-arm64");
    else if (/^macosx.*_x86_64$/.test(tag)) platforms.add("macos-x64");
    else platforms.add(undefined);
  }
  setPlatform(result, platforms, SOURCE_PLATFORM);
  // cp312-cp312 is one version; cp312-abi3 and py3-none are many.
  const versions = new Set(found.filter(([, python, abi]) => abi.startsWith("cp3") && abi === python).map(([, python]) => `3.${python.slice(3)}`));
  setPython(result, versions.size ? versions : versionsIn(entries.map((e) => e.name), COMPILED), SOURCE_PYTHON);
}

async function detectZip(path: string, file: FileHandle, entries: ZipEntry[]): Promise<Detected> {
  const result: Detected = { found: {}, open: {} };
  const files = entries.filter((e) => !e.name.endsWith("/"));
  const names = files.map((e) => e.name);
  const name = path.toLowerCase();

  const metadata = files.filter((e) => /^[^/]+\.dist-info\/WHEEL$/.test(e.name));
  if (name.endsWith(".whl") || (metadata.length === 1 && !name.endsWith(".pyz"))) {
    if (metadata.length !== 1) throw new Error("This .whl is not a wheel: it has no dist-info folder of its own. Nothing was uploaded.");
    result.found.artifact_type = "whl";
    await detectWheel(result, path, file, entries, metadata[0]);
    return result;
  }

  const inApp = files.filter((e) => /(?:^|\/)[^/]+\.app\/Contents\/MacOS\/[^/]+$/i.test(e.name));
  result.found.artifact_type = name.endsWith(".pyz") ? "pyz" : inApp.length ? "app" : "zip";

  // The programs a user starts say where it runs: those in a Mac app's
  // folder, or at the top of the zip or of its one folder. A package inside
  // may hold helpers for other systems (setuptools does).
  const launchers = inApp.length
    ? inApp
    : files.filter((e) => /^(?:[^/]+\/)?(?:[^/]+\.exe|[^/.]+)$/i.test(e.name)).slice(0, 50);
  const programs: ZipEntry[] = [];
  const platforms = new Set<string | undefined>();
  for (const entry of launchers) {
    const native = nativePlatform(await headOf(path, file, entry));
    if (!native) continue;
    programs.push(entry);
    platforms.add(native.platform);
  }
  if (platforms.size !== 1 || platforms.has("macos-universal")) {
    // None, or several: the interpreter itself decides. It also does for a
    // universal launcher: cx_Freeze's is one, whatever Python it starts.
    for (const entry of files.filter((e) => [...LIBRARY, MAC_LIBRARY].some((p) => p.test(e.name))).slice(0, 10)) {
      const native = nativePlatform(await headOf(path, file, entry));
      if (!native?.platform) continue;
      platforms.clear();
      platforms.add(native.platform);
      break;
    }
  }
  setPlatform(result, platforms, names.some((n) => /\.pyw?$/.test(n)) ? SOURCE_PLATFORM : "it holds no program");

  let versions = versionsIn(names, LIBRARY);
  for (const entry of programs) {
    if (versions.size) break;
    const content = await openEntry(path, file, entry);
    if (content) versions = await versionsInProgram(content);
  }
  if (!versions.size) versions = versionsIn(names, COMPILED);
  setPython(result, versions, SOURCE_PYTHON);
  return result;
}

const TAR = "PyLocket does not protect tar archives. Zip the same files and give it the zip, or build a wheel (python -m build --wheel). Nothing was uploaded.";
const EGG = "PyLocket does not protect eggs. Build a wheel instead (python -m build --wheel). Nothing was uploaded.";

/** What the file at `path` says of itself. Throws for one that cannot be protected. */
export async function detect(path: string): Promise<Detected> {
  const name = basename(path).toLowerCase();
  const info = await stat(path);
  if (info.isDirectory()) {
    throw new Error(
      name.endsWith(".app")
        ? `This is a Mac app, which is a folder. Zip it first, in Terminal: ditto -c -k --keepParent "${basename(path)}" "${basename(path)}.zip". Then give it the .app.zip. Nothing was uploaded.`
        : "This is a folder. Zip it first and give it the zip. Nothing was uploaded."
    );
  }
  if (name.endsWith(".egg")) throw new Error(EGG);

  const file = await open(path);
  try {
    const head = Buffer.alloc(4096);
    const { bytesRead } = await file.read(head, 0, head.length, 0);
    const start = head.subarray(0, bytesRead);
    const native = nativePlatform(start);
    if (native) {
      const result: Detected = {
        found: { artifact_type: native.kind === "macho" ? "pyinstaller_onefile" : native.kind },
        open: {},
      };
      if (native.platform) result.found.platform = native.platform;
      else result.open.platform = "it is built for a processor that PyLocket has no version for (it has x64 for Windows, x64 and arm64 for Linux and macOS)";
      setPython(result, await versionsInProgram(createReadStream(path)), "it names no Python. A program that starts from a folder is protected as a zip of the whole folder");
      return result;
    }
    if (start.toString("latin1", 0, 2) === "\x1f\x8b" || start.toString("latin1", 257, 262) === "ustar" || /\.(tar|tar\.\w+|tgz)$/.test(name)) {
      throw new Error(TAR);
    }
    if (start.toString("latin1", 0, 2) === "PK" || name.endsWith(".pyz")) {
      const entries = await zipEntries(file, info.size);
      if (entries?.length) return await detectZip(path, file, entries);
      throw new Error("This zip is damaged or empty. Nothing was uploaded.");
    }
    if (/\.pyw?$/.test(name)) {
      return {
        found: { artifact_type: name.endsWith("w") ? "pyw" : "py" },
        open: { platform: SOURCE_PLATFORM, python_version: SOURCE_PYTHON },
      };
    }
    throw new Error(
      "PyLocket does not know this kind of file. It protects a Windows, Linux or macOS program made with PyInstaller, a zip of an app's folder, a wheel, or a .py, .pyw or .pyz file. Nothing was uploaded."
    );
  } finally {
    await file.close();
  }
}
