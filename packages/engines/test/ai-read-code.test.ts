// A question about a project's code: what the AI is given, what is let through of what it says, and that nothing it does is kept.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { filesIn, readCode, withoutAsides } from "../src/ai-door/read-code.ts";
import type { ReadAsk } from "../src/ai-door/read-code.ts";
import { TOOLS, onItsOwn } from "../src/ai-door/tools.ts";
import { SHOP, here, left, open, project, tool } from "./ai-build-kit.ts";

async function ask(dir: string, code: Buffer, body: string, more: Partial<ReadAsk> = {}) {
  let said = "", used = 0;
  const end = await readCode({
    ...tool(dir, body), folders: ["/usr/bin", "/bin"], model: "opencode-go/x", walls: open, system: "SYSTEM", prompt: "What is a price?", code,
    onPiece: (t) => { said += t; }, onTool: () => { used++; }, signal: new AbortController().signal, ...more,
  });
  return { end, said, used };
}

test("it looks around in a copy, answers in words, and the copy goes with whatever was done to it", async () => {
  const dir = here();
  const code = project(dir, { ...SHOP, "opencode.json": "{}", "src/deep.js": "x" }, { "way-out": "/etc/passwd" });
  const r = await ask(dir, code, `
    words("Let me look at it."); used("read");
    fs.writeFileSync("price.js", "changed");
    words(JSON.stringify([fs.readdirSync(".").sort(), process.env.WALL, SAID, JSON.parse(process.env.OPENCODE_CONFIG_CONTENT).permission]));`);
  assert.deepEqual(r.end, { ok: true });
  assert.equal(r.used, 1);
  const [files, wall, said, may] = JSON.parse(r.said) as [string[], string, string, Record<string, string>];
  assert.deepEqual(files, ["package.json", "price.js", "src", "test.js"], "no settings of an AI tool, and no way out");
  assert.deepEqual([wall, said], ["files", "SYSTEM\n\nThe files in the folder:\npackage.json\nprice.js\ntest.js\nsrc/deep.js\n\nWhat is a price?"]);
  assert.deepEqual([may["*"], may.read, may.edit, may.bash], ["deny", "allow", undefined, undefined]);
  assert.deepEqual(left(), []);
  rmSync(dir, { recursive: true, force: true });
});

test("what it says on the way to looking something up is left out, and a long answer comes as it is written", () => {
  const got: string[] = [];
  const w = withoutAsides((t) => got.push(t));
  w.piece("I will look "); w.piece("at the basket."); w.tool();
  w.piece("x".repeat(500));
  assert.equal(got.length, 1, "long enough to be the answer");
  w.piece("more"); w.tool(); w.piece(" The end."); w.end();
  assert.deepEqual(got.slice(1), ["more", "\n\nThe end."]);
});

test("one that runs a command, says nothing, takes too much or is stopped gives no answer, and damaged code is said", async () => {
  const dir = here(), code = project(dir, SHOP);
  assert.equal(((await ask(dir, code, `used("bash");`)).end as { why: string }).why, "used-a-tool");
  assert.equal(((await ask(dir, code, `words("Let me see."); used("read");`)).end as { why: string }).why, "empty");
  assert.deepEqual((await ask(dir, Buffer.from("no"), "")).end, { ok: false, why: "code-unreadable" });
  const control = new AbortController();
  setTimeout(() => control.abort(), 300);
  assert.equal(((await ask(dir, code, `setInterval(() => {}, 1000);`, { signal: control.signal })).end as { why: string }).why, "stopped");
  const goose = TOOLS.find((t) => t.here !== undefined)!;
  assert.deepEqual((await ask(dir, code, "", { tool: goose })).end, { ok: false, why: "cannot-read-code" });
  assert.deepEqual(left(), []);
  rmSync(dir, { recursive: true, force: true });
});

test("no tool that keeps to its files is given a way to change one, or to run a command, for a question", () => {
  for (const t of TOOLS.filter((x) => x.build?.wall === "ours")) {
    const reads = t.build!.reads, given = JSON.stringify([reads?.words({ model: null, system: "" }), reads?.env]);
    assert.ok(reads !== undefined, t.id);
    assert.doesNotMatch(given, /acceptEdits|Write|"Edit|\\"edit\\"|Bash|\\"bash\\":\\"allow|\\"\*\\":\\"allow/, t.id);
  }
  // The switch that gives a run a server of its own goes with a question too.
  const own = onItsOwn(TOOLS.find((t) => t.ownServer !== undefined)!);
  assert.equal(own.build!.reads!.words({ model: null, system: "" }).at(-1), own.ownServer!.with);
});

test("of a large project the files nearest the top are named, and it says how many there are", () => {
  const dir = here();
  mkdirSync(join(dir, "deep"));
  mkdirSync(join(dir, "node_modules"));
  writeFileSync(join(dir, "node_modules", "x.js"), "");
  for (let i = 0; i < 600; i++) writeFileSync(join(dir, "deep", `${"n".repeat(60)}${i}.js`), "");
  writeFileSync(join(dir, "z.js"), "");
  const list = filesIn(dir);
  assert.match(list, /^The files in the folder, \d+ of 601:\nz\.js\n/);
  assert.ok(list.length < 21_000);
  assert.doesNotMatch(list, /node_modules/);
  rmSync(dir, { recursive: true, force: true });
});
