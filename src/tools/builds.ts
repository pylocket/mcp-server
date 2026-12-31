import { basename } from "node:path";
import { z } from "zod";
import { currentCall } from "../call.js";
import type { PyLocketClient } from "../client.js";
import { debug } from "../debug.js";
import { detect } from "../detect.js";
import { ARTIFACT_TYPES, PYTHON_VERSIONS } from "../enums.js";
import { errorText } from "../errors.js";
import { stopAtLists, stopAtNetworkPath } from "../lists.js";
import { ADDS, READS, appId, buildId, confirm, needConsent, page, tool } from "./tool.js";

const FREE_DOWNLOAD =
  "Each download link uses up one of the app's free downloads, for good. pylocket_get_app shows how many are left (free_downloads_remaining).";

const onFreePlan = async (client: PyLocketClient) =>
  (await client.getProfile()).subscription_status === "free";

/**
 * The download link of a build that has just finished. The build is there
 * whatever happens here, so a refusal is told beside it, not instead of it.
 */
async function finishedLink(client: PyLocketClient, build: string, app: string) {
  try {
    if (await onFreePlan(client)) {
      return { notice: `The build is ready. ${FREE_DOWNLOAD} Ask the developer, then call pylocket_download_build.` };
    }
    return { download_url: (await client.downloadBuild(build, app)).download_url };
  } catch (err) {
    return { notice: `The build is ready, but there is no download link yet. ${errorText(err)}` };
  }
}

/** The platform id of the computer this runs on, as a hint for a file that runs on any. */
const SYSTEMS: Record<string, string> = { win32: "win", linux: "linux", darwin: "macos" };
const thisComputer = () => {
  const system = SYSTEMS[process.platform];
  return system ? ` This computer is ${system}-${process.arch}.` : "";
};

interface Described {
  artifact_type?: string;
  platform?: string;
  python_version?: string;
}

/** The three facts PyLocket needs of a file: as given, else read from the file. */
async function describeFile(path: string, given: Described) {
  const { artifact_type, platform, python_version } = given;
  const known = { artifact_type, platform, python_version };
  const missing = (Object.keys(known) as (keyof Described)[]).filter((field) => known[field] === undefined);
  // Also when nothing is missing: it throws for a file that is no app, which
  // an agent could have been talked into sending.
  const { found, open } = await detect(path);
  if (missing.length === 0) return { file: known as Required<Described>, detected: undefined };

  const unclear = missing.filter((field) => found[field] === undefined);
  if (unclear.length) {
    const reasons = unclear.map((field) => `${field}: ${open[field] ?? "the file does not say"}.`).join(" ");
    throw new Error(
      `Please specify ${unclear.join(" and ")} explicitly. ${basename(path)} does not settle it. ${reasons}${
        unclear.includes("platform") ? thisComputer() : ""
      } Nothing was uploaded.`
    );
  }
  const detected = Object.fromEntries(missing.map((field) => [field, found[field]]));
  return { file: { ...known, ...detected } as Required<Described>, detected };
}

export const buildsTools = (client: PyLocketClient) => ({
  pylocket_protect: tool({
    annotations: ADDS,
    readsFiles: true,
    description:
      "Protect a Python application — uploads the artifact, triggers the protection pipeline, polls until complete, and returns a download URL. This is the main tool for code protection. The file path is enough for most files: the artifact type, platform and Python version are read from the file, and if it does not say, the answer asks for them. This takes minutes and reports its progress. If the call ends early the build goes on, and pylocket_list_builds shows it.",
    schema: z.object({
      app_id: appId,
      file_path: z.string().describe("Local file path to the artifact to protect (e.g., ./dist/myapp.exe)"),
      version: z.string().describe("Build version (e.g., 1.0.0)"),
      artifact_type: z
        .enum(ARTIFACT_TYPES)
        .optional()
        .describe("Type of artifact being protected. Leave it out: it is read from the file"),
      platform: z
        .string()
        .optional()
        .describe(
          "Platform the app runs on: win-x64, linux-x64, linux-arm64, macos-x64, macos-arm64 or macos-universal. Needed only when the file runs on any (a .py, or a wheel or zip of plain Python)"
        ),
      python_version: z
        .enum(PYTHON_VERSIONS)
        .optional()
        .describe("Python version used to build the artifact. Needed only when the file does not name one (a .py, or a wheel or zip of plain Python)"),
    }),
    handler: async (args) => {
      stopAtNetworkPath(args.file_path);
      await stopAtLists(args.file_path);
      const { file, detected } = await describeFile(args.file_path, args);
      const say = (percent: number, message: string) => {
        currentCall.getStore()?.report?.(message, percent);
        debug("%d%% %s", percent, message);
      };
      if (detected) say(1, `Detected ${Object.entries(detected).map((fact) => fact.join(" ")).join(", ")}`);
      const build = await client.protect(
        args.app_id,
        args.file_path,
        {
          version: args.version,
          artifactType: file.artifact_type,
          platform: file.platform,
          pythonVersion: file.python_version,
        },
        say
      );
      const result = detected ? { ...build, detected } : build;
      if (build.status !== "ready") return result;
      return { ...result, ...(await finishedLink(client, String(build.id), args.app_id)) };
    },
  }),

  pylocket_get_build: tool({
    annotations: READS,
    description: "Check the status of a protection build",
    schema: z.object({
      build_id: buildId,
      app_id: appId.optional().describe("Application UUID (optional, improves lookup speed)"),
    }),
    handler: async (args) => client.getBuild(args.build_id, args.app_id),
  }),

  pylocket_list_builds: tool({
    annotations: READS,
    description: "List protection builds for an application",
    schema: z.object({ app_id: appId, page }),
    handler: async (args) => client.listBuilds(args.app_id, args.page),
  }),

  pylocket_download_build: tool({
    annotations: ADDS,
    description:
      "Get a signed download URL for a completed protected build. The link works for a limited time, for anyone " +
      "who has it.",
    schema: z.object({
      build_id: buildId,
      app_id: appId.optional().describe("Application UUID (optional)"),
      confirm,
    }),
    handler: async (args) => {
      if (args.confirm !== true && (await onFreePlan(client))) needConsent(false, FREE_DOWNLOAD);
      return client.downloadBuild(args.build_id, args.app_id);
    },
  }),
});
