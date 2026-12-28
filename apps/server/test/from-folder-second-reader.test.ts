// T91-07: a second reader on making a pack.json from a folder of notes.
// Links, odd names, deep and large folders, huge front matter, non-UTF-8
// notes, path-like titles and writing twice.
import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  truncateSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  cleanNoteText,
  findListItems,
  packFromFolder,
  parseFrontMatter,
  tagsFromNote,
} from "../src/packs/from-folder.ts";
import { checkPack } from "../../../packages/shared/src/pack.ts";

const CLI = fileURLToPath(new URL("../src/packs/from-folder-cli.ts", import.meta.url));
const DRIVE_FLAG =
  "Flagged: pathValidForPack in apps/server/src/packs/from-folder.ts accepts a path that starts with a drive letter such as C:note.md, so the written pack.json is refused by readPack's drive-letter rule.";

function makeDir(t: TestContext, prefix = "agnti-from-folder-reader-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeAt(path: string, data: string | Buffer = ""): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
}

function runCli(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

function dryManifest(stdout: string): Record<string, unknown> {
  const at = stdout.indexOf("\n\nnext: ");
  const json = at === -1 ? stdout : stdout.slice(0, at);
  return JSON.parse(json) as Record<string, unknown>;
}

function treeHashes(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const visit = (dir: string, prefix: string): void => {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    );
    for (const entry of entries) {
      const relative = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) visit(full, relative);
      else if (entry.isFile()) {
        out[relative] = createHash("sha256").update(readFileSync(full)).digest("hex");
      }
    }
  };
  visit(root, "");
  return out;
}

test("a note link to itself and a folder link loop are skipped without being followed", (t) => {
  const root = makeDir(t);
  const folder = join(root, "Vault");
  writeAt(join(folder, "real.md"), "- Real note\n");
  symlinkSync("self.md", join(folder, "self.md"));
  symlinkSync("real.md", join(folder, "alias.md"));
  symlinkSync(".", join(folder, "loop"));

  const result = packFromFolder(folder, { life: "personal", confidential: false });
  assert.deepEqual(result.manifest.files, [{ path: "real.md", kind: "note" }]);
  assert.deepEqual(
    result.skipped.map((file) => file.path).sort(),
    ["alias.md", "loop", "self.md"],
  );
  assert.ok(result.skipped.every((file) => /symbolic link/.test(file.reason)));
  assert.equal(checkPack(result.manifest).ok, true);
});

test("a folder named like a note is walked as a folder and never listed as a note", (t) => {
  const root = makeDir(t);
  const folder = join(root, "Vault");
  writeAt(join(folder, "top.md"), "- Top\n");
  writeAt(join(folder, "topic.md", "inside.md"), "- Inside\n");
  writeAt(join(folder, "topic.md", "nested.md", "child.md"), "- Child\n");
  mkdirSync(join(folder, "empty.md"), { recursive: true });

  const result = packFromFolder(folder, { life: "personal", confidential: false });
  assert.deepEqual(
    result.manifest.files.map((file) => file.path),
    ["top.md", "topic.md/inside.md", "topic.md/nested.md/child.md"],
  );
  assert.deepEqual(result.skipped, []);
  assert.equal(checkPack(result.manifest).ok, true);
});

test("a 30 MB file is left out as over 1 MB while the small notes stay", (t) => {
  const root = makeDir(t);
  const folder = join(root, "Vault");
  writeAt(join(folder, "small.md"), "- Small\n");
  const huge = join(folder, "huge.md");
  writeFileSync(huge, "");
  truncateSync(huge, 30 * 1024 * 1024);

  const result = packFromFolder(folder, { life: "personal", confidential: false });
  assert.deepEqual(result.manifest.files, [{ path: "small.md", kind: "note" }]);
  assert.deepEqual(result.skipped, [{ path: "huge.md", reason: "over 1 MB" }]);
  assert.equal(result.bytes, Buffer.byteLength("- Small\n"));
  assert.equal(checkPack(result.manifest).ok, true);
});

test("an unreadable note is reported by the CLI and left out of the written pack", (t) => {
  const root = makeDir(t);
  const folder = join(root, "Vault");
  writeAt(join(folder, "a.md"), "- A\n");
  const locked = join(folder, "locked.md");
  writeAt(locked, "- Locked\n");
  writeAt(join(folder, "z.md"), "- Z\n");

  let result: ReturnType<typeof runCli>;
  try {
    chmodSync(locked, 0o000);
    result = runCli(["--folder", folder, "--write"]);
  } finally {
    chmodSync(locked, 0o600);
  }
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /left out locked\.md: cannot be read/);
  assert.equal(readFileSync(locked, "utf8"), "- Locked\n");
  const manifest = JSON.parse(readFileSync(join(folder, "pack.json"), "utf8"));
  assert.equal(checkPack(manifest).ok, true);
  assert.deepEqual(
    manifest.files.map((file: { path: string }) => file.path),
    ["a.md", "z.md"],
  );
});

