import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const CLI = resolve(dirname(fileURLToPath(import.meta.url)), "../src/packs/cli.ts");

function makeDir(t: { after: (fn: () => void) => void }, prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeManifest(dir: string, manifest: unknown): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "pack.json"), JSON.stringify(manifest));
}

function makeGoodPack(dir: string, name: string, itemText: string): void {
  writeManifest(dir, {
    packVersion: 1,
    name,
    life: "personal",
    confidential: false,
    files: [{ path: "notes.md", kind: "note" }],
  });
  writeFileSync(join(dir, "notes.md"), `# Notes\n\n- ${itemText}\n`);
}

function runLoad(packDir: string, dataDir: string): ReturnType<typeof spawnSync> {
  return spawnSync(process.execPath, [CLI, packDir, dataDir], { encoding: "utf8" });
}

function runCheck(packDir: string): ReturnType<typeof spawnSync> {
  return spawnSync(process.execPath, [CLI, "check", packDir], { encoding: "utf8" });
}

function assertRefusedLine(
  result: ReturnType<typeof spawnSync>,
  patterns: RegExp[],
  itemText: string,
): void {
  assert.equal(result.status, 1);
  const stdout = String(result.stdout);
  const stderr = String(result.stderr);
  assert.equal(stdout, "");
  const lines = stderr.trim().split(/\r?\n/).filter(Boolean);
  assert.equal(lines.length, 1, stderr);
  assert.match(lines[0], /^refused: /);
  for (const pattern of patterns) assert.match(lines[0], pattern);
  assert.equal(stdout.includes(itemText), false);
  assert.equal(stderr.includes(itemText), false);
}

function assertCheckProblem(
  result: ReturnType<typeof spawnSync>,
  patterns: RegExp[],
  itemText: string,
): void {
  assert.equal(result.status, 1);
  const output = String(result.stdout) + String(result.stderr);
  assert.equal(output.includes("ready to load"), false);
  const problemLines = output.split(/\r?\n/).filter((line) => line.startsWith("problem: "));
  assert.ok(problemLines.length >= 1, output);
  assert.ok(problemLines.every((line) => patterns.some((pattern) => pattern.test(line))));
  assert.equal(output.includes(itemText), false);
}

test("a good pack prints one summary line and the second run is all unchanged", (t) => {
  const root = makeDir(t, "agnti-pack-words-good-");
  const packDir = join(root, "pack");
  const dataDir = join(root, "data");
  const noteText = "A made-up note about the garden room.";
  const factText = "The garden room faces south.";

  writeManifest(packDir, {
    packVersion: 1,
    name: "Garden Room",
    life: "personal",
    confidential: false,
    files: [
      { path: "notes.md", kind: "note" },
      { path: "facts.md", kind: "fact" },
    ],
  });
  writeFileSync(join(packDir, "notes.md"), `- ${noteText}\n- Another made-up note.\n`);
  writeFileSync(join(packDir, "facts.md"), `- ${factText}\n`);

  const first = runLoad(packDir, dataDir);
  assert.equal(first.status, 0, String(first.stderr));
  assert.equal(String(first.stderr), "");
  assert.equal(first.stdout.trim(), "pack Garden Room: 2 files, 3 items, 0 unchanged");
  assert.equal(first.stdout.trim().split(/\r?\n/).length, 1);
  assert.equal(String(first.stdout).includes(noteText), false);
  assert.equal(String(first.stdout).includes(factText), false);

  const second = runLoad(packDir, dataDir);
  assert.equal(second.status, 0, String(second.stderr));
  assert.equal(String(second.stderr), "");
  assert.equal(second.stdout.trim(), "pack Garden Room: 0 files, 0 items, 2 unchanged");
  assert.equal(second.stdout.trim().split(/\r?\n/).length, 1);
  assert.equal(String(second.stdout).includes(noteText), false);
  assert.equal(String(second.stdout).includes(factText), false);
});

