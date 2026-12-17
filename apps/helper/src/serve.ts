// Opens the helper's door on the workshop machine:
//   node apps/helper/src/serve.ts <config.json>
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { startHelperApi } from "./api.ts";
import { dryRunner } from "./dry-runner.ts";
import type { JobRunner } from "./api.ts";

interface ServeConfig {
  host: string;
  port: number;
  helperTokenPath: string;
  runner: string;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function readTokenHash(path: string): Buffer {
  const stat = lstatSync(path);
  if (!stat.isFile()) throw new Error(`helper token is not a regular file: ${path}`);
  const uid = process.getuid?.();
  if (uid === undefined || stat.uid !== uid) throw new Error("helper token is not owned by this user");
  if ((stat.mode & 0o077) !== 0) throw new Error("helper token has group or other permission bits");
  const token = readFileSync(path, "utf8").trim();
  if (token.length < 20 || token.length > 200) throw new Error("helper token must be 20 to 200 characters");
  return createHash("sha256").update(token).digest();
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

  if (config.runner !== "dry") fail("only the dry runner exists yet; real engines come after Review");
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

  const runner: JobRunner = dryRunner({});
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
