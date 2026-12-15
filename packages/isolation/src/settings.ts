// R1 and R2: the sandbox's settings are built here, by code, and nowhere else.
// The settings file is sandbox-runtime 0.0.83's own format: { network: {...}, filesystem: {...} }.
import type { Network } from "../../shared/src/manifest.ts";

/** The pinned version. Any other version is refused (R1.1); an upgrade re-runs R1 and R2 first. */
export const SANDBOX_RUNTIME_VERSION = "0.0.83";

export interface Doors {
  /** Loopback port of the gateway's jobs door. */
  gatewayPort: number;
  /** Loopback port of the search service. */
  searchPort: number;
}

export interface JobPaths {
  /** The job's own folder: the only place it may read and write. */
  jobDir: string;
  /** Extra folders the job may read, never write (the engine's tools). */
  readOnly?: string[];
  /** Folders always denied (homes, other jobs, the workshop's own files). */
  deny: string[];
}

export interface SandboxSettings {
  network: { allowedDomains: string[]; deniedDomains: string[]; allowLocalBinding: false };
  filesystem: { denyRead: string[]; allowRead: string[]; allowWrite: string[]; denyWrite: string[] };
}

export class SettingsError extends Error {}

const LOOPBACK = "127.0.0.1";

function port(n: number, what: string): number {
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new SettingsError(`${what}: not a port`);
  return n;
}

function absolute(p: string, what: string): string {
  if (!p.startsWith("/") || p.includes("\0") || p.split("/").includes("..")) throw new SettingsError(`${what}: not a plain absolute path`);
  return p.replace(/\/+$/, "") || "/";
}

/** The doors a manifest opens. Only the gateway and search ports on loopback; nothing else, ever (R1.5). */
export function doorsFor(network: Network, doors: Doors): string[] {
  const g = `${LOOPBACK}:${port(doors.gatewayPort, "gateway port")}`;
  const s = `${LOOPBACK}:${port(doors.searchPort, "search port")}`;
  if (network === "none") return [];
  if (network === "gateway") return [g];
  if (network === "gateway-and-search") return [g, s];
  throw new SettingsError("network: unknown");
}

export function buildSettings(network: Network, doors: Doors, paths: JobPaths): SandboxSettings {
  const job = absolute(paths.jobDir, "job folder");
  const ro = (paths.readOnly ?? []).map((p) => absolute(p, "read-only folder"));
  const deny = paths.deny.map((p) => absolute(p, "denied folder"));
  if (deny.length === 0) throw new SettingsError("denied folders: none given");
  // The job folder may sit inside a denied tree: allowRead names it explicitly, which is how sandbox-runtime
  // opens one folder inside a denied one (as in stage 0's check 7).
  const settings: SandboxSettings = {
    network: { allowedDomains: doorsFor(network, doors), deniedDomains: [], allowLocalBinding: false },
    filesystem: { denyRead: deny, allowRead: [job, ...ro], allowWrite: [job], denyWrite: ro },
  };
  assertSafe(settings);
  return settings;
}

/** Fails closed on anything R1 or R2 forbids. Run on every settings object before it is written (R2.2). */
export function assertSafe(s: SandboxSettings): void {
  const net = s.network as Record<string, unknown>;
  if (net.allowLocalBinding !== false) throw new SettingsError("allowLocalBinding must be off");
  for (const d of s.network.allowedDomains) {
    if (!/^127\.0\.0\.1:\d{1,5}$/.test(d)) throw new SettingsError(`door not allowed: ${d}`);
  }
  if (s.network.allowedDomains.length > 2) throw new SettingsError("more than two doors");
  if (s.filesystem.allowWrite.length !== 1) throw new SettingsError("exactly one writable folder");
  for (const w of s.filesystem.allowWrite) if (w === "/" || w.split("/").length < 3) throw new SettingsError(`writable folder too wide: ${w}`);
}

/** The text written to the job's settings file. */
export function settingsFile(s: SandboxSettings): string {
  assertSafe(s);
  return `${JSON.stringify(s, null, 2)}\n`;
}

/** Where the pinned package sits inside the folder the owner installed it into, and its program. */
export const SANDBOX_RUNTIME_PACKAGE = "node_modules/@anthropic-ai/sandbox-runtime";
export const SANDBOX_RUNTIME_CLI = `${SANDBOX_RUNTIME_PACKAGE}/dist/cli.js`;
