import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/http/server.ts";
import { fromHere, setupLine } from "../src/setup-line.ts";

test("the line for Terminal names the folder this copy is in, short where it is below home", () => {
  const home = mkdtempSync(join(tmpdir(), "agnti-home-"));
  try {
    assert.equal(setupLine(home, home), null, "without a set-up there is nothing to say");
    writeFileSync(join(home, "setup"), "");
    assert.equal(setupLine(home, home), "~/setup");
    assert.equal(setupLine(home, "/elsewhere"), join(home, "setup"));
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("only a browser on this computer is told, and not one whose request was passed on", () => {
  const ask = (host: string, from = "127.0.0.1", more: Record<string, string> = {}) => fromHere({ headers: { host, ...more }, socket: { remoteAddress: from } });
  assert.deepEqual([ask("localhost:4317"), ask("127.0.0.1:4317", "::ffff:127.0.0.1"), ask("[::1]:4317", "::1")], [true, true, true]);
  assert.deepEqual([ask("agnti.example"), ask("localhost:4317", "192.0.2.1"), ask("127.0.0.1:4317", "127.0.0.1", { "x-forwarded-for": "192.0.2.1" }), ask("localhost.example:4317")], [false, false, false, false]);
});

test("the sign-in page gets the line, and says nothing of it once somebody is signed in", async () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-line-"));
  const s = await startServer({ dataDir: dir, port: 0, setupLine: "~/agnti/setup" });
  try {
    assert.equal((await (await fetch(`${s.url}/api/session`)).json() as { setup?: string }).setup, "~/agnti/setup");
    assert.equal((await (await fetch(`${s.url}/api/session`, { headers: { "X-Forwarded-For": "192.0.2.1" } })).json() as { setup?: string }).setup, undefined);
  } finally { await s.close(); rmSync(dir, { recursive: true, force: true }); }
});
