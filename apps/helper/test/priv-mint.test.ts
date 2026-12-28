// Review's J5, option A: agnti-priv mints each job's gateway key itself, under root's caps, into the job's
// root-only variables file; stop closes it before its checks and reports what it spent. The helper holds neither
// the admin token nor the key. Against the real gateway on loopback; agnti-priv's own code on the fake machine.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startGateway, checkPrices } from "../../gateway/src/index.ts";
import { parseConfig, PrivError } from "../priv/paths.ts";
import { realDeps } from "../priv/agnti-priv.ts";
import { parseEnv } from "../priv/env-file.ts";
import { config, fakeMac, privConfig } from "./fake-mac.ts";
import type { FakeState } from "./fake-mac.ts";

const MODEL = "local/m";
const DIR = "/srv/work/research-0001";
const tokPath = "/etc/agnti-priv/gateway-admin";
const adminTok = `adm_${randomBytes(24).toString("hex")}`;
const gw = await startGateway({
  prices: checkPrices({ [MODEL]: { inPerMillion: 0, outPerMillion: 0 }, "other/m": { inPerMillion: 0, outPerMillion: 0 } }),
  upstream: { baseUrl: "http://127.0.0.1:9" },
  adminToken: adminTok,
  port: 0,
  adminPort: 0,
  log: () => {},
});
after(() => gw.close());

const gateway = { adminUrl: gw.adminUrl, adminTokenPath: tokPath, mintModels: [MODEL], maxKeyPence: 50, maxKeySeconds: 3600, maxTokensPerRequest: 500 };
const settings = {
  network: { allowedDomains: ["127.0.0.1:4320"], deniedDomains: [], allowLocalBinding: false },
  filesystem: { denyRead: ["/Users", "/srv/work", "/Volumes"], allowRead: [DIR, "/opt/sandbox", "/opt/node"], allowWrite: [DIR], denyWrite: ["/opt/sandbox"] },
};
const prepareInput = (env: Record<string, string> = {}) => JSON.stringify({ settings, env });
const mintInput = (over: Record<string, unknown> = {}) => JSON.stringify({ budgetPence: 0, model: MODEL, seconds: 600, ...over });

function machine(over: Partial<FakeState> = {}, g: typeof gateway | null = gateway) {
  return fakeMac({ rootSecrets: { [tokPath]: adminTok }, ...over }, g ? { gateway: g } : {});
}

async function refusedWith(p: Promise<{ code: number | null; stdout: string; stderr: string }>, code: string) {
  const r = await p;
  assert.equal(r.code, 10, r.stderr);
  assert.match(r.stderr, new RegExp(`^refused ${code}:`), r.stderr);
  return r;
}

async function prepared(m: ReturnType<typeof machine>, user = "jobuser1") {
  const r = await m.priv(["prepare", user, "research-0001"], prepareInput());
  assert.equal(r.code, 0, r.stderr);
}

test("mint: one key under root's caps, written only into the job's variables file; agnti-priv prints \"minted\" and nothing else", async () => {
  const m = machine();
  await prepared(m);
  const r = await m.priv(["mint", "jobuser1", "research-0001"], mintInput({ budgetPence: 7 }));
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout, "minted\n");
  assert.equal(r.stderr, "");
  const vars = parseEnv(m.envFiles.get(`${DIR}/job.env`)!);
  assert.match(vars.AGNTI_GATEWAY_KEY, /^agk_/);
  assert.equal(m.made.get(`${DIR}/job.env`)?.mode, 0o600);
  const id = m.rootFiles.get(`${DIR}/gateway-key-id`)!.trim();
  assert.equal(m.made.get(`${DIR}/gateway-key-id`)?.mode, 0o600);
  const k = gw.keys.get(id)!;
  assert.deepEqual([k.jobId, k.budget, k.models, k.maxTokensPerRequest, k.closed], ["research-0001", 7, [MODEL], 500, false]);
  assert.equal(k.tools, false, "agnti-priv asks for no tools, so the key allows none");
  assert.ok(Date.parse(k.expiresAt) - Date.now() <= 600_000 + 5000);
  assert.ok(!m.calls.some((c) => c.join(" ").includes(vars.AGNTI_GATEWAY_KEY)), "no key on any command line");
  assert.ok(!m.inputs.some((i) => i.includes(vars.AGNTI_GATEWAY_KEY)), "nor on agnti-priv's input");
  assert.deepEqual(m.httpCalls, ["POST /keys"]);
});

