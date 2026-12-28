// Tests for the tool that finds missing scripts and paths in docs commands.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { findMissing } from "./docs-commands.mjs";

const TOOL = fileURLToPath(new URL("./docs-commands.mjs", import.meta.url));
const MANIFEST = fileURLToPath(new URL("../package.json", import.meta.url));

function page(body) {
  return `---\ntitle: Example\n---\n\n${body}\n`;
}

test("a good npm run is not reported", () => {
  const text = page(["```", "npm run doctor", "npm run doctor -- <data folder>", "```"].join("\n"));
  assert.deepEqual(
    findMissing({ text, scripts: { doctor: "node tools/doctor.mjs" }, exists: () => true }),
    [],
  );
});

test("a missing script is reported", () => {
  const text = page(["```", "npm run gone", "```"].join("\n"));
  assert.deepEqual(
    findMissing({ text, scripts: { doctor: "node tools/doctor.mjs" }, exists: () => true }),
    [{ line: 6, command: "npm run gone", why: "script not found" }],
  );
});

test("a good path and a missing path are told apart", () => {
  const text = page([
    "```",
    "node tools/doctor.mjs",
    "node tools/gone.mjs <data folder>",
    "bash deploy/record/gone.sh",
    "```",
  ].join("\n"));
  assert.deepEqual(
    findMissing({
      text,
      scripts: {},
      exists: (path) => path === "tools/doctor.mjs",
    }),
    [
      { line: 7, command: "node tools/gone.mjs <data folder>", why: "path not found" },
      { line: 8, command: "bash deploy/record/gone.sh", why: "path not found" },
    ],
  );
});

test("cp, cat and source check repository paths and skip the destination of cp", () => {
  const text = page([
    "```",
    "cat docs/GONE.md",
    "source deploy/record/gone.sh",
    "cp deploy/record/chat.env.example ~/chat.env",
    "cp deploy/record/gone.env.example ~/gone.env",
    "cp ~/notes.txt docs/NEW.md",
    "```",
  ].join("\n"));
  const existing = new Set(["deploy/record/chat.env.example"]);
  assert.deepEqual(
    findMissing({ text, scripts: {}, exists: (path) => existing.has(path) }),
    [
      { line: 6, command: "cat docs/GONE.md", why: "path not found" },
      { line: 7, command: "source deploy/record/gone.sh", why: "path not found" },
      { line: 9, command: "cp deploy/record/gone.env.example ~/gone.env", why: "path not found" },
    ],
  );
});

test("paths starting with ~, / or $ are skipped", () => {
  const text = page([
    "```",
    "cat ~/.agnti-data/sign-in-code.txt",
    "source ~/.profile",
    "node ~/bin/thing.mjs",
    "bash /usr/local/bin/thing.sh",
    "cat $HOME/notes.txt",
    "cp ~/.ssh/config /etc/example",
    "```",
  ].join("\n"));
  assert.deepEqual(
    findMissing({ text, scripts: {}, exists: () => false }),
    [],
  );
});

test("commands outside code blocks are ignored", () => {
  const text = page([
    "Run `npm run gone` and `node tools/gone.mjs` and `cat docs/GONE.md`.",
    "",
    "npm run also-gone",
    "node tools/also-gone.mjs",
    "",
    "```",
    "npm run doctor",
    "```",
  ].join("\n"));
  assert.deepEqual(
    findMissing({ text, scripts: { doctor: "node tools/doctor.mjs" }, exists: () => true }),
    [],
  );
});

test("several commands on one line are checked separately", () => {
  const text = page(["```", "git pull && npm run gone; node tools/gone.mjs", "```"].join("\n"));
  assert.deepEqual(
    findMissing({ text, scripts: {}, exists: () => false }),
    [
      { line: 6, command: "npm run gone", why: "script not found" },
      { line: 6, command: "node tools/gone.mjs", why: "path not found" },
    ],
  );
});

test("the command prints findings and --strict sets the exit code", () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-docs-commands-"));
  try {
    const manifest = JSON.parse(readFileSync(MANIFEST, "utf8"));
    const scripts = manifest.scripts ?? {};
    const goodName = Object.keys(scripts)[0] ?? "test";
    let missingName = "definitely-not-a-script";
    while (Object.hasOwn(scripts, missingName)) missingName += "-x";

    const good = join(dir, "good.md");
    const bad = join(dir, "bad.md");
    writeFileSync(good, page(["```", `npm run ${goodName}`, "```"].join("\n")));
    writeFileSync(
      bad,
      page(["```", `npm run ${missingName}`, "node tools/gone.mjs", "```"].join("\n")),
    );

    const loose = spawnSync(process.execPath, [TOOL, bad], { encoding: "utf8" });
    assert.equal(loose.status, 0, loose.stderr);
    assert.match(loose.stdout, new RegExp(`npm run ${missingName} \\(script not found\\)`));
    assert.match(loose.stdout, /node tools\/gone\.mjs \(path not found\)/);
    assert.match(loose.stdout, /2 missing commands\b/);

    const strictFail = spawnSync(process.execPath, [TOOL, bad, "--strict"], { encoding: "utf8" });
    assert.equal(strictFail.status, 1, strictFail.stderr);
    assert.match(strictFail.stdout, /2 missing commands\b/);

    const strictPass = spawnSync(process.execPath, [TOOL, good, "--strict"], { encoding: "utf8" });
    assert.equal(strictPass.status, 0, strictPass.stderr + strictPass.stdout);
    assert.match(strictPass.stdout, /0 missing commands\b/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
