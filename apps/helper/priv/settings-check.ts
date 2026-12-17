// agnti-priv checks the sandbox settings the helper hands it, before it writes them.
// The helper builds them (packages/isolation); this is the root side's own check, so a
// helper that has been taken over still cannot open a third door, bind a port or read
// outside the job (Review M1; R1.5, R2.2). Node's own modules only.
import type { PrivConfig } from "./paths.ts";
import { PrivError } from "./paths.ts";

export interface CheckedSettings {
  network: { allowedDomains: string[]; deniedDomains: string[]; allowLocalBinding: false };
  filesystem: { denyRead: string[]; allowRead: string[]; allowWrite: string[]; denyWrite: string[] };
}

function refuse(message: string): never {
  throw new PrivError("bad-settings", message);
}

function only(obj: Record<string, unknown>, keys: string[], where: string): void {
  for (const k of Object.keys(obj)) if (!keys.includes(k)) refuse(`${where}: unknown key ${k}`);
  for (const k of keys) if (!Object.hasOwn(obj, k)) refuse(`${where}: missing ${k}`);
}

function object(v: unknown, where: string): Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) refuse(`${where}: must be an object`);
  return v as Record<string, unknown>;
}

function paths(v: unknown, where: string): string[] {
  if (!Array.isArray(v)) refuse(`${where}: must be a list`);
  return v.map((p) => {
    if (typeof p !== "string" || !p.startsWith("/") || p.includes("\0") || p.split("/").includes("..")) {
      refuse(`${where}: not a plain absolute path`);
    }
    return p.replace(/\/+$/, "") || "/";
  });
}

const inside = (p: string, root: string) => p === root || p.startsWith(`${root}/`);

/** Parses the settings text and refuses anything wider than this job may have. */
export function checkSettings(c: PrivConfig, jobDir: string, text: unknown): CheckedSettings {
  const s = object(text, "settings");
  only(s, ["network", "filesystem"], "settings");
  const net = object(s.network, "network");
  only(net, ["allowedDomains", "deniedDomains", "allowLocalBinding"], "network");
  if (net.allowLocalBinding !== false) refuse("allowLocalBinding must be off");
  if (!Array.isArray(net.allowedDomains) || !Array.isArray(net.deniedDomains)) refuse("network: lists required");
  const doors = new Set([`127.0.0.1:${c.doors.gatewayPort}`, `127.0.0.1:${c.doors.searchPort}`]);
  const allowed = net.allowedDomains as unknown[];
  if (allowed.length > 2) refuse("more than two doors");
  for (const d of allowed) if (typeof d !== "string" || !doors.has(d)) refuse(`door not allowed: ${String(d)}`);
  if (new Set(allowed).size !== allowed.length) refuse("a door is named twice");
  for (const d of net.deniedDomains as unknown[]) if (typeof d !== "string") refuse("deniedDomains: strings only");

  const fs = object(s.filesystem, "filesystem");
  only(fs, ["denyRead", "allowRead", "allowWrite", "denyWrite"], "filesystem");
  const denyRead = paths(fs.denyRead, "denyRead");
  const allowRead = paths(fs.allowRead, "allowRead");
  const allowWrite = paths(fs.allowWrite, "allowWrite");
  const denyWrite = paths(fs.denyWrite, "denyWrite");

  for (const d of c.deny) if (!denyRead.includes(d)) refuse(`denyRead must include ${d}`);
  if (allowWrite.length !== 1 || allowWrite[0] !== jobDir) refuse("the job's own folder must be the only writable one");
  const nodeRoot = c.node.replace(/\/bin\/node$/, "");
  const readRoots = [jobDir, c.runtimeDir, nodeRoot, ...c.readOnly];
  for (const r of allowRead) {
    if (!readRoots.some((root) => inside(r, root))) refuse(`allowRead outside the job and its tools: ${r}`);
  }
  if (!allowRead.includes(jobDir)) refuse("allowRead must name the job's own folder");

  return {
    network: { allowedDomains: allowed as string[], deniedDomains: net.deniedDomains as string[], allowLocalBinding: false },
    filesystem: { denyRead, allowRead, allowWrite, denyWrite },
  };
}