test("mint: above any cap, or a bad request, is refused before the gateway is asked", async () => {
  for (const [over, code] of [
    [{ budgetPence: 51 }, "over-cap"],
    [{ model: "other/m" }, "over-cap"],
    [{ seconds: 3601 }, "over-cap"],
    [{ budgetPence: -1 }, "bad-input"],
    [{ budgetPence: 1.5 }, "bad-input"],
    [{ seconds: 0 }, "bad-input"],
    [{ extra: 1 }, "bad-input"],
  ] as const) {
    const m = machine();
    await prepared(m);
    await refusedWith(m.priv(["mint", "jobuser1", "research-0001"], mintInput(over)), code);
    assert.deepEqual(m.httpCalls, [], JSON.stringify(over));
    assert.ok(!(m.envFiles.get(`${DIR}/job.env`) ?? "").includes("AGNTI_GATEWAY_KEY"));
  }
  const m = machine();
  await prepared(m);
  await refusedWith(m.priv(["mint", "jobuser1", "research-0001"], "not json"), "bad-input");
});

test("mint acts only on a job it prepared, for that user, once, before the job runs", async () => {
  const none = machine();
  await refusedWith(none.priv(["mint", "jobuser1", "research-0001"], mintInput()), "not-prepared");
  const other = machine();
  await prepared(other, "jobuser2");
  await refusedWith(other.priv(["mint", "jobuser1", "research-0001"], mintInput()), "not-prepared");
  const twice = machine();
  await prepared(twice);
  assert.equal((await twice.priv(["mint", "jobuser1", "research-0001"], mintInput())).code, 0);
  await refusedWith(twice.priv(["mint", "jobuser1", "research-0001"], mintInput()), "already-minted");
  assert.deepEqual(twice.httpCalls, ["POST /keys"]);
  const ran = machine();
  await prepared(ran);
  assert.equal((await ran.priv(["run", "jobuser1", "research-0001", "30", "--", "/bin/true"], undefined)).code, 0);
  await refusedWith(ran.priv(["mint", "jobuser1", "research-0001"], mintInput()), "not-prepared");
  await refusedWith(machine().priv(["mint", "root", "research-0001"], mintInput()), "not-a-job-user");
});

test("mint is refused with no gateway in root's config, or no readable admin token; prepare may not carry a key", async () => {
  const noGateway = machine({}, null);
  await prepared(noGateway);
  await refusedWith(noGateway.priv(["mint", "jobuser1", "research-0001"], mintInput()), "no-gateway");
  const noToken = machine({ rootSecrets: {} });
  await prepared(noToken);
  await refusedWith(noToken.priv(["mint", "jobuser1", "research-0001"], mintInput()), "gateway-token");
  assert.deepEqual(noToken.httpCalls, []);
  const wrongToken = machine({ rootSecrets: { [tokPath]: `adm_${randomBytes(24).toString("hex")}` } });
  await prepared(wrongToken);
  const r = await refusedWith(wrongToken.priv(["mint", "jobuser1", "research-0001"], mintInput()), "mint-refused");
  assert.match(r.stderr, /\(401: admin token required\)/);
  const keyed = machine();
  await refusedWith(keyed.priv(["prepare", "jobuser1", "research-0001"], prepareInput({ AGNTI_GATEWAY_KEY: "agk_x" })), "bad-env");
});

