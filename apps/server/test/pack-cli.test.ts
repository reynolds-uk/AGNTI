import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "packs", "cli.ts");

function makeDir(t: { after: (fn: () => void) => void }, prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makePack(dir: string, itemText: string): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "pack.json"),
    JSON.stringify({
      packVersion: 1,
      name: "Made-up pack",
      life: "personal",
      confidential: false,
      files: [{ path: "notes.md", kind: "note" }],
    }),
  );
  writeFileSync(join(dir, "notes.md"), `# Notes\n\n- ${itemText}\n`);
}

function runCli(packDir: string, dataDir: string): ReturnType<typeof spawnSync> {
  return spawnSync(process.execPath, [CLI, packDir, dataDir], { encoding: "utf8" });
}

test("loads a pack, prints only counts, and is safe to run twice", (t) => {
  const root = makeDir(t, "agnti-pack-cli-");
  const packDir = join(root, "pack");
  const dataDir = join(root, "data");
  const itemText = "A made-up line about cedar cladding.";
  makePack(packDir, itemText);

  const first = runCli(packDir, dataDir);
  assert.equal(first.status, 0, String(first.stderr));
  assert.equal(
    first.stdout.trim(),
    "pack Made-up pack: 1 files, 1 items, 0 unchanged\n"
      + 'notes.md: 1 item, 1 line left out because it does not start with "- "',
  );
  assert.equal(first.stdout.includes(itemText), false);
  assert.equal(first.stderr.includes(itemText), false);

  const second = runCli(packDir, dataDir);
  assert.equal(second.status, 0, String(second.stderr));
  assert.equal(second.stdout.trim(), "pack Made-up pack: 0 files, 0 items, 1 unchanged");
  assert.equal(second.stdout.includes(itemText), false);
});

test("refuses a pack folder inside a git working copy", (t) => {
  const root = makeDir(t, "agnti-pack-cli-git-");
  const repo = join(root, "repo");
  mkdirSync(repo);
  const init = spawnSync("git", ["init", "-q"], { cwd: repo, encoding: "utf8" });
  if (init.error || init.status !== 0) {
    t.skip("git is not available");
    return;
  }

  const packDir = join(repo, "pack");
  const dataDir = join(root, "data");
  const itemText = "A made-up line that must not be printed.";
  makePack(packDir, itemText);

  const result = runCli(packDir, dataDir);
  assert.equal(result.status, 1);
  assert.match(String(result.stderr), /outside any repository/);
  assert.equal(String(result.stdout).includes(itemText), false);
  assert.equal(String(result.stderr).includes(itemText), false);
});
