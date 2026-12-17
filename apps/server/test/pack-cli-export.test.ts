import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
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
      project: "Made-up pack",
      life: "personal",
      confidential: true,
      files: [{ path: "notes.md", kind: "note" }],
    }),
  );
  writeFileSync(join(dir, "notes.md"), `# Notes\n\n- ${itemText}\n`);
}

function runImport(packDir: string, dataDir: string): ReturnType<typeof spawnSync> {
  return spawnSync(process.execPath, [CLI, packDir, dataDir], { encoding: "utf8" });
}

function runExport(
  project: string,
  outDir: string,
  dataDir: string,
  extra: string[] = [],
): ReturnType<typeof spawnSync> {
  return spawnSync(process.execPath, [CLI, "export", project, outDir, dataDir, ...extra], {
    encoding: "utf8",
  });
}

test("exports an imported project, with confidential items only when asked", (t) => {
  const root = makeDir(t, "agnti-pack-cli-export-");
  const packDir = join(root, "pack");
  const dataDir = join(root, "data");
  const plainOut = join(root, "out-plain");
  const confidentialOut = join(root, "out-confidential");
  const itemText = "A made-up confidential line about cedar cladding.";
  makePack(packDir, itemText);

  const imported = runImport(packDir, dataDir);
  assert.equal(imported.status, 0, String(imported.stderr));

  const plain = runExport("Made-up pack", plainOut, dataDir);
  assert.equal(plain.status, 0, String(plain.stderr));
  assert.equal(plain.stdout.trim(), "project Made-up pack: 5 files, 0 items written");
  assert.equal(String(plain.stdout).includes(itemText), false);
  assert.equal(String(plain.stderr).includes(itemText), false);

  for (const file of ["pack.json", "notes.md", "decisions.md", "facts.md", "promises.md"]) {
    const info = statSync(join(plainOut, file));
    assert.equal(info.isFile(), true);
    assert.equal(info.mode & 0o777, 0o600);
  }
  assert.equal(readFileSync(join(plainOut, "notes.md"), "utf8").includes(itemText), false);

  const confidential = runExport("Made-up pack", confidentialOut, dataDir, ["--confidential"]);
  assert.equal(confidential.status, 0, String(confidential.stderr));
  assert.equal(confidential.stdout.trim(), "project Made-up pack: 5 files, 1 items written");
  assert.equal(String(confidential.stdout).includes(itemText), false);
  assert.equal(String(confidential.stderr).includes(itemText), false);
  assert.equal(readFileSync(join(confidentialOut, "notes.md"), "utf8").includes(itemText), true);
  assert.equal(statSync(join(confidentialOut, "notes.md")).mode & 0o777, 0o600);

  const nonEmpty = runExport("Made-up pack", confidentialOut, dataDir);
  assert.equal(nonEmpty.status, 1);
  assert.match(String(nonEmpty.stderr), /not empty/);
  assert.equal(String(nonEmpty.stdout).includes(itemText), false);
  assert.equal(String(nonEmpty.stderr).includes(itemText), false);
});
