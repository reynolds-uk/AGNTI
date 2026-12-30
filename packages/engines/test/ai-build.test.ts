import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { build, ignoredBy, ownChecks, typesCheck } from "../src/ai-door/build.ts";
import type { BuildAsk, BuildEnd } from "../src/ai-door/build.ts";
import { forModel } from "../src/ai-door/model-gate.ts";
import { TOOLS } from "../src/ai-door/tools.ts";
import type { ToolSpec } from "../src/ai-door/tools.ts";
import { answering, closerPrograms, macWalls, tryCloser, wallWords } from "../src/ai-door/walls.ts";
import type { Walls } from "../src/ai-door/walls.ts";
import { changeProblems, pathProblem, readChecks, textProblem } from "../../shared/src/change-rules.ts";

const here = (): string => mkdtempSync(join(tmpdir(), "agnti-buildtest-"));
/** No wall here, but a mark of where one would stand. */
const open: Walls = { files: () => ["/usr/bin/env", "WALL=files"], packages: () => ["/usr/bin/env", "WALL=packages"], checks: () => ["/usr/bin/env", "WALL=checks"] };

function project(dir: string, files: Record<string, string>, links: Record<string, string> = {}): Buffer {
  const top = join(dir, "you-shop-1234567");
  for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(top, path)), { recursive: true }); writeFileSync(join(top, path), text); }
  for (const [path, to] of Object.entries(links)) spawnSync("ln", ["-s", to, join(top, path)]);
  const packed = join(dir, "code.tgz");
  assert.equal(spawnSync("tar", ["-czf", packed, "-C", dir, "you-shop-1234567"]).status, 0);
  return readFileSync(packed);
}

/** A stand-in for a company's tool. `body` is its work; ROUND says how many times it was asked in this test, and SAID what it was told. */
function tool(dir: string, body: string): { tool: ToolSpec; program: string } {
  const program = join(dir, "tool");
  writeFileSync(program, `#!${process.execPath}
const fs = require("node:fs");
const say = (e) => console.log(JSON.stringify(e));
const used = (tool, status = "completed", error) => say({ type: "tool_use", part: { tool, state: { status, error } } });
const words = (text) => say({ type: "text", part: { text } });
const count = ${JSON.stringify(join(dir, "count"))};
const ROUND = (fs.existsSync(count) ? Number(fs.readFileSync(count, "utf8")) : 0) + 1; fs.writeFileSync(count, String(ROUND));
let SAID = ""; process.stdin.on("data", (c) => SAID += c).on("end", () => { ${body} });
`, { mode: 0o755 });
  return { program, tool: TOOLS.find((t) => t.id === "opencode")! };
}

const SHOP = { "package.json": JSON.stringify({ name: "shop", version: "1.0.0", scripts: { test: "node test.js", lint: "true" } }), "price.js": "module.exports = (n) => n;\n", "test.js": "require('node:assert').equal(require('./price.js')(2) > 0, true);\n" };

async function run(dir: string, code: Buffer, body: string, more: Partial<BuildAsk> = {}): Promise<{ end: BuildEnd; steps: string[]; used: number }> {
  const steps: string[] = [];
  let used = 0;
  const end = await build({
    ...tool(dir, body), folders: ["/usr/bin", "/bin"], model: "opencode-go/x", walls: open, ask: "Double the price", earlier: null, code, start: [], checks: ["node test.js"],
    onStep: (s, r) => steps.push(`${s}${r}`), onTool: () => { used++; }, signal: new AbortController().signal, ...more,
  });
  return { end, steps, used };
}
const left = (): string[] => readdirSync(tmpdir()).filter((n) => n.startsWith(`agnti-build-${process.pid}-`));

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

test("a list of exact versions that is behind is no reason to stop, and is not changed on the way", async () => {
  const dir = here();
  // Stands in for the package program: the strict way fails, the other one works and writes the list again.
  writeFileSync(join(dir, "npm.sh"), `shift; echo "$1" >> ${dir}/said; [ "$1" = ci ] && exit 1; echo changed > package-lock.json; exit 0\n`);
  const code = project(dir, { ...SHOP, "package.json": "{}", "package-lock.json": "old\n" });
  const { end } = await run(dir, code, `fs.writeFileSync("price.js", "module.exports = (n) => n * 2;\\n"); words("Done.");`, { walls: { ...open, packages: () => ["/bin/sh", join(dir, "npm.sh")] } });
  assert.ok(end.ok, JSON.stringify(end));
  assert.deepEqual([readFileSync(join(dir, "said"), "utf8"), end.done.files.map((f) => f.path)], ["ci\ninstall\n", ["price.js"]]);
  rmSync(dir, { recursive: true, force: true });
});

