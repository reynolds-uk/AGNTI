// Starts the Record role. Settings come from the environment, never from the repository:
//   AGNTI_DATA_DIR   where the record lives (required; outside every repository)
//   AGNTI_HOST       default 127.0.0.1 (this machine only)
//   AGNTI_PORT       default 4317
//   AGNTI_SECURE     1 when served over HTTPS (A5): the session cookie gets the Secure flag
//   AGNTI_ORIGINS    comma-separated https origins allowed to make changes, when a proxy rewrites Host (A5)
//   AGNTI_RP_ID      relying party id for Face ID approvals (default: first allowed origin's host name, else localhost)
//   AGNTI_HELPER_URL the helper link is off when this is unset or empty; otherwise the helper's address
//   AGNTI_HELPER_TOKEN_PATH     absolute path to the helper token file (read once at start)
//   AGNTI_HELPER_EVERY_MS       milliseconds between runner ticks, 1000 to 60000 (default 5000)
//   AGNTI_HELPER_MAX_RUNNING    most jobs sent to the helper at once, 1 to 4 (default 1)
//   AGNTI_ENGINE_RESEARCH       adapter name for research jobs
//   AGNTI_ENGINE_BUILD          adapter name for build jobs
//   AGNTI_ENGINE_VERSION        adapter version in the form d.d.d
//   AGNTI_JOB_MODELS            comma-separated model names allowed for jobs, 1 to 10
//   AGNTI_JOB_TIME_LIMIT_S      a job's time limit in seconds, 60 to 7200 (default 1800)
//   AGNTI_MODEL_RULES           path of a model rules file, read once at start (optional)
//   AGNTI_WORKERS                folder of worker profiles, one JSON file each (optional)
//   AGNTI_FACTORY_FILE           absolute path of the factory status file, read on each request (optional)
//   AGNTI_RELEASE                release name shown in the account sheet, up to 40 letters, digits, dots, dashes or underscores (optional)
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { startServer } from "./http/server.ts";
import { linkSettings } from "./jobs/link.ts";
import type { LinkSettings } from "./jobs/link.ts";

const dataDir = process.env.AGNTI_DATA_DIR;
if (!dataDir) {
  console.error("Set AGNTI_DATA_DIR to a folder outside every repository, for example ~/.agnti-data");
  process.exit(1);
}
let link: LinkSettings | null = null;
try {
  link = linkSettings(process.env);
} catch (e) {
  const reason = e instanceof Error ? e.message : String(e);
  console.error(`helper link off: ${reason}`);
}
const here = dirname(fileURLToPath(import.meta.url));
const running = await startServer({
  dataDir,
  staticDir: resolve(here, "../../web/dist"),
  host: process.env.AGNTI_HOST ?? "127.0.0.1",
  port: Number(process.env.AGNTI_PORT ?? 4317),
  secure: process.env.AGNTI_SECURE === "1",
  allowedOrigins: (process.env.AGNTI_ORIGINS ?? "").split(",").map((o) => o.trim()).filter(Boolean),
  rpId: process.env.AGNTI_RP_ID?.trim() || undefined,
  link,
  rulesFile: process.env.AGNTI_MODEL_RULES ?? null,
  workersDir: process.env.AGNTI_WORKERS ?? null,
  factoryFile: (process.env.AGNTI_FACTORY_FILE ?? "").trim() || null,
  release: process.env.AGNTI_RELEASE ?? null,
});
console.log(`AGNTI is running at ${running.url}`);
console.log(`Sign-in code: in ${resolve(dataDir, "sign-in-code.txt")}`);
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => running.close().then(() => process.exit(0)));
