// Opens the helper's door on the workshop machine:
//   node apps/helper/src/serve.ts <config.json>
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { startHelperApi } from "./api.ts";
import { dryRunner } from "./dry-runner.ts";
import type { JobRunner } from "./api.ts";
import type { HelperConfig } from "./config.ts";
import type { EngineConfig } from "./engine-config.ts";
import { engineRunner } from "./engine-runner.ts";
import { GatewayKeys } from "./gateway-keys.ts";
import { UserPool } from "./pool.ts";
import { stopLeftJobs } from "./recover.ts";
import { nodeSystem } from "./system.ts";

interface ServeConfig {
  host: string;
  port: number;
  helperTokenPath: string;
  /** "dry", or "engine" for the real runner (order R1), which also needs helper and engine. */
  runner: string;
  helper?: HelperConfig;
  engine?: EngineConfig;
  /** Where job users whose stop was not verified are written, so a restart keeps them out of the pool. */
  heldUsersPath?: string;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

/** A secret file: a regular file owned by this user, no group or other bits, 20 to 200 characters. */
function readOwnSecret(path: string, what: string): string {
  const stat = lstatSync(path);
  if (!stat.isFile()) throw new Error(`${what} is not a regular file: ${path}`);
  const uid = process.getuid?.();
  if (uid === undefined || stat.uid !== uid) throw new Error(`${what} is not owned by this user`);
  if ((stat.mode & 0o077) !== 0) throw new Error(`${what} has group or other permission bits`);
  const token = readFileSync(path, "utf8").trim();
  if (token.length < 20 || token.length > 200) throw new Error(`${what} must be 20 to 200 characters`);
  return token;
}

function readTokenHash(path: string): Buffer {
  return createHash("sha256").update(readOwnSecret(path, "helper token")).digest();
}

/** The real runner: agnti-priv through sudo, with the engine's input and output piped for ACP.
 * Before it is handed back, every job a previous run left prepared is stopped (Review's J8). */
async function realEngineRunner(config: ServeConfig): Promise<JobRunner> {
  if (config.helper === undefined || config.engine === undefined) fail("runner engine needs helper and engine settings");
  if (config.heldUsersPath !== undefined && (typeof config.heldUsersPath !== "string" || !config.heldUsersPath.startsWith("/"))) {
    fail("config heldUsersPath must be an absolute path");
  }
  let adminToken: string;
  try {
    adminToken = readOwnSecret(config.engine.gateway.adminTokenPath, "gateway admin token");
  } catch (err: unknown) {
    fail(err instanceof Error ? err.message : String(err));
  }
  const sys = nodeSystem();
  const pool = new UserPool(config.helper.jobUsers, config.heldUsersPath);
  let runner: JobRunner;
  try {
    runner = engineRunner({
      config: config.helper,
      engine: config.engine,
      sys,
      pool,
      keys: new GatewayKeys(config.engine.gateway.adminUrl, adminToken),
      startEngine: (cmd, args) =>
        spawn(cmd, args, { env: { PATH: "/usr/bin:/bin:/usr/sbin:/sbin" }, stdio: ["pipe", "pipe", "pipe"] }),
    });
  } catch (err: unknown) {
    fail(err instanceof Error ? err.message : String(err));
  }
  const left = await stopLeftJobs(config.helper, sys, pool);
  for (const j of left) {
    console.log(`left job ${j.jobId}: ${j.verified ? "stopped and verified" : `NOT verified${j.user ? `, ${j.user} held` : ""}: ${j.left.join("; ")}`}`);
  }
  if (left.some((j) => j.user === null)) fail("a left job names no job user: a person must look before the door opens");
  return runner;
}

export async function runServe(configPath: string): Promise<void> {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(configPath, "utf8"));
  } catch (err: unknown) {
    fail(`cannot read config ${configPath}: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) fail("config must be a JSON object");
  const config = raw as Partial<ServeConfig>;

  if (config.runner !== "dry" && config.runner !== "engine") fail('config runner must be "dry" or "engine"');
  if (typeof config.host !== "string" || config.host.length === 0) fail("config host must be a non-empty string");
  if (config.host === "0.0.0.0" || config.host === "::") fail("config host must not be 0.0.0.0 or ::");
  if (
    typeof config.port !== "number" ||
    !Number.isInteger(config.port) ||
    config.port < 0 ||
    config.port > 65535
  ) {
    fail("config port must be a whole number from 0 to 65535");
  }
  if (typeof config.helperTokenPath !== "string" || config.helperTokenPath.length === 0) {
    fail("config helperTokenPath must be a non-empty string");
  }

  let tokenHash: Buffer;
  try {
    tokenHash = readTokenHash(config.helperTokenPath);
  } catch (err: unknown) {
    fail(err instanceof Error ? err.message : String(err));
  }

  const runner: JobRunner = config.runner === "engine" ? await realEngineRunner(config as ServeConfig) : dryRunner({});
  const api = await startHelperApi({
    host: config.host,
    port: config.port,
    tokenHash,
    runner,
  });
  const close = () => {
    void api.close().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  };
  process.once("SIGINT", close);
  process.once("SIGTERM", close);
  console.log(`helper door open at ${api.url}`);
}

const direct =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (direct) {
  const configPath = process.argv[2];
  if (configPath === undefined) fail("usage: node apps/helper/src/serve.ts <config.json>");
  await runServe(configPath);
}