test("a bad manifest shape is refused with the rule and the fix", (t) => {
  const root = makeDir(t, "agnti-pack-words-shape-");
  const packDir = join(root, "pack");
  const dataDir = join(root, "data");
  const itemText = "A made-up note that must not be printed.";
  writeManifest(packDir, {
    name: "Broken Shape",
    life: "personal",
    confidential: false,
    files: [{ path: "notes.md", kind: "note" }],
  });
  writeFileSync(join(packDir, "notes.md"), `- ${itemText}\n`);

  const load = runLoad(packDir, dataDir);
  assertRefusedLine(load, [/packVersion is required/, /add "packVersion": 1/, /pack\.json/], itemText);
  assert.equal(existsSync(dataDir), false);

  const check = runCheck(packDir);
  assertCheckProblem(check, [/packVersion is required/, /add "packVersion": 1/], itemText);
});

test("a path with .. is refused with the rule and the fix", (t) => {
  const root = makeDir(t, "agnti-pack-words-dotdot-");
  const packDir = join(root, "pack");
  const dataDir = join(root, "data");
  const itemText = "A made-up note hidden from output.";
  writeManifest(packDir, {
    packVersion: 1,
    name: "Escape Pack",
    life: "personal",
    confidential: false,
    files: [{ path: "../escape.md", kind: "note" }],
  });
  writeFileSync(join(packDir, "notes.md"), `- ${itemText}\n`);

  const load = runLoad(packDir, dataDir);
  assertRefusedLine(
    load,
    [/path must not contain "\.\."/, /pack folder/, /remove "\.\." from its path/],
    itemText,
  );
  assert.equal(existsSync(dataDir), false);

  const check = runCheck(packDir);
  assertCheckProblem(check, [/path must not contain "\.\."/, /pack folder/], itemText);
});

test("a symbolic link is refused with the rule and the fix", (t) => {
  const root = makeDir(t, "agnti-pack-words-link-");
  const packDir = join(root, "pack");
  const dataDir = join(root, "data");
  const itemText = "A made-up note behind a link.";
  writeManifest(packDir, {
    packVersion: 1,
    name: "Link Pack",
    life: "personal",
    confidential: false,
    files: [{ path: "link.md", kind: "note" }],
  });
  writeFileSync(join(packDir, "real.md"), `- ${itemText}\n`);
  symlinkSync(join(packDir, "real.md"), join(packDir, "link.md"));

  const load = runLoad(packDir, dataDir);
  assertRefusedLine(load, [/symbolic link: link\.md/, /replace the link with a real file/, /links are not allowed/], itemText);
  assert.equal(existsSync(dataDir), false);

  const check = runCheck(packDir);
  assertCheckProblem(check, [/symbolic link: link\.md/, /replace the link with a real file/], itemText);
});

test("a file over 1 MB is refused with the rule and the fix", (t) => {
  const root = makeDir(t, "agnti-pack-words-bigfile-");
  const packDir = join(root, "pack");
  const dataDir = join(root, "data");
  const itemText = "A made-up note in a large file.";
  writeManifest(packDir, {
    packVersion: 1,
    name: "Big File Pack",
    life: "personal",
    confidential: false,
    files: [{ path: "big.md", kind: "note" }],
  });
  writeFileSync(join(packDir, "big.md"), `- ${itemText}\n${"x".repeat(1024 * 1024)}`);

  const load = runLoad(packDir, dataDir);
  assertRefusedLine(load, [/over 1 MB: big\.md/, /split it into files of 1 MB or less/], itemText);
  assert.equal(existsSync(dataDir), false);

  const check = runCheck(packDir);
  assertCheckProblem(check, [/over 1 MB: big\.md/, /split it into files of 1 MB or less/], itemText);
});

test("a pack over 20 MB in all is refused with the rule and the fix", (t) => {
  const root = makeDir(t, "agnti-pack-words-bigpack-");
  const packDir = join(root, "pack");
  const dataDir = join(root, "data");
  const itemText = "A made-up note in a large pack.";
  mkdirSync(packDir, { recursive: true });
  const entries: { path: string; kind: string }[] = [];
  for (let i = 0; i < 21; i++) {
    const name = `part-${i}.md`;
    writeFileSync(join(packDir, name), Buffer.alloc(1024 * 1024, 97));
    entries.push({ path: name, kind: "note" });
  }
  writeManifest(packDir, {
    packVersion: 1,
    name: "Big Pack",
    life: "personal",
    confidential: false,
    files: entries,
  });

  const load = runLoad(packDir, dataDir);
  assertRefusedLine(load, [/over 20 MB in all/, /split it into smaller packs of 20 MB or less/], itemText);
  assert.equal(existsSync(dataDir), false);
});