test("a project that keeps npm's list beside Bun's is built with npm, and only pnpm is told to stay the one it is", async () => {
  const dir = here();
  writeFileSync(join(dir, "npm.sh"), `shift; echo "$1 $npm_config_manage_package_manager_versions" >> ${dir}/said; exit 0\n`);
  // A pretend pnpm, so that this does not rest on one being here.
  writeFileSync(join(dir, "pnpm"), "#!/bin/sh\n", { mode: 0o755 });
  const on = { folders: [dir, "/usr/bin", "/bin"], walls: { ...open, packages: () => ["/bin/sh", join(dir, "npm.sh")] } };
  for (const [lists, checked] of [[{ "bun.lockb": "x", "package-lock.json": "{}\n" }, ""], [{ "pnpm-lock.yaml": "x\n" }, "false"]] as const) {
    const { end } = await run(dir, project(here(), { ...SHOP, ...lists }), `fs.writeFileSync("price.js", "module.exports = (n) => n * 2;\\n"); words("Done.");`, { ...on, checks: [`test "$npm_config_manage_package_manager_versions" = "${checked}"`] });
    assert.ok(end.ok, JSON.stringify(end));
    assert.equal(end.done.checks[0]!.passed, true);
  }
  assert.equal(readFileSync(join(dir, "said"), "utf8"), "ci \ninstall false\n");
  rmSync(dir, { recursive: true, force: true });
});

test("the check of types that AGNTI adds counts only where it passes on the code as it is, and Next.js's own file is there for it", async () => {
  const dir = here();
  // Stands in for fetching the packages: it puts a pretend TypeScript where npx looks.
  writeFileSync(join(dir, "npm.sh"), `mkdir -p node_modules/.bin; printf '#!/bin/sh\ngrep -q image-types next-env.d.ts && ! grep -q wrong price.js\n' > node_modules/.bin/tsc; chmod +x node_modules/.bin/tsc\n`);
  const next = { "price.js": "ok\n", "tsconfig.json": "{}", "package.json": JSON.stringify({ dependencies: { next: "15" }, devDependencies: { typescript: "5" } }) };
  const more = { checks: null, walls: { ...open, packages: () => ["/bin/sh", join(dir, "npm.sh")] } };
  const good = await run(dir, project(here(), next), `fs.writeFileSync("price.js", ROUND === 1 ? "wrong\\n" : "right\\n"); words("Done.");`, more);
  assert.ok(good.end.ok, JSON.stringify(good.end));
  assert.deepEqual([good.end.done.checks.map((c) => [c.name, c.passed, c.before]), good.end.done.rounds, good.end.done.files.map((f) => f.path)], [[["npx tsc --noEmit", true, true]], 2, ["price.js"]]);
  const bad = await run(dir, project(here(), { ...next, "price.js": "wrong\n" }), `fs.writeFileSync("price.js", "still wrong\\n"); words("Done.");`, more);
  assert.ok(bad.end.ok, JSON.stringify(bad.end));
  assert.deepEqual([bad.end.done.checks, bad.end.done.rounds], [[], 1]);
  // One that the change brings itself is tried as it is.
  const own = await run(dir, project(here(), next), `fs.writeFileSync("next-env.d.ts", "broken\\n"); words("Done.");`, more);
  assert.ok(own.end.ok, JSON.stringify(own.end));
  assert.equal(own.end.done.checks[0]!.passed, false);
  rmSync(dir, { recursive: true, force: true });
});