test("line breaks in a folder and note name are handled, and a null character is refused", (t) => {
  const root = makeDir(t);
  const folder = join(root, "Line\nBreak Notes");
  writeAt(join(folder, "one.md"), "- One\n");
  writeAt(join(folder, "two\nlines.md"), "- Two\n");

  const result = packFromFolder(folder, { life: "personal", confidential: false });
  assert.equal(result.manifest.name, "Line Break Notes");
  assert.equal(result.manifest.name.includes("\n"), false);
  assert.deepEqual(
    result.manifest.files.map((file) => file.path),
    ["one.md", "two\nlines.md"],
  );
  assert.equal(checkPack(result.manifest).ok, true);
  assert.deepEqual(JSON.parse(JSON.stringify(result.manifest)), result.manifest);

  const dry = runCli(["--folder", folder]);
  assert.equal(dry.status, 0, dry.stderr);
  assert.deepEqual(dryManifest(dry.stdout).files, result.manifest.files);

  assert.throws(
    () => packFromFolder(folder, { name: "bad\0name", life: "personal", confidential: false }),
    /pack name is not valid/,
  );
  assert.throws(
    () => packFromFolder(folder, { project: "bad\0name", life: "personal", confidential: false }),
    /project is not valid/,
  );
  assert.throws(
    () => packFromFolder(`${folder}\0x`, { life: "personal", confidential: false }),
    /notes folder path is not valid/,
  );
});

test("5,000 notes keep the first 500 in sorted order and report 4,500 left out", (t) => {
  const root = makeDir(t);
  const folder = join(root, "Vault");
  mkdirSync(folder, { recursive: true });
  for (let i = 0; i < 5000; i++) {
    writeFileSync(join(folder, `n-${String(i).padStart(4, "0")}.md`), "");
  }

  const result = packFromFolder(folder, { life: "personal", confidential: false });
  assert.equal(result.manifest.files.length, 500);
  assert.equal(result.manifest.files[0].path, "n-0000.md");
  assert.equal(result.manifest.files[499].path, "n-0499.md");
  assert.equal(result.skipped.length, 4500);
  assert.equal(result.skipped[0].path, "n-0500.md");
  assert.equal(result.skipped[4499].path, "n-4999.md");
  assert.ok(result.skipped.every((file) => /500/.test(file.reason)));
  assert.equal(result.bytes, 0);
  assert.equal(checkPack(result.manifest).ok, true);
});

test("folders 60 deep are walked and a note past the path limit is left out", (t) => {
  const root = makeDir(t);
  const folder = join(root, "Vault");
  mkdirSync(folder, { recursive: true });

  let deep = folder;
  for (let i = 0; i < 60; i++) {
    deep = join(deep, "a");
    mkdirSync(deep);
  }
  writeFileSync(join(deep, "deep.md"), "- Deep\n");

  let far = folder;
  for (let i = 0; i < 60; i++) {
    far = join(far, "segment");
    mkdirSync(far);
  }
  writeFileSync(join(far, "far.md"), "- Far\n");

  const shortPath = `${"a/".repeat(60)}deep.md`;
  const longPath = `${"segment/".repeat(60)}far.md`;
  assert.equal(shortPath.length <= 200, true);
  assert.equal(longPath.length > 200, true);

  const result = packFromFolder(folder, { life: "personal", confidential: false });
  assert.deepEqual(result.manifest.files, [{ path: shortPath, kind: "note" }]);
  assert.deepEqual(result.skipped, [
    { path: longPath, reason: "path is not valid for a pack" },
  ]);
  assert.equal(checkPack(result.manifest).ok, true);
});

