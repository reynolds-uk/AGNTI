// A made-up project, and a stand-in for an AI that builds, for the tests of building.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { build } from "../src/ai-door/build.ts";
import type { BuildAsk, BuildEnd } from "../src/ai-door/build.ts";
import { TOOLS } from "../src/ai-door/tools.ts";
import type { ToolSpec } from "../src/ai-door/tools.ts";
import type { Walls } from "../src/ai-door/walls.ts";

export const here = (): string => mkdtempSync(join(tmpdir(), "agnti-buildtest-"));
/** No wall here, but a mark of where one would stand. */
export const open: Walls = { files: () => ["/usr/bin/env", "WALL=files"], packages: () => ["/usr/bin/env", "WALL=packages"], checks: () => ["/usr/bin/env", "WALL=checks"] };

export function project(dir: string, files: Record<string, string>, links: Record<string, string> = {}): Buffer {
  const top = join(dir, "you-shop-1234567");
  for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(top, path)), { recursive: true }); writeFileSync(join(top, path), text); }
  for (const [path, to] of Object.entries(links)) spawnSync("ln", ["-s", to, join(top, path)]);
  const packed = join(dir, "code.tgz");
  assert.equal(spawnSync("tar", ["-czf", packed, "-C", dir, "you-shop-1234567"]).status, 0);
  return readFileSync(packed);
}

/** A stand-in for a company's tool. `body` is its work; ROUND says how many times it was asked in this test, and SAID what it was told. */
export function tool(dir: string, body: string): { tool: ToolSpec; program: string } {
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

export const SHOP = { "package.json": JSON.stringify({ name: "shop", version: "1.0.0", scripts: { test: "node test.js", lint: "true" } }), "price.js": "module.exports = (n) => n;\n", "test.js": "require('node:assert').equal(require('./price.js')(2) > 0, true);\n" };

export async function run(dir: string, code: Buffer, body: string, more: Partial<BuildAsk> = {}): Promise<{ end: BuildEnd; steps: string[]; used: number }> {
  const steps: string[] = [];
  let used = 0;
  const end = await build({
    ...tool(dir, body), folders: ["/usr/bin", "/bin"], model: "opencode-go/x", walls: open, ask: "Double the price", earlier: null, code, start: [], checks: ["node test.js"],
    onStep: (s, r) => steps.push(`${s}${r}`), onTool: () => { used++; }, signal: new AbortController().signal, ...more,
  });
  return { end, steps, used };
}
export const left = (): string[] => readdirSync(tmpdir()).filter((n) => n.startsWith(`agnti-build-${process.pid}-`));