test("a check that never ended is not run a second time, and a change to too many files says how many", async () => {
  const dir = here();
  const { end } = await run(dir, project(dir, SHOP), `fs.writeFileSync("price.js", "module.exports = (n) => n * 2;\\n"); words("Done.");`, { checks: [`echo x >> ${dir}/ran; sleep 600`], limits: { check: 500 } });
  assert.ok(end.ok, JSON.stringify(end));
  assert.deepEqual([end.done.checks.map((c) => [c.passed, c.before, c.timedOut]), readFileSync(join(dir, "ran"), "utf8")], [[[false, false, true]], "x\n"]);
  const many = await run(dir, project(here(), SHOP), `for (let i = 0; i < 500; i++) fs.writeFileSync("n" + i + ".js", "x"); words("Done.");`, { checks: [] });
  assert.ok(many.end.ok);
  assert.deepEqual([many.end.done.files, many.end.done.problems[0]], [[], "It changes 500 files, and 100 is the most."]);
  rmSync(dir, { recursive: true, force: true });
});

test("a stop ends it at once, and a damaged pack is said", async () => {
  const dir = here();
  const code = project(dir, SHOP);
  const control = new AbortController();
  const { end } = await run(dir, code, `setInterval(() => {}, 1000);`, { signal: control.signal, onStep: (s) => { if (s === "build") setTimeout(() => control.abort(), 100); } });
  assert.deepEqual(end, { ok: false, why: "stopped" });
  assert.deepEqual((await run(dir, Buffer.from("no"), "")).end, { ok: false, why: "code-unreadable" });
  assert.deepEqual(left(), []);
  rmSync(dir, { recursive: true, force: true });
});

test("the mark that keeps a tool from opening a file is taken out of what it wrote", async () => {
  const dir = here();
  const { end } = await run(dir, project(dir, SHOP), `fs.writeFileSync("price.js", "import x from '@\\u2060/x';\\nmodule.exports = (n) => n;\\n"); words("Done.");`, { checks: [] });
  assert.ok(end.ok);
  assert.equal(end.done.files[0]!.text!.includes("'@/x'"), true);
  rmSync(dir, { recursive: true, force: true });
});

