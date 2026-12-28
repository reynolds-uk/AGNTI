import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  cleanNoteText,
  findListItems,
  packFromFolder,
  parseFrontMatter,
  tagsFromNote,
} from "../src/packs/from-folder.ts";
import { readPack } from "../src/packs/read-pack.ts";
import { importPack } from "../src/packs/import.ts";
import { RecordStore } from "../src/record/record.ts";
import { checkPack } from "../../../packages/shared/src/pack.ts";

const CLI = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "src",
  "packs",
  "from-folder-cli.ts",
);

function makeDir(t: { after: (fn: () => void) => void }, prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeFile(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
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

test("builds a pack.json manifest from a folder of Markdown notes", (t) => {
  const root = makeDir(t, "agnti-from-folder-basic-");
  const folder = join(root, "Garden Notes");
  writeFile(join(folder, "notes.md"), "# Notes\n\n- Buy seeds\n");
  writeFile(join(folder, "plans", "spring.md"), "# Spring\n\n- Plant beans\n");
  writeFile(join(folder, "picture.png"), "not markdown");
  writeFile(join(folder, "notes.txt"), "also not markdown");

  const result = packFromFolder(folder, { life: "personal", confidential: false });
  assert.equal(result.manifest.packVersion, 1);
  assert.equal(result.manifest.name, "Garden Notes");
  assert.equal(result.manifest.life, "personal");
  assert.equal(result.manifest.confidential, false);
  assert.equal("project" in result.manifest, false);
  assert.deepEqual(result.manifest.files, [
    { path: "notes.md", kind: "note" },
    { path: "plans/spring.md", kind: "note" },
  ]);
  assert.equal(checkPack(result.manifest).ok, true);
  assert.deepEqual(result.skipped, []);
});

test("carries the chosen project, life and confidential setting", (t) => {
  const root = makeDir(t, "agnti-from-folder-choice-");
  const folder = join(root, "Notes");
  writeFile(join(folder, "one.md"), "- One\n");

  const result = packFromFolder(folder, {
    project: "Garden Room",
    life: "work",
    confidential: true,
  });
  assert.equal(result.manifest.project, "Garden Room");
  assert.equal(result.manifest.life, "work");
  assert.equal(result.manifest.confidential, true);
  assert.equal(checkPack(result.manifest).ok, true);
});

test("keeps a name with spaces and emoji from the folder", (t) => {
  const root = makeDir(t, "agnti-from-folder-name-");
  const folder = join(root, "My Notes 📝");
  writeFile(join(folder, "one.md"), "- One\n");

  const result = packFromFolder(folder, { life: "personal", confidential: false });
  assert.equal(result.manifest.name, "My Notes 📝");
  assert.equal(checkPack(result.manifest).ok, true);
});

test("clips a very long folder name to the pack limit", (t) => {
  const root = makeDir(t, "agnti-from-folder-longname-");
  const folder = join(root, "n".repeat(120));
  writeFile(join(folder, "one.md"), "- One\n");

  const result = packFromFolder(folder, { life: "personal", confidential: false });
  assert.equal(result.manifest.name.length, 80);
  assert.equal(checkPack(result.manifest).ok, true);
});

test("leaves hidden folders and hidden files out", (t) => {
  const root = makeDir(t, "agnti-from-folder-hidden-");
  const folder = join(root, "Vault");
  writeFile(join(folder, "visible.md"), "- Visible\n");
  writeFile(join(folder, ".obsidian", "workspace.md"), "- Hidden\n");
  writeFile(join(folder, ".git", "notes.md"), "- Hidden\n");
  writeFile(join(folder, ".trash", "old.md"), "- Hidden\n");
  writeFile(join(folder, ".hidden.md"), "- Hidden\n");

  const result = packFromFolder(folder, { life: "personal", confidential: false });
  assert.deepEqual(
    result.manifest.files.map((file) => file.path),
    ["visible.md"],
  );
});

test("does not follow a link that points outside the folder and lists it", (t) => {
  const root = makeDir(t, "agnti-from-folder-link-");
  const folder = join(root, "Vault");
  const outside = join(root, "outside");
  writeFile(join(folder, "real.md"), "- Real note\n");
  writeFile(join(outside, "outside.md"), "- Outside note\n");
  mkdirSync(folder, { recursive: true });
  symlinkSync(join(outside, "outside.md"), join(folder, "linked.md"));
  symlinkSync(outside, join(folder, "linked-folder"));

  const result = packFromFolder(folder, { life: "personal", confidential: false });
  assert.deepEqual(
    result.manifest.files.map((file) => file.path),
    ["real.md"],
  );
  const paths = result.skipped.map((file) => file.path).sort();
  assert.deepEqual(paths, ["linked-folder", "linked.md"]);
  assert.ok(result.skipped.every((file) => /symbolic link/.test(file.reason)));
});

test("a folder with no Markdown files is refused", (t) => {
  const root = makeDir(t, "agnti-from-folder-empty-");
  const folder = join(root, "Empty");
  mkdirSync(folder, { recursive: true });
  writeFile(join(folder, "readme.txt"), "nothing to import");

  assert.throws(
    () => packFromFolder(folder, { life: "personal", confidential: false }),
    /no Markdown files/,
  );
});

test("more files than the limit are left out and listed", (t) => {
  const root = makeDir(t, "agnti-from-folder-count-");
  const folder = join(root, "Many");
  mkdirSync(folder, { recursive: true });
  for (let i = 0; i < 505; i++) {
    writeFileSync(join(folder, `f${String(i).padStart(3, "0")}.md`), "");
  }

  const result = packFromFolder(folder, { life: "personal", confidential: false });
  assert.equal(result.manifest.files.length, 500);
  assert.equal(result.manifest.files[0].path, "f000.md");
  assert.equal(result.manifest.files[499].path, "f499.md");
  assert.equal(result.skipped.length, 5);
  assert.deepEqual(
    result.skipped.map((file) => file.path),
    ["f500.md", "f501.md", "f502.md", "f503.md", "f504.md"],
  );
  assert.ok(result.skipped.every((file) => /500/.test(file.reason)));
});

test("a file over 1 MB is left out and listed while smaller files stay", (t) => {
  const root = makeDir(t, "agnti-from-folder-big-");
  const folder = join(root, "Big");
  writeFile(join(folder, "small.md"), "- Small note\n");
  writeFile(join(folder, "big.md"), "x".repeat(1024 * 1024 + 1));

  const result = packFromFolder(folder, { life: "personal", confidential: false });
  assert.deepEqual(
    result.manifest.files.map((file) => file.path),
    ["small.md"],
  );
  assert.equal(result.skipped.length, 1);
  assert.equal(result.skipped[0].path, "big.md");
  assert.match(result.skipped[0].reason, /1 MB/);
});

test("files past the 20 MB pack limit are left out and listed", (t) => {
  const root = makeDir(t, "agnti-from-folder-total-");
  const folder = join(root, "Total");
  mkdirSync(folder, { recursive: true });
  const oneMb = Buffer.alloc(1024 * 1024, 97);
  for (let i = 0; i < 20; i++) {
    writeFileSync(join(folder, `a${String(i).padStart(2, "0")}.md`), oneMb);
  }
  writeFileSync(join(folder, "z-extra.md"), "one more note");

  const result = packFromFolder(folder, { life: "personal", confidential: false });
  assert.equal(result.manifest.files.length, 20);
  assert.equal(result.skipped.length, 1);
  assert.equal(result.skipped[0].path, "z-extra.md");
  assert.match(result.skipped[0].reason, /20 MB/);
});

test("front matter is skipped and its tags and aliases are read", () => {
  const text = [
    "---",
    "tags:",
    "  - garden",
    "  - plans",
    "aliases: [Shed, \"Back yard\"]",
    "status: open",
    "---",
    "# Notes",
    "",
    "- Keep this line",
  ].join("\n");

  const parts = parseFrontMatter(text);
  assert.deepEqual(parts.tags, ["garden", "plans"]);
  assert.deepEqual(parts.aliases, ["Shed", "Back yard"]);
  assert.equal(parts.properties.status, "open");
  assert.equal(parts.bodyStartLine, 8);
  assert.equal(parts.body.startsWith("# Notes"), true);
  assert.equal(cleanNoteText(text).includes("tags:"), false);
  assert.equal(cleanNoteText(text).includes("- Keep this line"), true);
});

test("wikilinks keep their shown words and embeds keep their file name", () => {
  const text = [
    "See [[Shed Plans]] and [[Garden|the garden plan]].",
    "Embed ![[photos/shed.jpg|300]] and ![[diagram.png]].",
    "Inline `[[Code Link]]` stays as written.",
    "Code block:",
    "```",
    "[[Block Link]]",
    "```",
  ].join("\n");

  const clean = cleanNoteText(text);
  assert.ok(clean.includes("See Shed Plans and the garden plan."));
  assert.ok(clean.includes("Embed shed.jpg and diagram.png."));
  assert.ok(clean.includes("`[[Code Link]]`"));
  assert.ok(clean.includes("[[Block Link]]"));
  assert.equal(clean.includes("[[Shed Plans]]"), false);
  assert.equal(clean.includes("[[Garden|"), false);
});

test("list items understand task boxes, tags, callouts and skip code blocks", () => {
  const text = [
    "---",
    "tags: [garden]",
    "---",
    "# Notes",
    "",
    "- [ ] Buy seeds #todo",
    "- [x] Order canes [[Garden|for the garden]]",
    "  and a second line",
    "* Star item",
    "> [!tip] Callout title",
    "> - not an item inside a callout",
    "```md",
    "- not an item inside code",
    "```",
    "- After code #outdoor",
  ].join("\n");

  const items = findListItems(text);
  assert.deepEqual(
    items.map((item) => item.text),
    [
      "Buy seeds #todo",
      "Order canes for the garden and a second line",
      "Star item",
      "After code #outdoor",
    ],
  );
  assert.ok(items.every((item) => item.kind === "note"));
  assert.equal(items[0].line, 6);
  assert.equal(items[3].line, 15);

  const tags = tagsFromNote(text);
  assert.equal(tags.includes("garden"), true);
  assert.equal(tags.includes("todo"), true);
  assert.equal(tags.includes("outdoor"), true);
  const clean = cleanNoteText(text);
  assert.ok(clean.includes("- Buy seeds #todo"));
  assert.ok(clean.includes("- not an item inside code"));
});

test("the CLI dry run prints the manifest and writes nothing", (t) => {
  const root = makeDir(t, "agnti-from-folder-dry-");
  const folder = join(root, "Notes Folder");
  const note = "# Notes\n\n- A made-up line about cedar cladding.\n";
  writeFile(join(folder, "notes.md"), note);

  const result = runCli([
    "--folder",
    folder,
    "--project",
    "Garden Room",
    "--life",
    "work",
    "--confidential",
  ]);
  assert.equal(result.status, 0, result.stderr);
  const manifest = dryManifest(result.stdout);
  assert.equal(manifest.name, "Notes Folder");
  assert.equal(manifest.project, "Garden Room");
  assert.equal(manifest.life, "work");
  assert.equal(manifest.confidential, true);
  assert.deepEqual(manifest.files, [{ path: "notes.md", kind: "note" }]);
  assert.equal(existsSync(join(folder, "pack.json")), false);
  assert.equal(readFileSync(join(folder, "notes.md"), "utf8"), note);
  assert.match(result.stdout, /next: node apps\/server\/src\/packs\/cli\.ts check /);
  assert.match(result.stdout, /next: node apps\/server\/src\/packs\/cli\.ts .*<data folder>/);
});

test("the CLI --write writes only pack.json and leaves the notes untouched", (t) => {
  const root = makeDir(t, "agnti-from-folder-write-");
  const folder = join(root, "Notes");
  const note = "# Notes\n\n- One made-up line.\n";
  writeFile(join(folder, "notes.md"), note);
  writeFile(join(folder, "sub", "other.md"), "- Another made-up line.\n");

  const result = runCli(["--folder", folder, "--write"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /wrote pack\.json/);
  assert.equal(readFileSync(join(folder, "notes.md"), "utf8"), note);
  assert.equal(readFileSync(join(folder, "sub", "other.md"), "utf8"), "- Another made-up line.\n");
  assert.equal(statSync(join(folder, "pack.json")).mode & 0o777, 0o600);
  assert.deepEqual(readdirSync(folder).sort(), ["notes.md", "pack.json", "sub"]);

  const manifest = JSON.parse(readFileSync(join(folder, "pack.json"), "utf8"));
  assert.equal(checkPack(manifest).ok, true);
});

test("the CLI refuses to overwrite an existing pack.json", (t) => {
  const root = makeDir(t, "agnti-from-folder-existing-");
  const folder = join(root, "Notes");
  writeFile(join(folder, "notes.md"), "- A made-up line.\n");
  const before = '{"keep":"this file exactly as it is"}';
  writeFile(join(folder, "pack.json"), before);

  const result = runCli(["--folder", folder, "--write"]);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /already exists/);
  assert.equal(readFileSync(join(folder, "pack.json"), "utf8"), before);
});

test("the CLI exits 2 for bad usage and 1 for a missing folder, and 0 for help", (t) => {
  const root = makeDir(t, "agnti-from-folder-usage-");
  const folder = join(root, "Notes");
  writeFile(join(folder, "notes.md"), "- A made-up line.\n");

  const help = runCli(["--help"]);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /usage: node .*from-folder-cli\.ts --folder <path>/);
  assert.equal(help.stderr, "");

  const bad: string[][] = [
    [],
    ["--write"],
    ["--folder"],
    ["--folder", folder, "--life", "holiday"],
    ["--folder", folder, "--unknown"],
    ["--folder", folder, "extra"],
  ];
  for (const args of bad) {
    const result = runCli(args);
    assert.equal(result.status, 2, args.join(" "));
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^usage: node /);
  }

  const missing = runCli(["--folder", join(root, "does-not-exist")]);
  assert.equal(missing.status, 1);
  assert.equal(missing.stdout, "");
  assert.match(missing.stderr, /cannot be read/);
});

