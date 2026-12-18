// The real runner's settings (order R1). Real paths, ports and model names live in the private
// instance repository; this file only says their shape and checks them.
import { LAUNCHABLE } from "../../../packages/engines/src/launch.ts";
import type { HelperConfig } from "./config.ts";

export interface EngineConfig {
  engine: {
    /** An adapter the helper can start over ACP (packages/engines/src/launch.ts): today only the engine stage 0 proved. */
    adapter: string;
    /** Absolute path of the pinned engine program. Must sit inside one of readOnly. */
    bin: string;
    /** Its version, d.d.d. A job whose manifest names another version is refused. */
    version: string;
    /** sha256 of the program, recorded at install. Checked before every job; a mismatch refuses the job (Review's J2). */
    sha256: string;
    /** Root-owned folders the engine needs to read. agnti-priv lets a job read only those named in its own config too. */
    readOnly: string[];
  };
  gateway: {
    /** The gateway's admin door: http://127.0.0.1:<port>. Never one of a job's doors. */
    adminUrl: string;
    /** File holding the admin token: owned by the helper's user, no group or other bits. */
    adminTokenPath: string;
  };
  /** Models a job may use, 1 to 10. Each needs a price at the gateway, or the gateway refuses it. */
  models: string[];
  /** The most tokens one reply may ask for, 1 to 32768. Set on every job's key. */
  maxTokensPerRequest: number;
  /** The Record side renews a job's lease each time it asks how the job is going. With no renewal for this
   * many seconds (10 to 600), the job is stopped (Review's J7). */
  renewWithinSeconds: number;
}

const abs = (p: unknown): p is string =>
  typeof p === "string" && /^\/[A-Za-z0-9._/-]+$/.test(p) && !p.split("/").includes("..");

export function checkEngineConfig(e: EngineConfig, c: HelperConfig): string[] {
  const problems: string[] = [];
  if (typeof e !== "object" || e === null) return ["engine config must be an object"];
  const en = e.engine ?? ({} as EngineConfig["engine"]);
  if (typeof en.adapter !== "string" || !LAUNCHABLE.includes(en.adapter)) problems.push(`engine.adapter: only ${LAUNCHABLE.join(", ")}`);
  if (!abs(en.bin)) problems.push("engine.bin: not a plain absolute path");
  if (typeof en.version !== "string" || !/^\d+\.\d+\.\d+$/.test(en.version)) problems.push("engine.version: must be d.d.d");
  if (typeof en.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(en.sha256)) problems.push("engine.sha256: not a sha256");
  if (!Array.isArray(en.readOnly) || en.readOnly.length === 0 || !en.readOnly.every(abs)) {
    problems.push("engine.readOnly: one or more plain absolute paths");
  } else {
    for (const r of en.readOnly) if (r === "/" || r.split("/").length < 3) problems.push(`engine.readOnly: too wide: ${r}`);
    if (abs(en.bin) && !en.readOnly.some((r) => en.bin.startsWith(`${r.replace(/\/+$/, "")}/`))) {
      problems.push("engine.bin: must be inside one of engine.readOnly");
    }
  }
  const g = e.gateway ?? ({} as EngineConfig["gateway"]);
  const m = typeof g.adminUrl === "string" ? /^http:\/\/127\.0\.0\.1:(\d{1,5})$/.exec(g.adminUrl) : null;
  if (!m) problems.push("gateway.adminUrl: must be http://127.0.0.1:<port>");
  else {
    const port = Number(m[1]);
    if (port < 1 || port > 65535) problems.push("gateway.adminUrl: bad port");
    if (port === c.doors.gatewayPort || port === c.doors.searchPort) problems.push("gateway.adminUrl: must not be one of a job's doors");
  }
  if (!abs(g.adminTokenPath)) problems.push("gateway.adminTokenPath: not a plain absolute path");
  if (!Array.isArray(e.models) || e.models.length < 1 || e.models.length > 10) problems.push("models: 1 to 10");
  else for (const name of e.models) if (typeof name !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}$/.test(name)) problems.push(`models: bad name ${JSON.stringify(name)}`);
  if (!Number.isInteger(e.maxTokensPerRequest) || e.maxTokensPerRequest < 1 || e.maxTokensPerRequest > 32768) {
    problems.push("maxTokensPerRequest: 1 to 32768");
  }
  if (!Number.isInteger(e.renewWithinSeconds) || e.renewWithinSeconds < 10 || e.renewWithinSeconds > 600) {
    problems.push("renewWithinSeconds: 10 to 600");
  }
  return problems;
}
