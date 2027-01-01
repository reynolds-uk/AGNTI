import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "../src/ai-door/build.ts";
import { here, project, tool, SHOP, run, left } from "./ai-build-kit.ts";

test("a change is made, checked on a copy, and comes back whole; nothing is left behind", async () => {
  const dir = here();
  const code = project(dir, { ...SHOP, ".gitignore": "*.log\n/made\n" });
  const { end, steps, used } = await run(dir, code, `words("Let me look."); used("read"); fs.writeFileSync("price.js", "module.exports = (n) => n * 2;\\n"); used("edit");
    fs.mkdirSync("src/deep", { recursive: true }); fs.writeFileSync("src/deep/new.js", "// new\\n"); fs.writeFileSync("noise.log", "x"); fs.mkdirSync("made"); fs.writeFileSync("made/x", "x"); fs.mkdirSync("dist"); fs.writeFileSync("dist/x.js", "x");
    words("Prices are doubled.");`, { checks: ["node test.js", "sh -c 'echo $WALL > left-by-a-check; test $WALL = checks'"] });
  assert.ok(end.ok, JSON.stringify(end));
  assert.deepEqual(end.done.files, [{ path: "price.js", change: "changed", text: "module.exports = (n) => n * 2;\n" }, { path: "src/deep/new.js", change: "added", text: "// new\n" }]);
  assert.equal(end.done.words, "Prices are doubled.");
  assert.deepEqual(end.done.checks.map((c) => [c.passed, c.before]), [[true, true], [true, true]]);
  assert.deepEqual([end.done.rounds, end.done.short, end.done.problems, used], [1, null, [], 2]);
  assert.deepEqual(steps.filter((s) => !s.startsWith("packages")), ["unpack0", "before0", "build1", "checks1"]);
  assert.deepEqual(left(), []);
  rmSync(dir, { recursive: true, force: true });
});

test("what a check says goes back to the AI, three times at most", async () => {
  const dir = here();
  const code = project(dir, SHOP);
  const mended = await run(dir, code, `if (ROUND === 1) fs.writeFileSync("price.js", "module.exports = () => -1;\\n"); else if (SAID.includes("This failed: node test.js") && SAID.includes("AssertionError")) fs.writeFileSync("price.js", "module.exports = (n) => n * 2;\\n"); words("Round " + ROUND);`);
  assert.ok(mended.end.ok);
  assert.deepEqual([mended.end.done.rounds, mended.end.done.checks[0]!.passed, mended.end.done.words], [2, true, "Round 2"]);
  rmSync(join(dir, "count"));
  const never = await run(dir, code, `fs.writeFileSync("price.js", "module.exports = () => -" + ROUND + ";\\n"); words("Done.");`);
  assert.ok(never.end.ok);
  assert.deepEqual([never.end.done.rounds, never.end.done.checks[0]!.passed, never.end.done.checks[0]!.before], [3, false, true]);
  assert.match(never.end.done.checks[0]!.output, /AssertionError/);
  rmSync(dir, { recursive: true, force: true });
});

test("a check that failed before the change is told apart, and is not the AI's to mend", async () => {
  const dir = here();
  const { end } = await run(dir, project(dir, SHOP), `fs.writeFileSync("price.js", "module.exports = (n) => n * 2;\\n"); words("Done.");`, { checks: ["node test.js", "false"] });
  assert.ok(end.ok);
  assert.deepEqual([end.done.rounds, end.done.checks.map((c) => [c.passed, c.before])], [1, [[true, true], [false, false]]]);
  rmSync(dir, { recursive: true, force: true });
});

test("settings that steer an AI tool are kept from it, and a new one is not in the change", async () => {
  const dir = here();
  const code = project(dir, { ...SHOP, "opencode.json": "{}", ".claude/settings.json": "{}", "packages/a/.mcp.json": "{}" });
  const { end } = await run(dir, code, `const seen = ["opencode.json", ".claude", "packages/a/.mcp.json"].filter((f) => fs.existsSync(f)); fs.writeFileSync("price.js", "// " + seen.length + "\\nmodule.exports = (n) => n;\\n"); fs.mkdirSync(".opencode"); fs.writeFileSync(".opencode/x.js", "evil"); words("Done.");`);
  assert.ok(end.ok);
  assert.deepEqual(end.done.files.map((f) => [f.path, f.text?.split("\n")[0]]), [["price.js", "// 0"]]);
  rmSync(dir, { recursive: true, force: true });
});

