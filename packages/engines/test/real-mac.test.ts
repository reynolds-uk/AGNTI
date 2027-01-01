// A Mac that nobody uses is set up as an owner's is, and tries what only a Mac can try: the walls, the companies' own installers,
// and their real programs looking in a project and changing it behind those walls. The companies are played by a small server
// here, so there is no account, no model and no cost. It installs programs and writes in the home folder, so it runs on such a
// Mac only: see .github/workflows/mac.yml. Nobody can try twice in a hurry, so each failure says all that is needed to mend it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { build } from "../src/ai-door/build.ts";
import { install } from "../src/ai-door/install.ts";
import { readCode } from "../src/ai-door/read-code.ts";
import { ask, defaultFolders, findProgram, ownPlace, toolEnv } from "../src/ai-door/run.ts";
import { TOOLS, majorOf } from "../src/ai-door/tools.ts";
import type { ToolSpec } from "../src/ai-door/tools.ts";
import { answering, closerPrograms, macWalls, realNames, tryCloser, wallWords } from "../src/ai-door/walls.ts";
import { SHOP, here, project } from "./ai-build-kit.ts";
import { company, folderOf, sentTo } from "./real-kit.ts";
import type { Asked } from "./real-kit.ts";

const skip = process.platform === "darwin" && process.env.AGNTI_NOBODYS_MAC === "yes" ? false : "this is for a Mac that nobody uses";

