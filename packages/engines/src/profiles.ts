import { isAbsolute } from "node:path";

export interface EngineProfile {
  adapter: string;
  acp: string[] | null;
  oneShot: string[];
  versionArgv: string[];
}

export const PROFILES: Record<string, EngineProfile> = {
  goose: {
    adapter: "goose",
    acp: ["goose", "acp"],
    oneShot: ["goose", "run", "--no-session", "-t"],
    versionArgv: ["goose", "--version"],
  },
  opencode: {
    adapter: "opencode",
    acp: ["opencode", "acp"],
    oneShot: ["opencode", "run"],
    versionArgv: ["opencode", "--version"],
  },
};

const replaceFirst = (argv: string[], bin: string): string[] => [bin, ...argv.slice(1)];

/** The profile, with the binary replaced by `bin` (an absolute path from the workshop's config). Throws for an unknown adapter or a relative bin. */
export function profileFor(adapter: string, bin: string): EngineProfile {
  const profile = PROFILES[adapter];
  if (!profile) throw new Error(`Unknown engine adapter: ${adapter}`);
  if (!bin || !isAbsolute(bin)) throw new Error(`Engine binary must be an absolute path: ${bin}`);
  return {
    adapter: profile.adapter,
    acp: profile.acp === null ? null : replaceFirst(profile.acp, bin),
    oneShot: replaceFirst(profile.oneShot, bin),
    versionArgv: replaceFirst(profile.versionArgv, bin),
  };
}

/** Pulls the first version number like 1.2.3 out of a version command's output; null if none. */
export function parseVersion(output: string): string | null {
  const match = /(\d+\.\d+\.\d+)/.exec(output);
  return match ? match[1] : null;
}
