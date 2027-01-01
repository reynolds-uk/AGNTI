#!/usr/bin/env node
// Type-checks the server, the shared rules and the AI door. Node runs them as they are, so nothing else does.
//
//   npm install --no-save --ignore-scripts @types/node@26.6.3     once: Node's own types are in no lockfile
//   node tools/typecheck-server.mjs
//
// What only the second computer runs (apps/helper, apps/gateway and the engines they start) is not held to it yet: that code is
// not switched on, and is not changed without being read. The web app has a check of its own.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const NOT_YET = /^(?:apps\/(?:helper|gateway|web)|packages\/isolation|packages\/engines\/src\/(?!ai-door\/))/;

const tsc = [`${ROOT}node_modules/.bin/tsc`, `${ROOT}apps/web/node_modules/.bin/tsc`].find((p) => existsSync(p));
if (tsc === undefined) { console.error("TypeScript is not here. Run npm ci first."); process.exit(2); }
if (!existsSync(`${ROOT}node_modules/@types/node`)) { console.error("Node's types are not here. Run: npm install --no-save --ignore-scripts @types/node@26.6.3"); process.exit(2); }
const run = spawnSync(tsc, ["-p", "tsconfig.server.json", "--pretty", "false"], { cwd: ROOT, encoding: "utf8" });
if (run.error) throw run.error;
// An error's further lines are set in, and belong to the line before them.
const errors = (run.stdout ?? "").split(/\n(?=\S)/).map((e) => e.trimEnd()).filter((e) => e !== "");
const ours = errors.filter((e) => !NOT_YET.test(e));
if (ours.length > 0) { console.error(ours.join("\n")); console.error(`\n${ours.length} to mend`); process.exit(1); }
console.log(`The server's types are right.${errors.length === 0 ? "" : ` Left out: ${errors.length} elsewhere.`}`);
