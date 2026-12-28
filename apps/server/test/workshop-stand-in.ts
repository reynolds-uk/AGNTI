// A stand-in Workshop for the Record's tests: the helper's real door and its real engine runner, on loopback.
// Real: the door (apps/helper/src/api.ts), the engine runner, the gateway with the key it mints, the ACP
// session, the launch command run by /bin/sh as built, and the judge.
// Stand-in: macOS and sudo (the helper's own fake-mac, which runs agnti-priv's checks), the engine
// (packages/engines/test/fake-launched-engine.mjs) and the model server behind the gateway.
// The sandbox itself is not here: only the Workshop machine can prove that part.
// The cap on every key is 0 pence and the model is priced at 0, as on a Workshop with a local model only.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startGateway, checkPrices } from "../../gateway/src/index.ts";
import { startHelperApi } from "../../helper/src/api.ts";
import { engineRunner } from "../../helper/src/engine-runner.ts";
import type { EngineConfig } from "../../helper/src/engine-config.ts";
import { UserPool } from "../../helper/src/pool.ts";
import { parseEnv } from "../../helper/priv/env-file.ts";
import { config, fakeMac } from "../../helper/test/fake-mac.ts";
import { LAUNCHABLE } from "../../../packages/engines/src/launch.ts";

export const WORKSHOP_MODEL = "local/small-model";
export const WORKSHOP_ADAPTER = LAUNCHABLE[0];
export const WORKSHOP_ENGINE_VERSION = "1.63.0";

export interface StandInWorkshop {
  /** The helper door's address on loopback. */
  url: string;
  /** The link token the door expects. Made at run time; never a real secret. */
  token: string;
  /** The stand-in model: what it answers next, how often it was asked, and every prompt it was given. */
  model: { answer: string; calls: number; prompts: string[] };
  /** Every body the door was sent on POST /v1/jobs, as the runner saw it. */
  started: { manifest: unknown; question: string; files: unknown }[];
  /** Every command the stand-in machine was asked to run (sudo and agnti-priv's own). */
  calls: () => string[][];
  /** How many gateway keys were minted. */
  minted: () => number;
  close(): Promise<void>;
}

