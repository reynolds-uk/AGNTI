// Proves each check fails the build on a planted problem, and passes clean files.
// Planted values are built at run time, so no fake key or real name sits in this file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const RUN = join(dirname(fileURLToPath(import.meta.url)), "..", "run.mjs");
const INVENTED_NAME = ["Zeph", "yrine"].join("");   // an invented private name
const VENDOR = ["oll", "ama"].join("");              // one entry from vendors.txt

function repo(files) {
  const dir = mkdtempSync(join(tmpdir(), "agnti-check-"));
  execFileSync("git", ["init", "-q"], { cwd: dir });
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(join(dir, dirname(path)), { recursive: true });
    writeFileSync(join(dir, path), body);
  }
  execFileSync("git", ["add", "-A"], { cwd: dir });
  return dir;
}
function run(dir, extra = [], denylist = INVENTED_NAME) {
  const env = { ...process.env, AGNTI_DENYLIST: denylist };
  const r = spawnSync("node", [RUN, ...extra], { cwd: dir, env, encoding: "utf8" });
  rmSync(dir, { recursive: true, force: true });
  return { code: r.status, out: r.stdout + r.stderr };
}

test("clean files pass", () => {
  const r = run(repo({ "README.md": "# Hello\nNothing to see.\n" }), ["--all"]);
  assert.equal(r.code, 0, r.out);
});

test("a planted fake cloud key fails", () => {
  const key = "AKIA" + "Q".repeat(16);
  const r = run(repo({ "src/a.ts": `const k = "${key}";\n` }), ["--all"]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /secrets .*cloud access key id/);
});

test("a planted fake code-host token fails", () => {
  const tok = "ghp" + "_" + "a1B2".repeat(9);
  const r = run(repo({ "x.md": `token: ${tok}\n` }), ["--all"]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /secrets /);
});

test("a planted private key block fails", () => {
  const block = "-----BEGIN " + "OPENSSH PRIVATE KEY-----";
  const r = run(repo({ "k.txt": `${block}\nabc\n` }), ["--all"]);
  assert.equal(r.code, 1, r.out);
});

test("a planted private name fails, and the name is not printed", () => {
  const r = run(repo({ "docs/a.md": `Built by ${INVENTED_NAME} at home.\n` }), ["--all"]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /private list entry #1/);
  assert.ok(!r.out.includes(INVENTED_NAME), "the private name must never be printed");
});

test("the private name is allowed where the README and CITATION.cff say who made it, and nowhere else in them", () => {
  const readme = `# X\n\nCreated by [${INVENTED_NAME}](https://example.com).\n`;
  const cff = `title: X\nauthors:\n  - given-names: ${INVENTED_NAME}\n    family-names: ${INVENTED_NAME}\n`;
  const ok = run(repo({ "README.md": readme, "CITATION.cff": cff }), ["--all"]);
  assert.equal(ok.code, 0, ok.out);
  for (const files of [
    { "README.md": `Ask ${INVENTED_NAME} about it.\n` },
    { "README.md": `Created by [${INVENTED_NAME}](https://example.com). Call ${INVENTED_NAME}.\n` },
    { "CITATION.cff": `abstract: by ${INVENTED_NAME}\n` },
    { "docs/README.md": readme },
  ]) assert.equal(run(repo(files), ["--all"]).code, 1, JSON.stringify(files));
});

test("the private name is allowed on the NOTICE copyright line only", () => {
  const ok = run(repo({ NOTICE: `X\nCopyright 2026 ${INVENTED_NAME}\n` }), ["--all"]);
  assert.equal(ok.code, 0, ok.out);
  const bad = run(repo({ NOTICE: `X\nMade by ${INVENTED_NAME}\n` }), ["--all"]);
  assert.equal(bad.code, 1, bad.out);
});

test("an email address fails; the no-reply and example addresses pass", () => {
  const bad = run(repo({ "a.md": "mail " + "someone" + "@" + "realdomain.co.uk\n" }), ["--all"]);
  assert.equal(bad.code, 1, bad.out);
  const ok = run(repo({ ".github/a.md": ["a", "example.com"].join("@") + " " + ["1+x", "users.noreply.github.com"].join("@") + "\n" }), ["--all"]);
  assert.equal(ok.code, 0, ok.out);
});

test("a private address, a home folder and a .local host each fail", () => {
  const samples = [["192", "168", "1", "20"].join("."), "/Users/" + "pat/files", ["box1", "local"].join("."), ["100", "101", "2", "3"].join(".")];
  for (const body of samples.map((s) => `see ${s}\n`)) {
    const r = run(repo({ "a.md": body }), ["--all"]);
    assert.equal(r.code, 1, `${body} -> ${r.out}`);
  }
});

test("a vendor name outside an adapter fails, inside an adapter passes", () => {
  const bad = run(repo({ "apps/server/src/a.ts": `// uses ${VENDOR}\n` }), ["--all"]);
  assert.equal(bad.code, 1, bad.out);
  assert.match(bad.out, /vendors .*outside an adapter/);
  const ok = run(repo({ "packages/engines/src/a.ts": `// uses ${VENDOR}\n` }), ["--all"]);
  assert.equal(ok.code, 0, ok.out);
});

test("agnti-priv's runtime-env.ts may hold a vendor name; its neighbours and a look-alike path may not", () => {
  const ok = run(repo({ "apps/helper/priv/runtime-env.ts": `// uses ${VENDOR}\n` }), ["--all"]);
  assert.equal(ok.code, 0, ok.out);
  for (const path of ["apps/helper/priv/core.ts", "apps/helper/priv/runtime-env.ts.bak", "x/apps/helper/priv/runtime-env.ts"]) {
    const bad = run(repo({ [path]: `// uses ${VENDOR}\n` }), ["--all"]);
    assert.equal(bad.code, 1, `${path}: ${bad.out}`);
  }
});

test("--staged checks the staged version of a file", () => {
  const dir = repo({ "a.md": `hello ${INVENTED_NAME}\n` });
  const r = run(dir, ["--staged"]);
  assert.equal(r.code, 1, r.out);
});

test("--require-denylist fails when no private list is set", () => {
  const r = run(repo({ "a.md": "fine\n" }), ["--all", "--require-denylist"], "");
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /no private list found/);
});

test("a path on the exclusion list fails, whatever its content", () => {
  for (const path of ["data/record.sqlite", "a/b/sign-in-code.txt", "claude/status.md", "x/knowledge/k.md", "old.tar.gz", [".env", "local"].join(".")]) {
    const r = run(repo({ [path]: "harmless\n" }), ["--all"]);
    assert.equal(r.code, 1, `${path} -> ${r.out}`);
    assert.match(r.out, /exclusion list/);
  }
  const ok = run(repo({ ".env.example": "PORT=1\n", "docs/notes.md": "fine\n" }), ["--all"]);
  assert.equal(ok.code, 0, ok.out);
});
