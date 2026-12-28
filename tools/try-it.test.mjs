// Tests for the one-command trial with an invented record.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { startTryIt, WEB_DIST } from "./try-it.mjs";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const TOOL = fileURLToPath(new URL("./try-it.mjs", import.meta.url));

async function signIn(url, code) {
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code }),
  });
  assert.equal(response.status, 200);
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

test("the trial starts on 127.0.0.1 with the sample pack, a sign-in code and no model", async () => {
  const inherited = process.env.AGNTI_MODEL;
  process.env.AGNTI_MODEL = "inherited-model-should-not-be-used";
  let running = null;
  try {
    running = await startTryIt();
    assert.match(running.url, /^http:\/\/127\.0\.0\.1:\d+$/);
    assert.ok(running.dataDir.startsWith(tmpdir()));
    assert.equal(running.madeCode, true);
    assert.equal(running.code, readFileSync(join(running.dataDir, "sign-in-code.txt"), "utf8").trim());
    assert.ok(running.code.length > 0);

    const health = await fetch(`${running.url}/api/health`);
    assert.equal(health.status, 200);
    assert.equal((await health.json()).ok, true);

    const cookie = await signIn(running.url, running.code);

    const packsResponse = await fetch(`${running.url}/api/packs`, { headers: { cookie } });
    assert.equal(packsResponse.status, 200);
    const { packs } = await packsResponse.json();
    assert.deepEqual(
      packs.map((pack) => ({ name: pack.name, files: pack.files, items: pack.items })),
      [{ name: "Sample garden project", files: 2, items: 6 }],
    );

    const searchResponse = await fetch(`${running.url}/api/search?q=cedar`, { headers: { cookie } });
    assert.equal(searchResponse.status, 200);
    const { hits } = await searchResponse.json();
    assert.ok(hits.some((hit) => hit.item.text.includes("cedar cladding")));

    const chatResponse = await fetch(`${running.url}/api/chat`, { headers: { cookie } });
    assert.equal(chatResponse.status, 200);
    assert.deepEqual(await chatResponse.json(), { on: false, reason: "Chat is not set up on this machine yet." });

    const dir = running.dataDir;
    await running.stop();
    assert.equal(existsSync(dir), false);
    await running.stop();
  } finally {
    if (running) await running.stop();
    if (inherited === undefined) delete process.env.AGNTI_MODEL;
    else process.env.AGNTI_MODEL = inherited;
  }
});

test("a model on another machine is refused before any folder is made", async () => {
  await assert.rejects(
    () => startTryIt({ model: "some-model", modelUrl: "http://example.test:11434" }),
    /this machine/,
  );
  await assert.rejects(
    () => startTryIt({ model: "some-model" }),
    /both --model-url and --model/,
  );
});

test("the command asks for the web build when it is missing", { skip: existsSync(WEB_DIST) }, () => {
  const isolated = mkdtempSync(join(tmpdir(), "agnti-try-it-tmp-"));
  try {
    const result = spawnSync(process.execPath, [TOOL], {
      encoding: "utf8",
      env: { ...process.env, TMPDIR: isolated },
      timeout: 30_000,
    });
    if (result.error?.code === "ETIMEDOUT" || result.signal === "SIGTERM") {
      throw new Error("the try-it command timed out after 30000 ms");
    }
    if (result.error) throw result.error;
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stdout + result.stderr, /Run npm run build:web first/);
    assert.deepEqual(readdirSync(isolated), []);
  } finally {
    rmSync(isolated, { recursive: true, force: true });
  }
});