export async function openWorkshop(o: { maxKeyPence?: number; renewWithinSeconds?: number } = {}): Promise<StandInWorkshop> {
  const tmp = mkdtempSync(join(tmpdir(), "agnti-stand-in-"));
  const engineDir = join(tmp, "engine");
  mkdirSync(engineDir);
  const fakeEngine = fileURLToPath(new URL("../../../packages/engines/test/fake-launched-engine.mjs", import.meta.url));
  // Hashed and checked, never run: the launch line's last words are swapped for the stand-in engine below.
  writeFileSync(join(engineDir, "engine"), "stand-in engine: hashed, never run\n", { mode: 0o644 });
  const engineSha = createHash("sha256").update(readFileSync(join(engineDir, "engine"))).digest("hex");

  const model = { answer: "", calls: 0, prompts: [] as string[] };
  const upstream = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      model.calls++;
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { messages?: { content?: string }[] };
        model.prompts.push(String(body.messages?.[0]?.content ?? ""));
      } catch { model.prompts.push(""); }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: model.answer } }], usage: { prompt_tokens: 100, completion_tokens: 50 } }));
    });
  });
  await new Promise<void>((r) => upstream.listen(0, "127.0.0.1", () => r()));
  const upstreamPort = (upstream.address() as AddressInfo).port;

  const adminTok = `adm_${randomBytes(24).toString("hex")}`;
  const gw = await startGateway({
    prices: checkPrices({ [WORKSHOP_MODEL]: { inPerMillion: 0, outPerMillion: 0 } }),
    upstream: { baseUrl: `http://127.0.0.1:${upstreamPort}` },
    adminToken: adminTok,
    port: 0,
    adminPort: 0,
    log: () => {},
  });
  const gwPort = Number(new URL(gw.url).port);

  const engine: EngineConfig = {
    engine: { adapter: WORKSHOP_ADAPTER, bin: join(engineDir, "engine"), version: WORKSHOP_ENGINE_VERSION, sha256: engineSha, readOnly: [engineDir] },
    models: [WORKSHOP_MODEL],
    maxTokensPerRequest: 1000,
    renewWithinSeconds: o.renewWithinSeconds ?? 600,
  };
  const helper = config({ doors: { gatewayPort: gwPort, searchPort: 8888 } });
  const tokPath = "/etc/agnti-priv/gateway-admin";
  const gateway = { adminUrl: gw.adminUrl, adminTokenPath: tokPath, mintModels: [WORKSHOP_MODEL], maxKeyPence: o.maxKeyPence ?? 0, maxKeySeconds: 7200, maxTokensPerRequest: 1000 };
  let minted = 0;
  const http = async (method: string, url: string, headers: Record<string, string>, body: string | undefined, timeoutMs: number) => {
    const res = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(timeoutMs) });
    const text = await res.text();
    if (method === "POST" && res.status === 201) minted++;
    return { status: res.status, text };
  };
  const fake = fakeMac({ rootSecrets: { [tokPath]: adminTok }, http }, { readOnly: [engineDir], gateway }, helper);
  const children: ChildProcess[] = [];
  // Stands in for sudo and agnti-priv's run, as the helper's own engine runner test does.
  const startEngine = (_cmd: string, args: string[]): ChildProcess => {
    const jobId = args[4];
    const envPath = [...fake.envFiles.keys()].find((p) => p.includes(`/${jobId}/`));
    const vars = envPath ? parseEnv(fake.envFiles.get(envPath)!) : {};
    void fake.priv(args.slice(2), undefined);
    const argv = args.slice(args.indexOf("--") + 1);
    const tail = ` exec '${engine.engine.bin}' 'acp'`;
    assert.ok(argv[2]?.endsWith(tail), "the launch line ends by starting the engine");
    argv[2] = `${argv[2].slice(0, -tail.length)} exec '${process.execPath}' '${fakeEngine}'`;
    const child = spawn(argv[0], argv.slice(1), { env: { ...vars, PATH: "/usr/bin:/bin" }, stdio: ["pipe", "pipe", "pipe"] });
    children.push(child);
    return child;
  };
  const sys = { ...fake.sys, sha256: (p: string) => (p === engine.engine.bin ? engineSha : fake.sys.sha256(p)) };
  const real = engineRunner({
    config: helper,
    engine,
    sys,
    pool: new UserPool(helper.jobUsers),
    startEngine,
    graceMs: 3000,
    fileInfo: (p) => (p === engine.engine.bin ? { uid: 0, mode: 0o100755, isFile: true } : null),
    watchdogMs: 50,
  });
  const started: StandInWorkshop["started"] = [];
  const runner: typeof real = {
    ...real,
    start(manifest, question, onStep, files) {
      started.push({ manifest, question, files });
      return real.start(manifest, question, onStep, files);
    },
  };

  const token = `agk_${randomBytes(24).toString("hex")}`;
  const api = await startHelperApi({ host: "127.0.0.1", port: 0, tokenHash: createHash("sha256").update(token).digest(), runner });
  return {
    url: api.url,
    token,
    model,
    started,
    calls: () => fake.calls,
    minted: () => minted,
    async close() {
      for (const child of children) { try { child.kill("SIGKILL"); } catch { /* already gone */ } }
      await api.close();
      await gw.close();
      await new Promise<void>((r) => upstream.close(() => r()));
      rmSync(tmp, { recursive: true, force: true });
    },
  };
}

/** An answer in the engine's exact shape that quotes each given file once, word for word. */
export function goodAnswerFor(files: { name: string; quote: string }[], answer = "Here is what the notes say."): string {
  return JSON.stringify({
    resultVersion: 1,
    answer,
    claims: files.map((f, i) => ({ text: `The note ${f.name} says so.`, sources: [i + 1] })),
    sources: files.map((f, i) => ({ n: i + 1, url: `file:${f.name}`, title: f.name, retrievedAt: "2026-12-28T12:00:00Z", quote: f.quote })),
  });
}