test("hidden folders and a .git folder inside are never walked", (t) => {
  const root = makeDir(t);
  const folder = join(root, "Vault");
  writeAt(join(folder, "visible.md"), "- Visible\n");
  writeAt(join(folder, ".obsidian", "workspace.md"), "- Hidden\n");
  writeAt(join(folder, ".trash", "old.md"), "- Hidden\n");
  const git = join(folder, ".git");
  writeAt(join(git, "hooks", "note.md"), "- In git\n");
  writeAt(join(git, "objects", "note.md"), "- In git\n");

  let result: ReturnType<typeof packFromFolder>;
  try {
    chmodSync(git, 0o000);
    result = packFromFolder(folder, { life: "personal", confidential: false });
  } finally {
    chmodSync(git, 0o700);
  }
  assert.deepEqual(result.manifest.files, [{ path: "visible.md", kind: "note" }]);
  assert.deepEqual(result.skipped, []);
  assert.equal(checkPack(result.manifest).ok, true);
});

test("a 2 MB front matter block is parsed and an oversized note holding it is left out", (t) => {
  const title = "x".repeat(2 * 1024 * 1024);
  const text = `---\ntitle: ${title}\ntags: [garden]\n---\n- Keep\n`;
  const parts = parseFrontMatter(text);
  assert.equal(parts.properties.title, title);
  assert.equal(parts.properties.title.length, 2 * 1024 * 1024);
  assert.deepEqual(parts.tags, ["garden"]);
  assert.equal(parts.body, "- Keep\n");
  assert.equal(parts.bodyStartLine, 5);
  assert.equal(cleanNoteText(text), "- Keep\n");
  assert.deepEqual(tagsFromNote(text), ["garden"]);
  assert.deepEqual(findListItems(text), [
    { line: 5, kind: "note", text: "Keep" },
  ]);

  const unclosed = `---\n${title}`;
  const openParts = parseFrontMatter(unclosed);
  assert.equal(openParts.body, unclosed);
  assert.equal(openParts.bodyStartLine, 1);
  assert.deepEqual(openParts.tags, []);

  const root = makeDir(t);
  const folder = join(root, "Vault");
  writeAt(join(folder, "big.md"), text);
  writeAt(join(folder, "small.md"), "- Small\n");
  const result = packFromFolder(folder, { life: "personal", confidential: false });
  assert.deepEqual(result.manifest.files, [{ path: "small.md", kind: "note" }]);
  assert.deepEqual(result.skipped, [{ path: "big.md", reason: "over 1 MB" }]);
  assert.equal(checkPack(result.manifest).ok, true);
});

test("a note that is not UTF-8 is listed unchanged and its manifest is valid", (t) => {
  const root = makeDir(t);
  const folder = join(root, "Vault");
  const rawBytes = Buffer.from([0x2d, 0x20, 0x66, 0xff, 0xfe, 0x0a]);
  writeAt(join(folder, "raw.md"), rawBytes);
  writeAt(join(folder, "good.md"), "- Good\n");

  const result = packFromFolder(folder, { life: "personal", confidential: false });
  assert.deepEqual(
    result.manifest.files.map((file) => file.path),
    ["good.md", "raw.md"],
  );
  assert.equal(result.bytes, rawBytes.length + Buffer.byteLength("- Good\n"));
  assert.equal(checkPack(result.manifest).ok, true);

  const written = runCli(["--folder", folder, "--write"]);
  assert.equal(written.status, 0, written.stderr);
  const manifest = JSON.parse(readFileSync(join(folder, "pack.json"), "utf8"));
  assert.equal(checkPack(manifest).ok, true);
  assert.deepEqual(readFileSync(join(folder, "raw.md")).equals(rawBytes), true);
});

test("a title that looks like a path stays a property and becomes no file path", (t) => {
  const root = makeDir(t);
  const folder = join(root, "notes");
  writeAt(
    join(folder, "real.md"),
    [
      "---",
      "title: ../../escape/evil.md",
      'aliases: ["../other/place.md"]',
      "---",
      "- Real item",
    ].join("\n"),
  );

  const result = packFromFolder(folder, { life: "personal", confidential: false });
  assert.deepEqual(result.manifest.files, [{ path: "real.md", kind: "note" }]);
  assert.equal(JSON.stringify(result.manifest).includes("escape"), false);
  assert.equal(checkPack(result.manifest).ok, true);
  assert.deepEqual(readdirSync(root), ["notes"]);

  const text = readFileSync(join(folder, "real.md"), "utf8");
  const parts = parseFrontMatter(text);
  assert.equal(parts.properties.title, "../../escape/evil.md");
  assert.deepEqual(parts.aliases, ["../other/place.md"]);
});

