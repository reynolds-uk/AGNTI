// Starts the gateway. Settings come from the environment and from files only the
// gateway's own user can read. Nothing real is in the repository.
//   AGNTI_GW_PRICES        path to the pinned price table (JSON)
//   AGNTI_GW_UPSTREAM      base address of the model server, for example a local model on loopback
//   AGNTI_GW_UPSTREAM_KEY  path to a file holding the provider key (optional; none for a local model)
//   AGNTI_GW_ADMIN_TOKEN   path to a file holding the admin token the helper uses
//   AGNTI_GW_THINKING      "off": every model is asked to answer without thinking first (optional; left out, nothing is asked)
//   AGNTI_GW_PORT, AGNTI_GW_ADMIN_PORT   default 4320 and 4321, loopback only
import { readFileSync } from "node:fs";
import { startGateway } from "./gateway.ts";
import { checkPrices } from "./prices.ts";

const need = (name: string) => {
  const v = process.env[name];
  if (!v) { console.error(`set ${name}`); process.exit(1); }
  return v;
};
const file = (p: string) => readFileSync(p, "utf8").trim();

const thinking = process.env.AGNTI_GW_THINKING;
if (thinking && thinking !== "off") { console.error('AGNTI_GW_THINKING: "off", or leave it out'); process.exit(1); }

const providerKeyFile = process.env.AGNTI_GW_UPSTREAM_KEY;
const g = await startGateway({
  prices: checkPrices(JSON.parse(file(need("AGNTI_GW_PRICES")))),
  upstream: {
    baseUrl: need("AGNTI_GW_UPSTREAM"),
    apiKey: providerKeyFile ? file(providerKeyFile) : undefined,
    noThinking: thinking === "off",
  },
  adminToken: file(need("AGNTI_GW_ADMIN_TOKEN")),
  port: Number(process.env.AGNTI_GW_PORT ?? 4320),
  adminPort: Number(process.env.AGNTI_GW_ADMIN_PORT ?? 4321),
});
console.log(`gateway: jobs at ${g.url}, admin at ${g.adminUrl}`);
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => g.close().then(() => process.exit(0)));
