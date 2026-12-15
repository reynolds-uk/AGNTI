// Starts the Record role. Settings come from the environment, never from the repository:
//   AGNTI_DATA_DIR   where the record lives (required; outside every repository)
//   AGNTI_HOST       default 127.0.0.1 (this machine only)
//   AGNTI_PORT       default 4317
//   AGNTI_SECURE     1 when served over HTTPS (A5): the session cookie gets the Secure flag
//   AGNTI_ORIGINS    comma-separated https origins allowed to make changes, when a proxy rewrites Host (A5)
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { startServer } from "./http/server.ts";

const dataDir = process.env.AGNTI_DATA_DIR;
if (!dataDir) {
  console.error("Set AGNTI_DATA_DIR to a folder outside every repository, for example ~/.agnti-data");
  process.exit(1);
}
const here = dirname(fileURLToPath(import.meta.url));
const running = await startServer({
  dataDir,
  staticDir: resolve(here, "../../web/dist"),
  host: process.env.AGNTI_HOST ?? "127.0.0.1",
  port: Number(process.env.AGNTI_PORT ?? 4317),
  secure: process.env.AGNTI_SECURE === "1",
  allowedOrigins: (process.env.AGNTI_ORIGINS ?? "").split(",").map((o) => o.trim()).filter(Boolean),
});
console.log(`AGNTI is running at ${running.url}`);
console.log(`Sign-in code: in ${resolve(dataDir, "sign-in-code.txt")}`);
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => running.close().then(() => process.exit(0)));