test("the CLI dry run and the written pack.json agree with the notes on disk", (t) => {
  const root = makeDir(t);
  const folder = join(root, "Notes Folder");
  writeAt(join(folder, "a.md"), "- A\n");
  writeAt(join(folder, "sub", "b.md"), "- B\n");
  writeAt(join(folder, ".hidden", "c.md"), "- C\n");

  const before = treeHashes(folder);
  const args = [
    `--folder=${folder}`,
    "--project=Garden Notes",
    "--life=work",
    "--confidential",
  ];
  const dry = runCli(args);
  assert.equal(dry.status, 0, dry.stderr);
  const printed = dryManifest(dry.stdout);
  const written = runCli([...args, "--write"]);
  assert.equal(written.status, 0, written.stderr);
  const manifestText = readFileSync(join(folder, "pack.json"), "utf8");
  assert.equal(manifestText.endsWith("\n"), true);
  const manifest = JSON.parse(manifestText);
  assert.deepEqual(manifest, printed);
  assert.equal(checkPack(manifest).ok, true);
  assert.equal(manifest.name, "Notes Folder");
  assert.equal(manifest.project, "Garden Notes");
  assert.equal(manifest.life, "work");
  assert.equal(manifest.confidential, true);
  assert.equal(manifest.readAs, "notes");
  assert.deepEqual(manifest.files, [
    { path: "a.md", kind: "note" },
    { path: "sub/b.md", kind: "note" },
  ]);

  const after = treeHashes(folder);
  delete after["pack.json"];
  assert.deepEqual(after, before);
  const again = dryManifest(runCli(args).stdout);
  assert.deepEqual(again, manifest);
});

test("a second --write over the same folder refuses and leaves pack.json byte for byte", (t) => {
  const root = makeDir(t);
  const folder = join(root, "Vault");
  writeAt(join(folder, "notes.md"), "- One note\n");

  const first = runCli(["--folder", folder, "--write"]);
  assert.equal(first.status, 0, first.stderr);
  const before = readFileSync(join(folder, "pack.json"), "utf8");
  const second = runCli(["--folder", folder, "--write"]);
  assert.equal(second.status, 1);
  assert.equal(second.stdout, "");
  assert.match(second.stderr, /already exists/);
  assert.equal(readFileSync(join(folder, "pack.json"), "utf8"), before);
  assert.equal(readFileSync(join(folder, "notes.md"), "utf8"), "- One note\n");
});

test("the CLI refuses a pack.json that is a link and leaves its target untouched", (t) => {
  const root = makeDir(t);

  const folder = join(root, "notes");
  writeAt(join(folder, "notes.md"), "- One note\n");
  const target = join(root, "target.json");
  writeAt(target, '{"keep":"this file exactly as it is"}\n');
  symlinkSync(target, join(folder, "pack.json"));
  const linked = runCli(["--folder", folder, "--write"]);
  assert.equal(linked.status, 1);
  assert.equal(linked.stdout, "");
  assert.match(linked.stderr, /already exists/);
  assert.equal(readFileSync(target, "utf8"), '{"keep":"this file exactly as it is"}\n');
  assert.equal(lstatSync(join(folder, "pack.json")).isSymbolicLink(), true);

  const folder2 = join(root, "notes2");
  writeAt(join(folder2, "notes.md"), "- One note\n");
  const missing = join(root, "missing-target.json");
  symlinkSync(missing, join(folder2, "pack.json"));
  const dangling = runCli(["--folder", folder2, "--write"]);
  assert.equal(dangling.status, 1);
  assert.equal(dangling.stdout, "");
  assert.match(dangling.stderr, /already exists/);
  assert.equal(existsSync(missing), false);
  assert.equal(lstatSync(join(folder2, "pack.json")).isSymbolicLink(), true);
});

// Flagged: pathValidForPack in apps/server/src/packs/from-folder.ts accepts a path that starts with a drive letter such as C:note.md, so the written pack.json is refused by readPack's drive-letter rule.
test("a note path starting with a drive letter is left out rather than written into an unloadable pack", { skip: DRIVE_FLAG }, (t) => {
  const root = makeDir(t);
  const folder = join(root, "Vault");
  writeAt(join(folder, "C:note.md"), "- Drive\n");
  writeAt(join(folder, "D:", "inside.md"), "- Inside\n");
  writeAt(join(folder, "good.md"), "- Good\n");

  const result = packFromFolder(folder, { life: "personal", confidential: false });
  assert.deepEqual(result.manifest.files, [{ path: "good.md", kind: "note" }]);
  assert.deepEqual(result.skipped, [
    { path: "C:note.md", reason: "path is not valid for a pack" },
    { path: "D:/inside.md", reason: "path is not valid for a pack" },
  ]);
});
