import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { build, ignoredBy, ownChecks, typesCheck } from "../src/ai-door/build.ts";
import { forModel } from "../src/ai-door/model-gate.ts";
import { ownPlace, toolEnv } from "../src/ai-door/run.ts";
import { TOOLS } from "../src/ai-door/tools.ts";
import type { ToolSpec } from "../src/ai-door/tools.ts";
import { answering, closerPrograms, macWalls, tryCloser, wallWords } from "../src/ai-door/walls.ts";
import type { Walls } from "../src/ai-door/walls.ts";
import { changeProblems, pathProblem, readChecks, textProblem } from "../../shared/src/change-rules.ts";
import { here, open, project, tool, SHOP, run, left } from "./ai-build-kit.ts";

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
  const steers = wallWords({ ...o, keeps: [HOME + "/.claude", HOME + "/.config/opencode"], network: true });
  for (const p of [".claude/settings.json", ".claude/hooks", ".config/opencode/opencode.json", ".config/opencode/plugins"]) assert.ok(at(steers, `(subpath "${HOME}/${p}")`) > at(steers, "(allow file-write*"), p);
  assert.ok(steers.includes(`(deny file-write* (subpath "${HOME}/.claude/settings.json")`) && !files.includes("settings.json"));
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
if (last === "--version") process.exit(hole === "itself" ? 71 : 0);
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
  assert.match((await say("itself"))!, /a part of its own program/, "it starts itself once more inside, to read the project's own words to it");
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
    // Fault: while OpenCode changed code it could use any tool that was not named, a server that the owner had connected to it among them.
    const rules = t.build!.env.OPENCODE_CONFIG_CONTENT;
    if (rules !== undefined) assert.deepEqual([JSON.parse(rules).permission["*"], JSON.parse(rules).permission.edit, JSON.parse(rules).permission.bash], ["deny", "allow", undefined]);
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

test("a wall of a tool's own opens the place where the tool itself is, and nothing that stands beside it", () => {
  const home = realpathSync(here());
  const put = (path: string): string => { mkdirSync(dirname(join(home, path)), { recursive: true }); writeFileSync(join(home, path), "x"); return join(home, path); };
  const link = (path: string, to: string): string => { mkdirSync(dirname(join(home, path)), { recursive: true }); symlinkSync(to, join(home, path)); return join(home, path); };
  try {
    const own = put(".tool/packages/1/bin/tool");
    put(".tool/auth.json");
    assert.deepEqual(ownPlace(link(".local/bin/tool", own), home), [dirname(own)], "the folder that is its own, wherever its name stands");
    const alone = put(".local/bin/other");
    assert.deepEqual(ownPlace(alone, home), [alone], "not a folder with the owner's other programs");
    const beside = put(".tool/tool");
    assert.deepEqual(ownPlace(beside, home), [beside], "nor one that holds its sign-in");
    assert.deepEqual(ownPlace(put("lib/node_modules/@maker/tool/bin/tool.js"), home), [join(home, "lib/node_modules/@maker")]);
    assert.deepEqual(ownPlace(put("lib/node_modules/tool/cli.js"), home), [join(home, "lib/node_modules/tool")]);
    assert.deepEqual(ownPlace(join(home, "gone"), home), []);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("a tool that keeps temporary files in a place of its own choosing is told to keep them in the run's folder", () => {
  const told = TOOLS.filter((t) => t.tmpName !== undefined);
  assert.ok(told.length > 0);
  for (const t of told) assert.equal(toolEnv(t, ["/bin"], "/the/run", { [t.tmpName!]: "/elsewhere" })[t.tmpName!], "/the/run");
});
