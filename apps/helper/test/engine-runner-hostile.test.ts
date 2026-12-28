// What an engine says in a step is masked before it leaves the machine, and a stop that was not verified is never called stopped.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { connect } from "node:net";
import { startHelperApi } from "../src/api.ts";
import type { JobRunner } from "../src/api.ts";
import { engineRunner } from "../src/engine-runner.ts";
import { UserPool } from "../src/pool.ts";
import { LAUNCHABLE } from "../../../packages/engines/src/launch.ts";
import { config, fakeMac, manifest } from "./fake-mac.ts";

const KEY = `agk_${"Ab3_-xYz".repeat(5)}abc`;
const SHA = "b".repeat(64);
const MODEL = "local/small-model";
// A stand-in engine: it names a tool after a key, asks for one of an endless kind, then never answers.
const ENGINE = (kind: number) => `
const say = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\\n");
require("readline").createInterface({ input: process.stdin }).on("line", (l) => {
  const m = JSON.parse(l);
  if (m.method === "initialize") say({ id: m.id, result: { protocolVersion: 1 } });
  if (m.method === "session/new") say({ id: m.id, result: { sessionId: "s" } });
  if (m.method === "session/prompt") {
    say({ method: "session/update", params: { sessionId: "s", update: { sessionUpdate: "tool_call", title: "using ${KEY}" } } });
    say({ id: "p", method: "session/request_permission", params: { sessionId: "s", toolCall: { title: "${KEY}", kind: "k".repeat(${kind}) }, options: [] } });
  }
}).on("close", () => process.exit(0));`;

function runner(over: Parameters<typeof fakeMac>[0], engine = ENGINE(5000)) {
  const helper = config({ stopWithinMs: 300 });
  const gateway = { adminUrl: "http://127.0.0.1:9", adminTokenPath: "/etc/x", mintModels: [MODEL], maxKeyPence: 0, maxKeySeconds: 7200, maxTokensPerRequest: 1000 };
  const http = async (method: string) => method === "POST"
    ? { status: 201, text: JSON.stringify({ id: "k_0123456789ab", token: KEY }) }
    : { status: 200, text: JSON.stringify({ closed: true, spent: 0, requests: 0, overshoots: 0 }) };
  const fake = fakeMac({ rootSecrets: { "/etc/x": "a".repeat(30) }, http, ...over }, { readOnly: ["/opt/engine"], gateway }, helper);
  const bin = "/opt/engine/engine";
  return engineRunner({
    config: helper,
    engine: { engine: { adapter: LAUNCHABLE[0], bin, version: "1.63.0", sha256: SHA, readOnly: ["/opt/engine"] }, models: [MODEL], maxTokensPerRequest: 1000, renewWithinSeconds: 600 },
    sys: { ...fake.sys, sha256: (p: string) => (p === bin ? SHA : fake.sys.sha256(p)) },
    pool: new UserPool(helper.jobUsers),
    startEngine: () => spawn(process.execPath, ["-e", engine], { stdio: ["pipe", "pipe", "pipe"] }),
    fileInfo: () => ({ uid: 0, mode: 0o100755, isFile: true }),
    graceMs: 500,
  });
}
const job = manifest({ engine: { adapter: LAUNCHABLE[0], version: "1.63.0" }, environment: { network: "gateway", timeLimitSeconds: 30 }, budget: { currency: "GBP", limitMinor: 0 } }) as never;
const FILES = [{ name: "a.md", text: "The roof was repaired in May." }];

async function stopIt(r: ReturnType<typeof runner>) {
  const steps: string[] = [];
  const refused = new Promise<void>((ok) => { const t = setInterval(() => { if (steps.some((s) => s.startsWith("refused"))) { clearInterval(t); ok(); } }, 20); });
  const done = r.start(job, "q?", (l) => steps.push(l), FILES);
  await refused;
  const stop = await r.stop("research-0001").then(() => "ok", (e: Error) => e.message);
  return { steps, stop, result: await done };
}

test("the job's key is in no step, and a step is never long", { timeout: 20_000 }, async () => {
  const t = await stopIt(runner({}));
  assert.ok(t.steps.includes("using agk_***"), t.steps.join(" | "));
  assert.ok(!t.steps.join("\n").includes(KEY));
  assert.ok(t.steps.every((s) => s.length <= 300));
  assert.equal(t.stop, "ok", "a verified stop still answers as before");
});

test("a stop that left something behind is an error to whoever asked for it", { timeout: 20_000 }, async () => {
  const t = await stopIt(runner({ filesOutside: { 601: ["/private/tmp/left-behind"], 602: ["/private/tmp/left-behind"] } }));
  assert.match(t.stop, /^the stop was not verified: file: 1/);
  assert.equal(t.result.verdict, "failed");
});

test("an address that cannot be read is answered 400, before any token, and the door stays up", { timeout: 20_000 }, async () => {
  const log = console.log;
  console.log = () => {};
  const token = "t".repeat(24);
  const idle: JobRunner = { start: () => new Promise(() => {}), stop: async () => {} };
  const api = await startHelperApi({ host: "127.0.0.1", port: 0, tokenHash: createHash("sha256").update(token).digest(), runner: idle });
  try {
    const first = await new Promise<string>((ok) => {
      const s = connect(Number(new URL(api.url).port), "127.0.0.1", () => s.write("GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n"));
      s.once("data", (b) => { ok(b.toString("latin1").split("\r\n")[0]); s.destroy(); });
    });
    assert.equal(first, "HTTP/1.1 400 Bad Request");
    const auth = { authorization: `Bearer ${token}` };
    assert.equal((await fetch(`${api.url}/v1/jobs/%zz`, { headers: auth })).status, 400);
    assert.equal((await fetch(`${api.url}/v1/jobs/none`, { headers: auth })).status, 404);
  } finally {
    await api.close();
    console.log = log;
  }
});

test("a very long word from the engine does not hold the helper up", { timeout: 20_000 }, async () => {
  let longest = 0;
  let last = Date.now();
  const beat = setInterval(() => { longest = Math.max(longest, Date.now() - last); last = Date.now(); }, 20);
  try {
    const t = await stopIt(runner({}, ENGINE(200_000)));
    assert.equal(t.stop, "ok");
  } finally {
    clearInterval(beat);
  }
  assert.ok(longest < 3000, `nothing else ran for ${longest} ms`);
});

test("an engine that shuts its input fails its own job, and the helper stays up", { timeout: 20_000 }, async () => {
  const deaf = `
const say = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\\n");
require("readline").createInterface({ input: process.stdin }).on("line", (l) => {
  const m = JSON.parse(l);
  if (m.method === "initialize") say({ id: m.id, result: { protocolVersion: 1 } });
  if (m.method === "session/new") { say({ id: m.id, result: { sessionId: "s" } }); require("fs").closeSync(0); setTimeout(() => process.exit(0), 3000); }
});`;
  const r = runner({}, deaf);
  const steps: string[] = [];
  const done = r.start(job, "q?", (l) => steps.push(l), FILES);
  while (!steps.includes("the engine started")) await new Promise((ok) => setTimeout(ok, 20));
  await new Promise((ok) => setTimeout(ok, 500));
  await r.stop("research-0001");
  assert.equal((await done).verdict, "failed");
});