test("missing files and folders in the manifest are refused with the rule and the fix", (t) => {
  const root = makeDir(t, "agnti-pack-words-files-");
  const itemText = "A made-up note that stays private.";
  const dataDir = join(root, "data");

  const missingDir = join(root, "missing-pack");
  writeManifest(missingDir, {
    packVersion: 1,
    name: "Missing File Pack",
    life: "personal",
    confidential: false,
    files: [{ path: "notes.md", kind: "note" }],
  });
  const missing = runLoad(missingDir, dataDir);
  assertRefusedLine(
    missing,
    [/pack file is missing: notes\.md/, /add that file to the pack folder or remove it from pack\.json/],
    itemText,
  );

  const folderDir = join(root, "folder-pack");
  writeManifest(folderDir, {
    packVersion: 1,
    name: "Folder Pack",
    life: "personal",
    confidential: false,
    files: [{ path: "notes.md", kind: "note" }],
  });
  mkdirSync(join(folderDir, "notes.md"));
  const folder = runLoad(folderDir, dataDir);
  assertRefusedLine(
    folder,
    [/not a regular file: notes\.md/, /use a plain \.md file, not a folder/],
    itemText,
  );
  assert.equal(existsSync(dataDir), false);
});

test("a missing or invalid pack.json is refused with the rule and the fix", (t) => {
  const root = makeDir(t, "agnti-pack-words-json-");
  const dataDir = join(root, "data");
  const itemText = "A made-up note with no manifest to read.";

  const noManifest = join(root, "no-manifest");
  mkdirSync(noManifest);
  writeFileSync(join(noManifest, "notes.md"), `- ${itemText}\n`);
  assertRefusedLine(
    runLoad(noManifest, dataDir),
    [/no readable pack\.json/, /put a readable pack\.json in the pack folder/],
    itemText,
  );

  const badJson = join(root, "bad-json");
  mkdirSync(badJson);
  writeFileSync(join(badJson, "pack.json"), "{ not json");
  writeFileSync(join(badJson, "notes.md"), `- ${itemText}\n`);
  assertRefusedLine(
    runLoad(badJson, dataDir),
    [/pack\.json is not valid JSON/, /fix the JSON syntax/],
    itemText,
  );
  assert.equal(existsSync(dataDir), false);
});

test("a pack folder inside a repository is refused with the rule and the fix", (t) => {
  const root = makeDir(t, "agnti-pack-words-repo-");
  const repo = join(root, "repo");
  mkdirSync(join(repo, ".git"), { recursive: true });

  const packDir = join(repo, "pack");
  const dataDir = join(root, "data");
  const itemText = "A made-up note inside a repository.";
  makeGoodPack(packDir, "Repo Pack", itemText);

  const load = runLoad(packDir, dataDir);
  assertRefusedLine(
    load,
    [
      /the pack folder is inside a repository/,
      /move the pack folder outside any repository and run again/,
    ],
    itemText,
  );
  assert.equal(existsSync(dataDir), false);

  const check = runCheck(packDir);
  assertCheckProblem(
    check,
    [/the pack folder is inside a repository/, /move the pack folder outside any repository/],
    itemText,
  );
});

test("a data folder inside a repository is refused with the rule and the fix", (t) => {
  const root = makeDir(t, "agnti-pack-words-data-repo-");
  const repo = join(root, "repo");
  mkdirSync(join(repo, ".git"), { recursive: true });

  const packDir = join(root, "pack");
  const dataDir = join(repo, "data");
  const itemText = "A made-up note for a data folder in a repository.";
  makeGoodPack(packDir, "Good Pack", itemText);

  const load = runLoad(packDir, dataDir);
  assertRefusedLine(
    load,
    [
      /the data folder is inside a repository/,
      /move the data folder outside any repository and run again/,
    ],
    itemText,
  );
  assert.equal(existsSync(dataDir), false);
});
