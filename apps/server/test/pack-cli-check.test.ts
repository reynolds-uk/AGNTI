import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const CLI = resolve(dirname(fileURLToPath(import.meta.url)), "../src/packs/cli.ts");

function findRecordFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...findRecordFiles(full));
    } else if (entry.name === "record.sqlite") {
      found.push(full);
    }
  }
  return found;
}

test("a good pack is ready to load and opens no record", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agnti-pack-check-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const packDir = join(root, "good-pack");
  mkdirSync(packDir);
  writeFileSync(
    join(packDir, "pack.json"),
    JSON.stringify({
      packVersion: 1,
      name: "Garden Room",
      life: "personal",
      confidential: false,
      files: [{ path: "notes.md", kind: "note" }],
    }),
  );
  writeFileSync(
    join(packDir, "notes.md"),
    "- The garden room faces south.\n- Use cedar cladding for the garden room.\n",
  );

  const result = spawnSync(process.execPath, [CLI, "check", packDir], { encoding: "utf8" });

  assert.equal(result.status, 0);
  assert.match(result.stdout, /^pack Garden Room: 1 files, 2 items$/m);
  assert.match(result.stdout, /^ready to load$/m);
  assert.equal(result.stdout.includes("The garden room faces south."), false);
  assert.equal(result.stdout.includes("Use cedar cladding"), false);
  assert.deepEqual(findRecordFiles(root), []);
});

test("a pack with a .. path and a bad kind lists both problems", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agnti-pack-check-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const packDir = join(root, "bad-pack");
  mkdirSync(packDir);
  writeFileSync(
    join(packDir, "pack.json"),
    JSON.stringify({
      packVersion: 1,
      name: "Bad Pack",
      life: "work",
      confidential: false,
      files: [{ path: "../escape.md", kind: "diary" }],
    }),
  );
  writeFileSync(join(packDir, "notes.md"), "- Hidden item text that must not be printed.\n");

  const result = spawnSync(process.execPath, [CLI, "check", packDir], { encoding: "utf8" });

  assert.equal(result.status, 1);
  const output = result.stdout + result.stderr;
  assert.match(output, /^pack Bad Pack: 1 files, 0 items$/m);
  assert.match(
    output,
    /^problem: file 1: path must not contain "\.\."; keep the file inside the pack folder and remove "\.\." from its path in pack\.json$/m,
  );
  assert.match(
    output,
    /^problem: file 1: kind must be note, decision, fact or commitment; change the kind in pack\.json to note, decision, fact or commitment$/m,
  );
  assert.equal(output.includes("ready to load"), false);
  assert.equal(output.includes("Hidden item text that must not be printed."), false);
});
