/** The values the API accepts, as the tools offer them. */

/** Build artifact types. */
export const ARTIFACT_TYPES = [
  "exe",
  "app",
  "elf",
  "zip",
  "whl",
  "py",
  "pyz",
  "pyw",
  "pyinstaller_onefile",
  "pyinstaller_onedir",
  "cx_freeze",
  "briefcase",
  "wheel",
] as const;

/** Python versions a protected app can be built for. */
export const PYTHON_VERSIONS = ["3.12", "3.13", "3.14", "3.15"] as const;

/** Sales channels. */
export const CHANNELS = ["api", "manual", "stripe", "gumroad", "appsumo", "paddle", "lemonsqueezy"] as const;

/** What the license list can be narrowed to. */
export const LICENSE_FILTERS = ["paid", "trial"] as const;