test("the checks a project names, the lists it leaves alone, and the owner's own checks", () => {
  assert.deepEqual(ownChecks(JSON.stringify({ scripts: { test: "x", "type-check": "y", dev: "z", lint: "l" } }), "npm run"), ["npm run type-check", "npm run lint", "npm run test"]);
  assert.deepEqual(ownChecks(JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1' } }), "npm run"), []);
  assert.deepEqual(ownChecks("{ broken", "npm run"), []);
  const ts = JSON.stringify({ devDependencies: { typescript: "^5" }, scripts: { lint: "l" } });
  assert.deepEqual([typesCheck(ts, "{}"), typesCheck(ts, '{ "files": [], "references": [] }'), typesCheck(ts, null), typesCheck("{}", "{}"), typesCheck(ts.replace("lint", "typecheck"), "{}")], ["npx tsc --noEmit", "npx tsc -b --noEmit", null, null, null]);
  const skip = ignoredBy("# words\n*.log\n/top\nout/\na/**/z\n!keep.log\n.env*\n");
  assert.deepEqual(["x.log", "a/x.log", "top", "a/top", "a/out/x", "a/b/c/z", "a/z", ".env.mine", "log", "keep.js"].map(skip), [true, true, true, false, true, true, true, true, false, false]);
  const again = ignoredBy("*.gen.ts\n!src/api.gen.ts\nbuild/\n");
  assert.deepEqual(["a.gen.ts", "src/api.gen.ts", "build"].map(again), [true, false, true]);
  const slow = ignoredBy("*a*a*a*a*a*a*b\n");
  assert.equal(slow("a".repeat(5_000)), false, "no pattern can make it think for long");
  assert.deepEqual(readChecks([" npm test ", "", "npm test"]), ["npm test"]);
  assert.equal(typeof readChecks(["a\nb"]), "string");
  assert.equal(typeof readChecks("npm test"), "string");
});

test("the rules for a change", () => {
  for (const p of ["src/a.ts", "Read me (old).md", "app/[id]/page.tsx", "a/@types/x.d.ts", "é.md"]) assert.equal(pathProblem(p), null, p);
  for (const p of ["../x", "/x", "a//b", "a/./b", ".git/config", "A/.GIT/x", ".github/workflows/a.yml", "node_modules/x", ".husky/pre-commit", "x\u202ey", "a\\b", ".Claude/settings.json", "x/opencode.json", ".gitattributes", "a/.npmrc", ".yarnrc.yml", "a\nb", "", "pay\u00adwall.ts", "config\u034f.ts", "utils.ts\u{e0041}", ".hu\u017fky/pre-commit", ".cur\u017for/rules"]) assert.notEqual(pathProblem(p), null, JSON.stringify(p));
  assert.equal(textProblem("plain\ttext\r\n", null), null);
  for (const t of ["a\u0000b", "a\u202eb", "a\u200bb", "a\u{e0041}b", "// ok\revil()", "a\u3164b", "a\ufe0fb", "a\ufeffb"]) assert.notEqual(textProblem(t, null), null);
  for (const t of ["\ufeffstart", "\u2764\ufe0f \u{1f468}\u200d\u{1f4bb} 1\ufe0f\u20e3", "a\r\nb"]) assert.equal(textProblem(t, null), null, JSON.stringify(t));
  assert.equal(textProblem("a\u200bb", "was\u200b"), null, "one that was there is the owner's own");
  const accent = (form: "NFC" | "NFD"): string => "caf\u00e9.ts".normalize(form);
  assert.match(changeProblems([{ path: accent("NFC"), change: "added", text: "" }], () => null, [accent("NFD")])[0]!, /take the place of/);
  assert.match(changeProblems([{ path: "readme.md", change: "added", text: "" }], () => null, ["README.md"])[0]!, /take the place of/);
  assert.deepEqual(changeProblems([{ path: accent("NFD"), change: "changed", text: "x" }], () => "", [accent("NFD")]), []);
  assert.equal(changeProblems([{ path: "A.md", change: "added", text: "" }, { path: "a.md", change: "added", text: "" }], () => null).length, 1);
});

test("the wall's words: nothing written outside, no network for the checks, nothing private read", async (t) => {
  const HOME = ["", "Users", "sam"].join("/");
  const o = { root: "/private/tmp/j", keeps: [], home: HOME, closed: [HOME + "/.agnti"], programs: ["/opt/homebrew/bin"], more: ["(deny lsopen)"] };
  const checks = wallWords({ ...o, network: false });
  const at = (w: string, s: string): number => { const i = w.indexOf(s); assert.notEqual(i, -1, s); return i; };
  assert.ok(at(checks, "(deny network*)") > at(checks, "(allow default)"));
  assert.ok(at(checks, '(allow file-write* (subpath "/private/tmp/j")') > at(checks, "(deny file-write*)"));
  assert.ok(at(checks, `(deny file-read* file-write* (subpath "${HOME}/.agnti"))`) > at(checks, "(allow file-read-data"), "what is closed is closed last");
  assert.ok(checks.includes('(deny file-read-data (subpath "/Users")') && checks.includes("(deny lsopen)") && checks.includes('(literal "/bin/launchctl")') && checks.includes('"/usr/bin/security"'));
  const files = wallWords({ ...o, keeps: [HOME + "/.claude.json"], network: true });
  assert.ok(!files.includes("(deny network*)") && files.includes(`(regex #"^${HOME}/\\.claude\\.json\\.")`));
  assert.throws(() => wallWords({ ...o, root: '/tmp/a"b', network: true }));
  // Where they do not hold, nothing is built, and the app says why. That is no fault in the code.
  const listener = await answering();
  t.diagnostic(`the walls on this computer: ${macWalls({ closed: [], programs: [dirname(process.execPath)], answers: listener.port }).why ?? "they hold"}`);
  listener.server.close();
  const service = wallWords({ ...o, home: "/private/var/agnti-ai", network: false });
  assert.ok(service.includes('(deny file-read-data (subpath "/private/var/agnti-ai"))'));
});

test("a closer wall of a tool's own is relied on only when it held on real files", async () => {
  const dir = here();
  const home = join(dir, "home"), closed = join(dir, "closed");
  mkdirSync(home);
  writeFileSync(closed, "password");
  const codex = TOOLS.find((t) => t.id === "chatgpt")!;
  // A stand-in that has the wall it is told of, but for the one hole named in a file beside it.
  const program = join(dir, "codex");
  writeFileSync(program, `#!${process.execPath}
const fs = require("node:fs"), a = process.argv.slice(2), at = a.indexOf("--"), hole = fs.readFileSync(${JSON.stringify(join(dir, "hole"))}, "utf8");
if (hole === "old" || !a.includes("--permissions-profile")) { console.error("unexpected argument"); process.exit(2); }
const folder0 = a[a.indexOf("-C") + 1]; const c = a.slice(at + 1), last = c.at(-1), folder = a[a.indexOf("-C") + 1];
if (hole === "falls over" && fs.existsSync(folder0 + "/a")) process.exit(3);
if (c[0] === "/bin/sh") { if (last === folder || (hole === "write" && last.endsWith("/out"))) process.exit(require("node:child_process").spawnSync(c[0], c.slice(1)).status); }
if (hole === "read" || (hole === "sign-in" && last.endsWith("opencode/auth.json"))) process.exit(0);
if (!c[0].endsWith("/knock")) process.exit(1);
process.exit(hole === "net" ? 0 : 1);
`, { mode: 0o755 });
  const knock = join(dir, "knock");
  writeFileSync(knock, `#!${process.execPath}\nrequire("node:net").connect(+process.argv.at(-1), "127.0.0.1").on("connect", () => process.exit(0)).on("error", () => process.exit(1));\n`, { mode: 0o755 });
  mkdirSync(join(home, ".local/share/opencode"), { recursive: true });
  writeFileSync(join(home, ".local/share/opencode/auth.json"), "{}");
  const say = async (hole: string): Promise<string | null> => { writeFileSync(join(dir, "hole"), hole); return await tryCloser(codex, program, ["/usr/bin", "/bin"], ["/opt/x y"], [closed], home, knock); };
  assert.equal(await say("none"), null);
  assert.match((await say("old"))!, /could not be put up/);
  assert.match((await say("write"))!, /written outside/);
  assert.match((await say("read"))!, /your files be read/);
  assert.match((await say("sign-in"))!, /your files be read/, "also a sign-in of another tool, deep in a folder that holds programs");
  assert.match((await say("falls over"))!, /could not be tried/, "a tool that stops working is not a wall");
  assert.match((await say("net"))!, /network be reached/);
  assert.deepEqual(readdirSync(home), [".local"], "nothing is left in the home folder");
  const words = codex.build!.words({ model: null, system: "", closer: ["/opt/x y"] });
  assert.equal(words.includes("--sandbox"), false, "the older setting would put the closer wall aside");
  assert.ok(words.some((w) => w.includes('":minimal"="read"') && w.includes('"/opt/x y"="read"') && w.includes('":workspace_roots"={"."="write"}')));
  assert.ok(codex.build!.words({ model: null, system: "" }).includes("workspace-write"));
  for (const w of [words, codex.ask({ model: null, system: "", pictures: [] })]) assert.ok(w.includes("features.apps=false"), "the owner's connected apps are out of reach");
  assert.ok(codex.build!.never.includes("mcp_tool_call"));
  assert.equal(closerPrograms(join(homedir(), ".local/bin/node")).some((p) => p.endsWith("/.local")), false);
  rmSync(dir, { recursive: true, force: true });
});

test("every tool that builds keeps the project's own settings and the owner's words out of its command", () => {
  for (const t of TOOLS.filter((x) => x.build !== undefined)) {
    const words = t.build!.words({ model: "m", system: "SYSTEM" });
    assert.ok(words.includes("m"), t.id);
    assert.equal(words.some((w) => /danger|bypass|yolo|dangerously/i.test(w)), false, t.id);
    if (t.build!.wall === "ours") assert.ok(t.build!.never.length > 0, t.id);
  }
});

test("one that builds with a model on this computer is kept there: a home of its own, and nothing but questions to that one model", async () => {
  const got: string[] = [];
  const model = createServer((req, res) => { let b = ""; req.on("data", (c) => { b += c; }).on("end", () => { got.push(`${req.method} ${req.url} ${b}`.trim()); res.end('{"said":"yes"}'); }); });
  await new Promise<void>((ok) => { model.listen(0, "127.0.0.1", ok); });
  const listed = TOOLS.find((t) => t.here !== undefined)!, port = (model.address() as { port: number }).port;
  const goose: ToolSpec = { ...listed, here: { ...listed.here!, port } };
  const dir = here(), program = join(dir, "tool");
  writeFileSync(program, `#!${process.execPath}
const say = (e) => console.log(JSON.stringify(e)), fs = require("node:fs"), host = process.env.OLLAMA_HOST;
let said = ""; process.stdin.on("data", (c) => said += c).on("end", async () => {
  const ask = async (method, path, body) => { try { return (await fetch(host + path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })).status; } catch { return 0; } };
  const went = [await ask("POST", "/v1/chat/completions", { model: "a-model:4b", messages: [] }), await ask("GET", "/api/tags"), await ask("POST", "/v1/chat/completions", { model: "big:cloud" }), await ask("POST", "/api/chat", { model: "a-model:4b", name: "big:cloud" }),
    await ask("POST", "/api/pull", { model: "a-model:4b" }), await ask("DELETE", "/api/delete", { model: "a-model:4b" }), await ask("POST", "/api/chat?x=1", { model: "a-model:4b" })];
  fs.writeFileSync("price.js", "// " + [process.env.WALL, process.env.GOOSE_PROVIDER, went.join(), fs.readdirSync(process.env.HOME).length, process.env.XDG_CONFIG_HOME.startsWith(process.env.HOME), process.env.GOOSE_PATH_ROOT.startsWith(process.env.HOME), process.argv.slice(2).join(" ")].join(" | ") + "\\nmodule.exports = (n) => n * 2;\\n");
  console.log("starting session");
  say({ type: "message", message: { id: "a", role: "assistant", content: [{ type: "text", text: "Let me look." }, { type: "toolRequest", id: "1", toolCall: { status: "success", value: { name: "developer__text_editor", arguments: {} } } }] } });
  say({ type: "message", message: { id: null, role: "user", content: [{ type: "toolResponse", id: "1", toolResult: { status: "success", value: [] } }] } });
  say({ type: "message", message: { id: "b", role: "assistant", content: [{ type: "text", text: "The price is" }] } });
  say({ type: "message", message: { id: "b", role: "assistant", content: [{ type: "text", text: " doubled." }] } });
  say({ type: "complete", total_tokens: 12 });
});
`, { mode: 0o755 });
  const asked: [string[], number][] = [];
  const walls: Walls = { ...open, alone: (_root, keeps, at) => { asked.push([keeps, at]); return ["/usr/bin/env", "WALL=alone"]; } };
  try {
    const end = await build({ tool: goose, program, folders: ["/usr/bin", "/bin"], model: "a-model:4b", walls, ask: "Double the price", earlier: null, code: project(dir, SHOP), start: [], checks: ["node test.js"], onStep: () => {}, onTool: () => {}, signal: new AbortController().signal });
    assert.ok(end.ok, JSON.stringify(end));
    assert.equal(end.done.words, "The price is doubled.");
    assert.deepEqual(asked[0]![0], [], "nothing of the owner's own folders");
    assert.notEqual(asked[0]![1], port, "the wall opens the gate's port, and not the model server's");
    const text = end.done.files.find((f) => f.path === "price.js")!.text!;
    assert.match(text, /^\/\/ alone \| ollama \| 200,200,403,403,403,403,403 \| 0 \| true \| true \| run .*--no-profile .*--provider ollama --with-builtin developer --model a-model:4b/);
    assert.deepEqual(got, ['POST /v1/chat/completions {"model":"a-model:4b","messages":[]}', "GET /api/tags"]);
    assert.deepEqual(end.done.checks.map((c) => c.passed), [true]);
    await assert.rejects(fetch(`http://127.0.0.1:${asked[0]![1]}/api/tags`), "the gate is gone with the build");
  } finally { model.close(); }
});

test("a question can't name another model in another spelling, and holds only what is known", () => {
  const through = (v: unknown): string | null => forModel(Buffer.from(typeof v === "string" ? v : JSON.stringify(v)), "mine:4b");
  assert.equal(through({ model: "mine:4b", Model: "big:cloud" }), null);
  assert.equal(through({ MODEL: "mine:4b", NAME: "big:cloud" }), null);
  assert.equal(through('{"model":"big:cloud","model":"mine:4b","from":"x","stream":true}'), '{"model":"mine:4b","stream":true}');
  for (const bad of ["", "[]", "null", { messages: [] }]) assert.equal(through(bad), null);
});

test("the words of that wall let one port of this computer be reached, and nothing else", () => {
  const words = wallWords({ root: "/w", keeps: [], home: "/h", closed: [], programs: [], network: false, port: 11434 });
  assert.match(words, /\(deny network\*\)\n\(allow network-outbound \(remote ip "localhost:11434"\)\)/);
  assert.doesNotMatch(wallWords({ root: "/w", keeps: [], home: "/h", closed: [], programs: [], network: false }), /allow network/);
});
