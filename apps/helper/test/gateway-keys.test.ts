// The helper's client for the gateway's admin door, against the real gateway on loopback.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { startGateway, checkPrices } from "../../gateway/src/index.ts";
import { GatewayKeys } from "../src/gateway-keys.ts";
import { checkEngineConfig } from "../src/engine-config.ts";
import type { EngineConfig } from "../src/engine-config.ts";
import { config } from "./fake-mac.ts";
import { LAUNCHABLE } from "../../../packages/engines/src/launch.ts";

const ADAPTER = LAUNCHABLE[0];
const tokPath = "/srv/helper/gateway-admin";

const adminTok = `adm_${randomBytes(24).toString("hex")}`;
const gw = await startGateway({
  prices: checkPrices({ "local/m": { inPerMillion: 0, outPerMillion: 0 } }),
  upstream: { baseUrl: "http://127.0.0.1:9" },
  adminToken: adminTok,
  port: 0,
  adminPort: 0,
  log: () => {},
});
after(() => gw.close());
const spec = { jobId: "research-0001", budget: 0, models: ["local/m"], expiresAt: new Date(Date.now() + 60_000).toISOString(), maxTokensPerRequest: 100 };

test("mint gives a key once; close shuts it and reads back what it spent", async () => {
  const keys = new GatewayKeys(gw.adminUrl, adminTok);
  const k = await keys.mint(spec);
  assert.match(k.id, /^k_[0-9a-f]{12}$/);
  assert.match(k.token, /^agk_/);
  assert.equal(gw.keys.check(k.token) !== "unknown key", true);
  const v = await keys.close(k.id);
  assert.deepEqual(v, { id: k.id, jobId: "research-0001", budget: 0, spent: 0, reserved: 0, requests: 0, overshoots: 0, closed: true });
  assert.equal(gw.keys.check(k.token), "key closed");
});

test("a wrong admin token, a bad spec or a gateway that is not there: a plain error with no token in it", async () => {
  const wrong = `adm_${randomBytes(24).toString("hex")}`;
  await assert.rejects(new GatewayKeys(gw.adminUrl, wrong).mint(spec), (e: Error) => /refused a key for this job \(401/.test(e.message) && !e.message.includes(wrong));
  await assert.rejects(new GatewayKeys(gw.adminUrl, adminTok).mint({ ...spec, jobId: "x" }), /refused a key for this job \(400: bad job id\)/);
  await assert.rejects(new GatewayKeys("http://127.0.0.1:9", adminTok, { timeoutMs: 500 }).mint(spec), (e: Error) => /did not answer/.test(e.message) && !e.message.includes(adminTok));
  await assert.rejects(new GatewayKeys(gw.adminUrl, adminTok).close("k_000000000000"), /did not close the job's key \(404\)/);
  await assert.rejects(new GatewayKeys(gw.adminUrl, adminTok).close("../keys"), /bad key id/);
});

test("the admin door must be on loopback by address", () => {
  for (const url of ["http://localhost:4321", "https://127.0.0.1:4321", "http://192.0.2.1:4321", "http://127.0.0.1:4321/x"]) {
    assert.throws(() => new GatewayKeys(url, adminTok), /http:\/\/127\.0\.0\.1:<port>/);
  }
});

test("engine config: shape, loopback admin door that is not a job's door, engine inside its read-only folder", () => {
  const c = config();
  const good: EngineConfig = {
    engine: { adapter: ADAPTER, bin: "/opt/engines/e1/bin/run", version: "1.63.0", sha256: "a".repeat(64), readOnly: ["/opt/engines/e1"] },
    gateway: { adminUrl: "http://127.0.0.1:4321", adminTokenPath: tokPath },
    models: ["qwen3.6:35b-a3b"],
    maxTokensPerRequest: 4096,
    renewWithinSeconds: 60,
  };
  assert.deepEqual(checkEngineConfig(good, c), []);
  const bad = (over: Partial<EngineConfig>, why: RegExp) => assert.ok(checkEngineConfig({ ...good, ...over }, c).some((p) => why.test(p)), why.source);
  bad({ engine: { ...good.engine, adapter: "other-engine" } }, /engine\.adapter: only/);
  bad({ engine: { ...good.engine, version: "1.63" } }, /d\.d\.d/);
  bad({ engine: { ...good.engine, readOnly: ["/opt"] } }, /too wide/);
  bad({ engine: { ...good.engine, bin: "/usr/bin/run" } }, /inside one of engine.readOnly/);
  bad({ gateway: { ...good.gateway, adminUrl: "http://127.0.0.1:4320" } }, /not be one of a job's doors/);
  bad({ gateway: { ...good.gateway, adminUrl: "http://0.0.0.0:4321" } }, /127\.0\.0\.1/);
  bad({ models: [] }, /1 to 10/);
  bad({ models: ["a b"] }, /bad name/);
  bad({ maxTokensPerRequest: 0 }, /1 to 32768/);
  bad({ renewWithinSeconds: 5 }, /10 to 600/);
  bad({ engine: { ...good.engine, sha256: "abc" } }, /not a sha256/);
});