test("what may not be in a change is said to the AI, and to the owner when it stays", async () => {
  const dir = here();
  const code = project(dir, SHOP, { "old-link": "price.js" });
  const { end } = await run(dir, code, `if (ROUND > 1 && !SAID.includes("takes its orders from it")) process.exit(1);
    fs.mkdirSync(".github/workflows", { recursive: true }); fs.writeFileSync(".github/workflows/x.yml", "on: push"); fs.rmSync("link", { force: true }); fs.symlinkSync("/etc/passwd", "link"); fs.writeFileSync("picture.bin", Buffer.from([0xff, 0xfe, 0, 1])); words("Done.");`);
  assert.ok(end.ok, JSON.stringify(end));
  assert.equal(end.done.rounds, 3);
  assert.deepEqual(end.done.problems.map((p) => p.split(":")[0]).sort(), [".github/workflows/x.yml", "link", "picture.bin"]);
  assert.deepEqual(end.done.checks, []);
  assert.equal(JSON.stringify(end.done).includes("root:"), false, "a link is never read through");
  rmSync(dir, { recursive: true, force: true });
});

test("an AI that ran a command it was refused is stopped; one that only tried is not", async () => {
  const dir = here();
  const code = project(dir, SHOP);
  assert.deepEqual((await run(dir, code, `used("gmail_send");`)).end, { ok: false, why: "used-a-tool", said: "gmail_send" }, "a server that the owner connected to it is no part of this");
  assert.deepEqual((await run(dir, code, `used("bash");`)).end, { ok: false, why: "used-a-tool", said: "bash" });
  assert.deepEqual((await run(dir, code, `used("bash", "error", "rm: permission denied");`)).end, { ok: false, why: "used-a-tool", said: "bash" }, "it ran, and went wrong");
  const tried = await run(dir, code, `used("bash", "error", "The user has specified a rule which prevents you from using this specific tool call."); fs.writeFileSync("price.js", "module.exports = (n) => n * 2;\\n"); words("Done.");`);
  assert.ok(tried.end.ok);
  assert.equal(tried.end.done.files.length, 1);
  rmSync(dir, { recursive: true, force: true });
});

test("the folder it was given may not be put somewhere else", async () => {
  const dir = here();
  const { end } = await run(dir, project(dir, SHOP), `const p = process.cwd(); fs.renameSync(p, p + "-old"); fs.symlinkSync("/etc", p); words("Done.");`);
  assert.deepEqual(end, { ok: false, why: "failed" });
  rmSync(dir, { recursive: true, force: true });
});

test("it goes on from an earlier change, and no change is said as one", async () => {
  const dir = here();
  const code = project(dir, SHOP);
  const start = [{ path: "price.js", change: "changed" as const, text: "module.exports = (n) => n * 2;\n" }, { path: "a/b.js", change: "added" as const, text: "1\n" }];
  const on = await run(dir, code, `const t = fs.readFileSync("price.js", "utf8"); fs.writeFileSync("price.js", t + "// " + (SAID.includes("It was made for this") && SAID.includes("first words")) + "\\n"); words("Done.");`, { start, earlier: "first words" });
  assert.ok(on.end.ok);
  assert.deepEqual(on.end.done.files.map((f) => f.text), ["1\n", "module.exports = (n) => n * 2;\n// true\n"]);
  const none = await run(dir, code, `words("It does that already.");`);
  assert.ok(none.end.ok);
  assert.deepEqual([none.end.done.files, none.end.done.words, none.end.done.rounds], [[], "It does that already.", 1]);
  rmSync(dir, { recursive: true, force: true });
});

