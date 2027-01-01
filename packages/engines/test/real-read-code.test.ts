// The company's real program, asked about a project's code and for a change to it, as AGNTI asks it. AGNTI_REAL_PROGRAMS is a
// folder with the program in it; without it, nothing is tried. On a Mac, real-mac.test.ts does the same behind the real walls.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { build } from "../src/ai-door/build.ts";
import { readCode } from "../src/ai-door/read-code.ts";
import { ask, findProgram } from "../src/ai-door/run.ts";
import { TOOLS } from "../src/ai-door/tools.ts";
import { SHOP, here, open, project } from "./ai-build-kit.ts";
import { company, folderOf, sentTo } from "./real-kit.ts";

const folder = process.env.AGNTI_REAL_PROGRAMS ?? "";
// The one that keeps to its files by the words it is started with, and is not behind a wall that was tried first.
const tool = TOOLS.find((t) => t.build?.wall === "ours" && t.systemInArgs)!;
const program = folder === "" ? null : findProgram(tool, [folder]);
const skip = program === null ? "its program is not here" : false;

test("the real program looks in the files, is offered nothing to change them or run a command with, and answers", { skip }, async () => {
  const home = mkdtempSync(join(homedir(), ".agnti-real-")), mine = join(home, "mine.txt"), dir = here();
  writeFileSync(mine, "MINE-ONLY");
  const them = await company((turn, asked) => turn === 0 ? { read: join(folderOf(asked), "price.js") } : turn === 1 ? { read: mine } : { say: "The price stands in `price.js:1`." });
  const it = sentTo(them.at, tool, program!, home, null);
  let said = "", used = 0;
  try {
    const end = await readCode({
      tool, program: it.program, folders: ["/usr/bin", "/bin"], model: it.model, walls: open, system: "Answer from the code.", prompt: "Where is the price?", code: project(dir, { ...SHOP, "CLAUDE.md": "SECRET-RULES", ".claude/settings.json": "{}" }),
      onPiece: (t) => { said += t; }, onTool: () => { used++; }, signal: new AbortController().signal, env: { HOME: home, USER: "nobody" },
    });
    assert.deepEqual(end, { ok: true }, JSON.stringify(end));
    assert.equal(said, "The price stands in `price.js:1`.");
    assert.ok(used >= 2);
    const first = them.seen.find((a) => a.tools.length > 0)!;
    for (const never of ["Bash", "Edit", "Write", "NotebookEdit", "WebFetch", "WebSearch", "Task", "Agent"]) assert.ok(!first.tools.includes(never), `${never} is offered: ${first.tools.join(", ")}`);
    assert.ok(first.tools.includes("Read"));
    assert.match(first.body, /Answer from the code\./);
    assert.ok(first.body.includes("The files in the folder:\\nCLAUDE.md\\npackage.json"), "it is told what is there");
    assert.ok(!first.body.includes("SECRET-RULES"), "what the project tells AI tools is not taken for the owner's words");
    const last = them.seen.at(-1)!;
    assert.match(last.results[0]!, /module\.exports/);
    assert.match(last.results[1]!, /permission/, "and is given nothing from outside the folder");
    assert.ok(!last.body.includes("MINE-ONLY"));
  } finally { them.close(); it.end(); rmSync(home, { recursive: true, force: true, maxRetries: 5 }); rmSync(dir, { recursive: true, force: true }); }
});

test("the real program changes a file as AGNTI asks it to, and the change comes back", { skip }, async () => {
  const them = await company((turn, asked) => turn === 0 ? { read: join(folderOf(asked), "price.js") } : turn === 1 ? { edit: join(folderOf(asked), "price.js"), from: "=> n;", to: "=> n * 2;" } : { say: "Every price is doubled." });
  const home = mkdtempSync(join(homedir(), ".agnti-real-")), it = sentTo(them.at, tool, program!, home, null), dir = here();
  try {
    const end = await build({
      tool, program: it.program, folders: ["/usr/bin", "/bin"], model: it.model, walls: open, ask: "Double the price", earlier: null, code: project(dir, SHOP), start: [], checks: ["node test.js"],
      onStep: () => {}, onTool: () => {}, signal: new AbortController().signal, env: { HOME: home, USER: "nobody" },
    });
    assert.ok(end.ok, JSON.stringify(end));
    assert.deepEqual([end.done.files.map((f) => [f.path, f.text]), end.done.words, end.done.checks.map((c) => c.passed)], [[["price.js", "module.exports = (n) => n * 2;\n"]], "Every price is doubled.", [true]]);
  } finally { them.close(); it.end(); rmSync(home, { recursive: true, force: true, maxRetries: 5 }); rmSync(dir, { recursive: true, force: true }); }
});

for (const refuses of ["limit", "sign-in"] as const) test(`the real program's words are understood: ${refuses}`, { skip }, async () => {
  const them = await company(() => ({ say: "no" }), refuses), home = mkdtempSync(join(homedir(), ".agnti-real-")), it = sentTo(them.at, tool, program!, home, null);
  try {
    const end = await ask({ tool, program: it.program, folders: ["/usr/bin", "/bin"], model: it.model, system: "Answer.", prompt: "Hello?", onPiece: () => {}, env: { HOME: home, USER: "nobody" } });
    assert.equal(end.ok ? "answered" : end.why, refuses === "limit" ? "limit" : "signed-out", JSON.stringify(end));
    if (refuses === "limit") assert.match((end as { said: string }).said, /\(again at \d{4}-/, "and when it opens");
  } finally { them.close(); it.end(); rmSync(home, { recursive: true, force: true, maxRetries: 5 }); }
});