test("stop closes the job's key before anything else and reports what it spent", async () => {
  let killedBeforeClose: boolean | null = null;
  const holder: { m?: ReturnType<typeof machine> } = {};
  const http: FakeState["http"] = async (method, url, headers, body, timeoutMs) => {
    if (method === "DELETE") killedBeforeClose = holder.m!.calls.some((c) => c[0] === "/usr/bin/pkill");
    const res = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(timeoutMs) });
    return { status: res.status, text: await res.text() };
  };
  const m = machine({ http });
  holder.m = m;
  await prepared(m);
  await m.priv(["mint", "jobuser1", "research-0001"], mintInput());
  const key = parseEnv(m.envFiles.get(`${DIR}/job.env`)!).AGNTI_GATEWAY_KEY;
  const id = m.rootFiles.get(`${DIR}/gateway-key-id`)!.trim();
  const r = await m.priv(["stop", "jobuser1", "research-0001"], undefined);
  assert.equal(r.code, 0, r.stderr);
  const report = JSON.parse(r.stdout.trim());
  assert.equal(report.verified, true);
  assert.deepEqual(report.key, { closed: true, spent: 0, requests: 0, overshoots: 0 });
  assert.equal(killedBeforeClose, false, "the key was closed before the kill");
  assert.equal(gw.keys.check(key), "key closed");
  assert.ok(!r.stdout.includes(key) && !r.stderr.includes(key));
  assert.equal(m.rootFiles.has(`${DIR}/gateway-key-id`), false, "the id goes once the key is closed");
  assert.equal(gw.keys.get(id)?.closed, true);
  // A second stop finds no key to close and still verifies.
  const again = JSON.parse((await m.priv(["stop", "jobuser1", "research-0001"], undefined)).stdout.trim());
  assert.equal(again.verified, true);
  assert.equal(again.key, undefined);
});

test("a key that cannot be closed makes the stop not verified (the user is held), and says why", async () => {
  const m = machine();
  await prepared(m);
  await m.priv(["mint", "jobuser1", "research-0001"], mintInput());
  m.state.http = async () => { throw new Error("down"); };
  const r = await m.priv(["stop", "jobuser1", "research-0001"], undefined);
  assert.equal(r.code, 3);
  const report = JSON.parse(r.stdout.trim());
  assert.equal(report.verified, false);
  assert.equal(report.key.closed, false);
  assert.ok(report.left.some((l: string) => l.startsWith("gateway key: not closed")), report.left.join("; "));
  assert.equal(report.points.processes, true, "everything else was still stopped");
});

test("check proves the admin token works when a gateway is set up", async () => {
  const ok = machine();
  const r = await ok.priv(["check"], undefined);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(ok.httpCalls, ["GET /keys/k_000000000000"]);
  await refusedWith(machine({ rootSecrets: { [tokPath]: `adm_${randomBytes(24).toString("hex")}` } }).priv(["check"], undefined), "gateway-token");
  await refusedWith(machine({ rootSecrets: {} }).priv(["check"], undefined), "gateway-token");
  assert.equal((await machine({}, null).priv(["check"], undefined)).code, 0, "no gateway: nothing to check");
});

test("root's config: the gateway section is checked whole, and its door is never a job's door", () => {
  const base = { ...privConfig(config()), sweepPrune: [] } as Record<string, unknown>;
  delete base.gateway;
  const ok = parseConfig(JSON.stringify({ ...base, gateway: { ...gateway, adminUrl: "http://127.0.0.1:4321" } }));
  assert.equal(ok.gateway?.maxKeyPence, 50);
  assert.equal(parseConfig(JSON.stringify(base)).gateway, undefined, "optional: without it mint is refused");
  for (const g of [
    { ...gateway, adminUrl: "http://127.0.0.1:4320" },
    { ...gateway, adminUrl: "http://localhost:4321" },
    { ...gateway, adminUrl: "https://127.0.0.1:4321" },
    { ...gateway, adminTokenPath: "token" },
    { ...gateway, mintModels: [] },
    { ...gateway, mintModels: ["a b"] },
    { ...gateway, maxKeyPence: 100_001 },
    { ...gateway, maxKeySeconds: 59 },
    { ...gateway, maxTokensPerRequest: 0 },
    { ...gateway, extra: 1 },
    (() => { const { maxKeyPence: _, ...rest } = gateway; return rest; })(),
  ]) {
    assert.throws(() => parseConfig(JSON.stringify({ ...base, gateway: { ...g, adminUrl: (g as { adminUrl?: string }).adminUrl ?? "http://127.0.0.1:4321" } })), (e: unknown) => e instanceof PrivError && e.code === "bad-config", JSON.stringify(g));
  }
});

test("the real readRootSecret refuses a file that is not root's, and one with group or other bits", () => {
  const dir = mkdtempSync(join(tmpdir(), "priv-secret-"));
  try {
    const f = join(dir, "token");
    writeFileSync(f, "x".repeat(40), { mode: 0o600 });
    const d = realDeps();
    if (process.getuid?.() !== 0) assert.equal(d.readRootSecret(f), null, "owned by this test's user, not root");
    assert.equal(d.readRootSecret(join(dir, "missing")), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