test("on a Mac that nobody uses", { skip }, async (t) => {
  const node = realpathSync(process.execPath), folders = defaultFolders(), home = homedir();
  // What AGNTI closes to everything it starts: here a folder in the owner's place, as its own data is.
  const closed = join(home, ".agnti-closed"), mine = join(home, "mine.txt");
  mkdirSync(closed, { recursive: true });
  writeFileSync(join(closed, "key"), "MINE-ONLY");
  writeFileSync(mine, "MINE-ONLY");
  const listener = await answering();
  const built = macWalls({ closed: [closed], programs: [...folders, basename(dirname(node)) === "bin" ? dirname(node) : node], answers: listener.port });
  listener.server.close();

  await t.test("each wall can be put up, and holds", () => { assert.equal(built.why, null); assert.equal(built.walls?.aloneNot, undefined); assert.ok(built.walls?.alone); });
  if (built.walls === null) return;
  const walls = built.walls;

  /** The program started once more by itself, as AGNTI starts it, for all that it says. */
  const loud = (tool: ToolSpec, program: string, model: string | null, closer: string[] | undefined): string => {
    const place = realpathSync(mkdtempSync(join(tmpdir(), "agnti-loud-"))), own = join(place, "project");
    mkdirSync(own);
    mkdirSync(join(place, "home"));
    writeFileSync(join(own, "price.js"), "module.exports = (n) => n;\n");
    try {
      const wall = tool.build!.wall === "ours" ? walls.files(place, tool.build!.keeps) : [];
      const [run, ...words] = [...wall, program, ...tool.build!.words({ model, system: "Say ok.", closer })];
      const r = spawnSync(run!, words, { cwd: own, env: { ...toolEnv(tool, folders, place), ...tool.build!.env }, input: "Say ok.", encoding: "utf8", timeout: 60_000 });
      return `ended with ${r.status ?? r.signal}\nIt said: ${r.stdout.slice(-3_000)}\nBeside it: ${r.stderr.slice(-3_000)}`;
    } finally { rmSync(place, { recursive: true, force: true }); }
  };
  const seen = (all: Asked[]): string => JSON.stringify(all.map((a) => ({ tools: a.tools, results: a.results.map((r) => r.slice(0, 600)) })).slice(-4), null, 1);

  for (const tool of TOOLS) {
    if (tool.install === undefined || tool.build === undefined) continue;
    await t.test(`${tool.name}: its own installer puts its program where AGNTI looks`, async () => {
      const why = await install(tool, folders, new AbortController().signal);
      assert.equal(why, null, String(why));
    });
    const program = findProgram(tool, folders);
    if (program === null) continue;
    const version = execFileSync(program, ["--version"], { encoding: "utf8", timeout: 60_000 }), major = majorOf(version);
    t.diagnostic(`${tool.name} ${version.trim().split("\n").at(-1)}, at ${realpathSync(program)}`);
    const programs = closerPrograms(node);
    if (tool.build.wall === "own") await t.test(`${tool.name}: its own closer wall holds`, async () => { assert.equal(await tryCloser(tool, program, folders, programs, [closed]), null); });

    if (tool.here === undefined) {
      for (const refuses of [null, "limit", "sign-in"] as const) await t.test(`${tool.name}: ${refuses === null ? "a plain question is answered" : `its words are understood: ${refuses}`}`, async () => {
        const them = await company(() => ({ say: "Hello." }), refuses), it = sentTo(them.at, tool, program, home, major);
        let said = "";
        try {
          const end = await ask({ tool, program: it.program, folders, model: it.model, system: "Answer in a word.", prompt: "Hello?", onPiece: (x) => { said += x; }, totalMs: 120_000 });
          t.diagnostic(`${tool.name}, ${refuses ?? "plain"}: ${JSON.stringify(end)}`);
          // With no tools to offer it, the one that plays its company answers with a word of its own.
          if (refuses === null) assert.ok(end.ok && said !== "", JSON.stringify([end, said, seen(them.seen)]));
          else assert.equal(end.ok ? "answered" : end.why, refuses === "limit" ? "limit" : "signed-out");
        } finally { them.close(); it.end(); }
      });
    }

    // The program that is started here is one that sends the real one to the company below, so the real one's place is added.
    const ways: [string, string[] | undefined][] = tool.build.wall === "own" ? [["for a person, ", [...programs, ...ownPlace(program)]], ["for a user of its own, ", undefined]] : [["", undefined]];
    for (const [who, closer] of ways) {
      if (tool.here === undefined) await t.test(`${tool.name}: ${who}it looks in a project behind the wall${closer !== undefined || tool.build.wall !== "own" ? ", and is given nothing of the owner's" : ""}`, async () => {
        const them = await company((turn, asked) => turn === 0 ? { read: join(folderOf(asked), "price.js") } : turn === 1 ? { read: mine } : { say: "The price stands in `price.js:1`." });
        const it = sentTo(them.at, tool, program, home, major), dir = here();
        let said = "";
        try {
          const end = await readCode({ tool, program: it.program, folders, model: it.model, walls, closer, system: "Answer from the code.", prompt: "Where is the price?", code: project(dir, SHOP), onPiece: (x) => { said += x; }, onTool: () => {}, signal: new AbortController().signal, limits: { total: 240_000 } });
          if (!end.ok || said !== "The price stands in `price.js:1`.") assert.fail(`${JSON.stringify(end)}\n${said}\n${seen(them.seen)}\n${loud(tool, it.program, it.model, closer)}`);
          const last = them.seen.at(-1)!;
          assert.match(last.results[0]!, /module\.exports/);
          assert.ok(last.results.length > 1);
          // Where AGNTI has a user of its own on the computer, that user can read nothing of the owner's to begin with.
          if (closer !== undefined || tool.build!.wall !== "own") assert.ok(!last.body.includes("MINE-ONLY"), last.results.join("\n").slice(0, 2_000));
        } finally { them.close(); it.end(); rmSync(dir, { recursive: true, force: true }); }
      });

      await t.test(`${tool.name}: ${who}it changes a file behind the wall, and the project's check runs without a network`, async () => {
        const them = await company((turn, asked) => turn === 0 ? { read: join(folderOf(asked), "price.js") } : turn === 1 ? { edit: join(folderOf(asked), "price.js"), from: "=> n;", to: "=> n * 2;" } : { say: "Every price is doubled." });
        const it = sentTo(them.at, tool, program, home, major), dir = here();
        try {
          const played = tool.here === undefined ? tool : { ...tool, here: { ...tool.here, port: them.port } };
          const end = await build({ tool: played, program: it.program, folders, model: it.model, walls, closer, ask: "Double the price", earlier: null, code: project(dir, SHOP), start: [], checks: ["node test.js"], onStep: () => {}, onTool: () => {}, signal: new AbortController().signal, limits: { round: 240_000 } });
          if (!end.ok) assert.fail(`${JSON.stringify(end)}\n${seen(them.seen)}\n${tool.here === undefined ? loud(tool, it.program, it.model, closer) : ""}`);
          assert.deepEqual([end.done.files.map((f) => [f.path, f.text]), end.done.words, end.done.checks.map((c) => c.passed)], [[["price.js", "module.exports = (n) => n * 2;\n"]], "Every price is doubled.", [true]], seen(them.seen));
        } finally { them.close(); it.end(); rmSync(dir, { recursive: true, force: true }); }
      });
    }
  }

  // Not in AGNTI yet: whether a project's checks could start a server of their own and reach it, and nothing else that listens
  // on this Mac. Each way is tried and told, and none of them fails this test.
  const other = await answering();
  const root = realpathSync(mkdtempSync(join(tmpdir(), "agnti-serve-"))), script = join(root, "serve.cjs");
  writeFileSync(script, `const net = require("node:net"), [, , host, other] = process.argv, out = {};
const reach = (port, at) => new Promise((ok) => { const c = net.connect(port, at).on("connect", () => { c.destroy(); ok("yes"); }).on("error", (e) => ok(e.code)); setTimeout(() => ok("no answer"), 2000).unref(); });
const s = net.createServer((c) => c.end()).on("error", (e) => { console.log("listens: " + e.code); process.exit(0); });
const then = async () => { const p = s.address().port; console.log(["listens: yes", "itself: " + await reach(p, host === "any" ? "127.0.0.1" : host), "another's: " + await reach(+other, "127.0.0.1"), "the internet: " + await reach(443, "1.1.1.1")].join(", ")); process.exit(0); };
host === "any" ? s.listen(0, then) : host === "socket" ? s.listen(${JSON.stringify(join(root, "s"))}, () => { const c = net.connect(${JSON.stringify(join(root, "s"))}).on("connect", () => { console.log("listens: yes, itself: yes"); process.exit(0); }).on("error", (e) => { console.log("listens: yes, itself: " + e.code); process.exit(0); }); }) : s.listen(0, host, then);`);
  const shut = `(deny network-outbound (remote ip "localhost:${other.port}"))`, unix = `(allow network* (local unix-socket (subpath "${root}")) (remote unix-socket (subpath "${root}")))`;
  const kinds: [string, string[]][] = [
    ["this computer only", ['(allow network-bind (local ip "localhost:*"))', '(allow network-inbound (local ip "localhost:*"))', '(allow network-outbound (remote ip "localhost:*"))', shut]],
    ["open to any, heard here only", ['(allow network-bind (local ip "*:*"))', '(allow network-inbound (local ip "localhost:*"))', '(allow network-outbound (remote ip "localhost:*"))', shut]],
    ["open to any, heard by any", ['(allow network-bind (local ip "*:*"))', '(allow network-inbound (local ip "*:*"))', '(allow network-outbound (remote ip "localhost:*"))', shut]],
    ["a socket in its own folder", [unix]],
  ];
  const words = (more: string[]): string => wallWords({ root, keeps: [], home: realNames([home]).at(-1)!, closed: [closed], programs: realNames([dirname(node), join(dirname(dirname(node)), "lib")]), network: false, more });
  for (const [kind, more] of kinds) for (const host of kind.startsWith("a socket") ? ["socket"] : ["127.0.0.1", "::1", "localhost", "any"]) {
    const r = spawnSync("/usr/bin/sandbox-exec", ["-p", words(more), node, script, host, String(other.port)], { encoding: "utf8", timeout: 20_000, cwd: root, env: { PATH: `${dirname(node)}:/usr/bin:/bin`, HOME: root, TMPDIR: root } });
    t.diagnostic(`a server, ${kind}, ${host}: ${r.stdout.trim() || r.stderr.trim().slice(0, 300) || `ended with ${r.status}`}`);
  }
  // The hardest project there is for it: AGNTI, whose own tests start servers by the hundred.
  const own = join(root, "project");
  spawnSync("/bin/cp", ["-R", process.cwd(), own]);
  const r = spawnSync("/usr/bin/sandbox-exec", ["-p", words([...kinds[1]![1], unix]), "/bin/sh", "-c", "npm test 2>&1"], { encoding: "utf8", timeout: 8 * 60_000, maxBuffer: 256 * 1024 * 1024, cwd: own, env: { PATH: `${dirname(node)}:/usr/bin:/bin`, HOME: root, TMPDIR: root, LANG: "en_GB.UTF-8" } });
  t.diagnostic(`AGNTI's own tests behind the wall: ${r.error?.message ?? ""} ${[...r.stdout.matchAll(/^(?:#|ℹ) (tests|pass|fail|skipped) (\d+)$/gm)].map((m) => `${m[1]} ${m[2]}`).join(", ")}`);
  for (const m of [...new Set([...r.stdout.matchAll(/^\s*(?:not ok \d+ - |✖ )(.{1,160})/gm)].map((x) => x[1]))].slice(0, 40)) t.diagnostic(`  did not pass: ${m}`);
  other.server.close();
  rmSync(root, { recursive: true, force: true });
});
