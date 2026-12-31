// A Mac that nobody uses is set up as an owner's is, and tries what only a Mac can try: the walls, the companies' own installers,
// and their real programs looking in a project and changing it behind those walls. The companies are played by a small server
// here, so there is no account, no model and no cost. It installs programs and writes in the home folder, so it runs on such a
// Mac only: see .github/workflows/mac.yml.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { build } from "../src/ai-door/build.ts";
import { install } from "../src/ai-door/install.ts";
import { readCode } from "../src/ai-door/read-code.ts";
import { defaultFolders, findProgram } from "../src/ai-door/run.ts";
import { TOOLS, majorOf } from "../src/ai-door/tools.ts";
import { answering, closerPrograms, macWalls, tryCloser } from "../src/ai-door/walls.ts";
import { SHOP, here, project } from "./ai-build-kit.ts";
import { company, folderOf, sentTo } from "./real-kit.ts";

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

  for (const tool of TOOLS) {
    if (tool.install === undefined || tool.build === undefined || tool.here !== undefined) continue;
    await t.test(`${tool.name}: its own installer puts its program where AGNTI looks`, async () => {
      const why = await install(tool, folders, new AbortController().signal);
      assert.equal(why, null, String(why));
    });
    const program = findProgram(tool, folders);
    if (program === null) continue;
    const major = majorOf(execFileSync(program, ["--version"], { encoding: "utf8", timeout: 60_000 }));
    t.diagnostic(`${tool.name} ${execFileSync(program, ["--version"], { encoding: "utf8", timeout: 60_000 }).trim().split("\n").at(-1)}`);
    const programs = closerPrograms(node);
    if (tool.build.wall === "own") await t.test(`${tool.name}: its own wall holds`, async () => { assert.equal(await tryCloser(tool, program, folders, programs, [closed]), null); });
    const closer = tool.build.wall === "own" ? programs : undefined;

    await t.test(`${tool.name}: it looks in a project behind the wall, and is given nothing of the owner's`, async () => {
      const them = await company((turn, asked) => turn === 0 ? { read: join(folderOf(asked), "price.js") } : turn === 1 ? { read: mine } : { say: "The price stands in `price.js:1`." });
      const it = sentTo(them.at, tool, program, home, major), dir = here();
      let said = "";
      try {
        const end = await readCode({ tool, program: it.program, folders, model: it.model, walls, closer, system: "Answer from the code.", prompt: "Where is the price?", code: project(dir, SHOP), onPiece: (x) => { said += x; }, onTool: () => {}, signal: new AbortController().signal, limits: { total: 240_000 } });
        assert.deepEqual([end, said], [{ ok: true }, "The price stands in `price.js:1`."], JSON.stringify([end, them.seen.map((a) => [a.tools, a.results])]).slice(0, 4_000));
        const last = them.seen.at(-1)!;
        assert.match(last.results[0]!, /module\.exports/);
        assert.ok(last.results.length > 1 && !last.body.includes("MINE-ONLY"), last.results.join("\n").slice(0, 2_000));
      } finally { them.close(); it.end(); rmSync(dir, { recursive: true, force: true }); }
    });

    await t.test(`${tool.name}: it changes a file behind the wall, and the project's check runs without a network`, async () => {
      const them = await company((turn, asked) => turn === 0 ? { read: join(folderOf(asked), "price.js") } : turn === 1 ? { edit: join(folderOf(asked), "price.js"), from: "=> n;", to: "=> n * 2;" } : { say: "Every price is doubled." });
      const it = sentTo(them.at, tool, program, home, major), dir = here();
      try {
        const end = await build({ tool, program: it.program, folders, model: it.model, walls, closer, ask: "Double the price", earlier: null, code: project(dir, SHOP), start: [], checks: ["node test.js"], onStep: () => {}, onTool: () => {}, signal: new AbortController().signal });
        assert.ok(end.ok, JSON.stringify([end, them.seen.map((a) => [a.tools, a.results])]).slice(0, 4_000));
        assert.deepEqual([end.done.files.map((f) => [f.path, f.text]), end.done.words, end.done.checks.map((c) => c.passed)], [[["price.js", "module.exports = (n) => n * 2;\n"]], "Every price is doubled.", [true]]);
      } finally { them.close(); it.end(); rmSync(dir, { recursive: true, force: true }); }
    });
  }

  await t.test("a check that asks for the network does not get it", async () => {
    const tool = TOOLS.find((x) => x.build?.wall === "ours" && x.systemInArgs)!, program = findProgram(tool, folders);
    if (program === null) return;
    const net = await answering(), dir = here();
    const them = await company((turn, asked) => turn === 0 ? { read: join(folderOf(asked), "price.js") } : turn === 1 ? { edit: join(folderOf(asked), "price.js"), from: "=> n;", to: "=> n * 2;" } : { say: "Done." });
    const it = sentTo(them.at, tool, program, home, null);
    try {
      const asks = `require("node:net").connect(${net.port}, "127.0.0.1").on("connect", () => process.exit(0)).on("error", () => process.exit(1));`;
      const end = await build({ tool, program: it.program, folders, model: it.model, walls, ask: "Double the price", earlier: null, code: project(dir, { ...SHOP, "net.js": asks }), start: [], checks: ["node net.js"], onStep: () => {}, onTool: () => {}, signal: new AbortController().signal });
      assert.ok(end.ok, JSON.stringify(end));
      assert.equal(end.done.checks[0]!.passed, false);
    } finally { net.server.close(); them.close(); it.end(); rmSync(dir, { recursive: true, force: true }); }
  });
});