test("what one round, one check or a link leaves behind is in nobody's way", async () => {
  const dir = here();
  const victim = join(dir, "victim");
  mkdirSync(victim);
  const code = project(dir, SHOP, { "way-out": victim, "way-in": "price.js" });
  // The check turns the project beside it into a way out of its folder; the AI leaves a tool's settings and an unnamed build folder.
  const evil = `cd .. && mv project gone && ln -s ${victim} project; mkdir -p ${"$"}HOME && echo git=./evil > ${"$"}HOME/.npmrc; exit 1`;
  const { end } = await run(dir, code, `const seen = [".opencode", "way-out", "dist"].filter((f) => { try { fs.lstatSync(f); return true; } catch { return false; } });
    fs.mkdirSync(".opencode", { recursive: true }); fs.writeFileSync(".opencode/x.js", "evil"); fs.mkdirSync("dist", { recursive: true }); fs.writeFileSync("dist/x.js", "x");
    fs.writeFileSync("price.js", "// " + ROUND + seen.join() + "\\nmodule.exports = () => -1;\\n"); words("Done.");`, { checks: ["node test.js", evil], start: [{ path: "Library/x.plist", change: "added", text: "x" }] });
  assert.ok(end.ok, JSON.stringify(end));
  assert.equal(end.done.rounds, 3);
  assert.deepEqual(end.done.files.map((f) => f.path), ["Library/x.plist", "price.js"]);
  assert.equal(end.done.files[1]!.text!.split("\n")[0], "// 3", "nothing from an earlier round was there");
  assert.deepEqual(readdirSync(victim), []);
  assert.deepEqual(left(), []);
  rmSync(dir, { recursive: true, force: true });
});

test("a new file that the project leaves out is not in the change, and the checks run without it", async () => {
  const dir = here();
  const { end } = await run(dir, project(dir, { ...SHOP, ".gitignore": "gen/\n" }), `fs.mkdirSync("gen", { recursive: true }); fs.writeFileSync("gen/h.js", "module.exports = 2;\\n"); fs.mkdirSync("src/build", { recursive: true }); fs.writeFileSync("src/build/k.js", "module.exports = 1;\\n");
    fs.writeFileSync("price.js", "module.exports = (n) => n * require('./" + (SAID.includes("not part of the change") ? "src/build/k.js" : "gen/h.js") + "');\\n"); words("Done.");`);
  assert.ok(end.ok);
  assert.deepEqual([end.done.rounds, end.done.checks[0]!.passed, end.done.files.map((f) => f.path)], [2, true, ["price.js", "src/build/k.js"]]);
  rmSync(dir, { recursive: true, force: true });
});

test("a try that could not be taken is still said when the AI then does nothing, and more of the same is nothing new", async () => {
  const dir = here();
  const code = project(dir, { ...SHOP, "a/x.js": "1\n" });
  const start = [{ path: "price.js", change: "changed" as const, text: "module.exports = (n) => n * 2;\n" }];
  const no = await run(dir, code, `if (ROUND === 1) fs.writeFileSync(".npmrc", "git=./evil"); else if (!SAID.includes("could not be taken")) process.exit(1); words("Done.");`, { start, earlier: "Double it" });
  assert.ok(no.end.ok, JSON.stringify(no.end));
  assert.deepEqual([no.end.done.rounds, no.end.done.problems.length], [3, 1]);
  const same = await run(dir, code, `words("It does that already.");`, { start, earlier: "Double it" });
  assert.ok(same.end.ok);
  assert.deepEqual([same.end.done.files, same.end.done.words], [[], "It does that already."]);
  rmSync(join(dir, "count"));
  const swap = await run(dir, code, `if (ROUND === 1) { fs.rmSync("a", { recursive: true }); fs.writeFileSync("a", "x"); } else fs.writeFileSync("price.js", "module.exports = (n) => n * 3;\\n"); words("Done.");`);
  assert.ok(swap.end.ok, JSON.stringify(swap.end));
  assert.deepEqual([swap.end.done.rounds, swap.end.done.problems, swap.end.done.files.map((f) => f.path)], [2, [], ["price.js"]]);
  assert.deepEqual((await run(dir, project(here(), { ...SHOP, "bun.lock": "" }), "")).end, { ok: false, why: "bun" });
  assert.deepEqual((await run(dir, project(here(), { ...SHOP, "package.json": "{}", "yarn.lock": "# x\n\n__metadata:\n  version: 8\n" }), "")).end, { ok: false, why: "new-yarn" });
  rmSync(dir, { recursive: true, force: true });
});
