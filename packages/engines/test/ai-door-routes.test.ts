// The door asks Routes one question, passes on what can be read, and puts it on the computer only when asked to.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startDoor } from "../src/ai-door/door.ts";
import { ROUTES, askRoutes } from "../src/ai-door/routes.ts";
import { toolEnv } from "../src/ai-door/run.ts";
import { TOOLS } from "../src/ai-door/tools.ts";
import { readRoutes } from "../../shared/src/routes-now.ts";
import { DoorClient } from "../../../apps/server/src/ais/door-client.ts";

const NOW = { routes_now: 1, at: new Date().toISOString(), answer: "", job: {}, anyone: false, workers: [{ program: "codex", name: "Codex", plan: "openai-chatgpt", can: "no", why: "", allowed: "yes", signed_in: "yes", company_says: "no", left: 0.02, window: "5 hours" }], note: "" };
/** As its installer leaves it: a link in the folder of programs to a file for Node. */
function put(folder: string, body: string): void {
  const file = join(folder, "routes-cli.mjs");
  writeFileSync(file, `#!/usr/bin/env node\n${body}`);
  chmodSync(file, 0o755);
  symlinkSync(file, join(folder, "routes"));
}
const around = { wall: [], signal: new AbortController().signal };

async function door(folder: string, more: Partial<Parameters<typeof startDoor>[0]> = {}) {
  const words = "w".repeat(40), path = join(folder, "password");
  writeFileSync(path, words, { mode: 0o600 });
  const d = await startDoor({ token: words, tools: [], folders: [folder], ...more });
  return { d, client: new DoorClient({ AGNTI_AI_DOOR_URL: `http://127.0.0.1:${d.port}`, AGNTI_AI_DOOR_TOKEN_PATH: path }) };
}

test("it is asked about work that nobody watches, and its answer counts though it ends with 3", async () => {
  const folder = mkdtempSync(join(tmpdir(), "agnti-routes-"));
  put(folder, `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(join(folder, "seen"))}, JSON.stringify({ argv: process.argv.slice(2), listen: process.env.ROUTES_LISTEN, tell: process.env.ROUTES_TELL, key: process.env.ANTHROPIC_API_KEY ?? null }));
process.stderr.write("a word of its own {\\n"); console.log(${JSON.stringify(JSON.stringify(NOW))}); process.exitCode = 3;`);
  process.env.ANTHROPIC_API_KEY = "not-passed-on";
  try {
    const said = await askRoutes([folder], around);
    assert.deepEqual(readRoutes(said.now)?.plans, [{ program: "codex", plan: "openai-chatgpt", left: 0.02, window: "5 hours", resets: null, says: "no", until: null }]);
  } finally { delete process.env.ANTHROPIC_API_KEY; }
  assert.deepEqual(JSON.parse(readFileSync(join(folder, "seen"), "utf8")), { argv: ["now", "--json", "--alone"], listen: "off", tell: "off", key: null });
});

test("without Routes, or with words that are no answer, there is nothing", async () => {
  const empty = mkdtempSync(join(tmpdir(), "agnti-routes-"));
  assert.deepEqual(await askRoutes([empty], around), { now: null, why: "it is not on this computer" });
  for (const [body, why] of [
    ["console.log('hello')", "it ended with 0 and said nothing"], ["console.log('{\"routes_now\":9}')", "its answer could not be read"], ["process.exit(1)", "it ended with 1 and said nothing"],
    ["process.stderr.write('\\n'); throw new Error('no such place')", "it said: Error: no such place"], ["console.error('Routes needs Node.js 22.18 or later'); process.exit(1)", "it said: Routes needs Node.js 22.18 or later"],
    ["console.error('Error: me@example.com sk-abcdefghijklmnopqrstuvwxyz was refused'); process.exit(1)", "it said: Error: (an email address) (left out) was refused"],
  ] as const) {
    const folder = mkdtempSync(join(tmpdir(), "agnti-routes-"));
    put(folder, body);
    assert.deepEqual(await askRoutes([folder], around), { now: null, why }, body);
  }
  const slow = mkdtempSync(join(tmpdir(), "agnti-routes-"));
  put(slow, "setTimeout(() => {}, 60_000)");
  assert.deepEqual(await askRoutes([slow], { ...around, ms: 1_000 }), { now: null, why: "it did not finish within 1 seconds" });
});

test("through the door: whether it is there, what it says, and its installer when pressed", async () => {
  const folder = mkdtempSync(join(tmpdir(), "agnti-routes-"));
  let installs = 0;
  const { d, client } = await door(folder, { installs: async (tool) => { installs++; assert.equal(tool, ROUTES); put(folder, `console.log(${JSON.stringify(JSON.stringify(NOW))})`); return null; } });
  try {
    assert.deepEqual(await client.routes(true), { installed: false, installing: false, installWrong: null, now: null, nowWrong: null });
    assert.equal(installs, 0);
    assert.equal((await client.installRoutes()).ok, true);
    for (let i = 0; i < 100 && (await client.routes(false))?.installed !== true; i++) await new Promise((ok) => { setTimeout(ok, 20); });
    assert.equal((await client.routes(false))?.now, null, "only looking whether it is there does not ask it");
    assert.equal((await client.routes(true))?.now?.plans[0]?.says, "no");
    assert.equal(installs, 1);
    const list = await client.look();
    assert.deepEqual(list, { state: "open", tools: [] }, "it is no AI, and is not in their list");
  } finally { await d.close(); }
});

test("a program that AGNTI starts is told to leave Routes out of it", () => {
  for (const tool of TOOLS) assert.equal(toolEnv(tool, ["/bin"], "/tmp", {}).ROUTES_LISTEN, "off");
});