test("the written pack.json is read, checked and imported into a temporary record", (t) => {
  const root = makeDir(t, "agnti-from-folder-import-");
  const folder = join(root, "Notes");
  writeFile(join(folder, "notes.md"), "# Notes\n\n- First note item.\n- Second note item.\n");
  writeFile(join(folder, "later", "more.md"), "# More\n\n- Another note item.\n");

  const written = runCli([
    "--folder",
    folder,
    "--project",
    "Garden Notes",
    "--life",
    "personal",
    "--confidential",
    "--write",
  ]);
  assert.equal(written.status, 0, written.stderr);

  const manifest = JSON.parse(readFileSync(join(folder, "pack.json"), "utf8"));
  assert.equal(checkPack(manifest).ok, true);
  const pack = readPack(folder);
  assert.equal(pack.name, "Notes");
  assert.equal(pack.project, "Garden Notes");
  assert.equal(pack.life, "personal");
  assert.equal(pack.confidential, true);
  assert.equal(pack.files.length, 2);

  const dataDir = join(root, "data");
  mkdirSync(dataDir, { recursive: true });
  const store = new RecordStore({ path: join(dataDir, "record.sqlite") });
  try {
    const counts = importPack(store, pack);
    assert.deepEqual(counts, { files: 2, items: 3, skipped: 0 });
    assert.deepEqual(store.listProjects(), [
      { id: 1, name: "Garden Notes", life: "personal" },
    ]);

    const hidden = store.search("First note item");
    assert.equal(hidden.length, 0);
    const found = store.search("First note item", { includeConfidential: true });
    assert.equal(found.length, 1);
    assert.equal(found[0].item.text, "First note item.");
    assert.equal(found[0].item.kind, "note");
    assert.equal(found[0].item.projectId, 1);
    assert.equal(found[0].item.confidential, true);
  } finally {
    store.close();
  }
});
