// The tests that need no network, not even this computer's own: for a place that has none, such as the walls AGNTI builds
// software behind. It is how AGNTI can work on its own code. The rest start a small server, and run in CI and with `npm test`.
//   node tools/test-without-network.mjs          runs them
//   node tools/test-without-network.mjs --list   names those that are left out
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const top = join(dirname(fileURLToPath(import.meta.url)), "..");
const SERVES = /\.listen\(|\b(?:createServer|connect|start(?:Server|Door|HelperApi|Gateway)\w*)\(|\bmain\.ts\b/;
const tests = ["apps", "packages"].flatMap((d) => readdirSync(join(top, d)).flatMap((p) => {
  const dir = join(top, d, p, "test");
  try { return readdirSync(dir).filter((f) => f.endsWith(".test.ts")).map((f) => join(dir, f)); } catch { return []; }
}));

const known = new Map();
/** Whether a test, or something of the tests that it uses, starts a server or calls one. */
function serves(file) {
  if (known.has(file)) return known.get(file);
  known.set(file, false);
  let text;
  try { text = readFileSync(file, "utf8"); } catch { return false; }
  const uses = [...text.matchAll(/(?:from|import\()\s*"(\.{1,2}\/[^"]+)"/g)].map((m) => resolve(dirname(file), m[1])).filter((f) => /[\\/]test[\\/]/.test(f));
  const yes = SERVES.test(text) || uses.some(serves);
  known.set(file, yes);
  return yes;
}

const left = tests.filter(serves), run = tests.filter((f) => !serves(f));
if (process.argv.includes("--list")) { console.log(left.map((f) => relative(top, f)).join("\n")); process.exit(0); }
console.log(`${run.length} test files run here. ${left.length} start a server of their own and are left to \`npm test\`.`);
const done = spawnSync(process.execPath, ["--test", "--test-timeout=60000", "--test-reporter=dot", ...run], { cwd: top, stdio: "inherit" });
process.exit(done.status ?? 1);
