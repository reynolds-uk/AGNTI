// What the notes-folder and pack commands say about lines that do not become items,
// and the refusal of a notes folder inside a repository before anything is written.
import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findListItems, leftOutLine, scanNote } from "../src/packs/from-folder.ts";
import { leftOutLines, readPack } from "../src/packs/read-pack.ts";
import { runCli } from "./run-cli.ts";

const PACKS = resolve(dirname(fileURLToPath(import.meta.url)), "../src/packs");
const FOLDER_CLI = join(PACKS, "from-folder-cli.ts");
const PACK_CLI = join(PACKS, "cli.ts");
const PROSE = "The hedge was cut on a dry day.";

function makeNotes(t: TestContext): { notes: string; data: string } {
  const root = mkdtempSync(join(tmpdir(), "agnti-left-out-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const notes = join(root, "notes");
  mkdirSync(notes);
  writeFileSync(join(notes, "prose.md"), `${PROSE}\n\nThe gate still sticks.\n`);
  writeFileSync(join(notes, "mixed.md"), "# Shed\n\nA paragraph.\n\n- One bullet\n  that carries on\n1. One numbered line\n");
  writeFileSync(join(notes, "bullets.md"), "- Only a bullet\n");
  return { notes, data: join(root, "data") };
}

const PROSE_LINE = "prose.md: 0 items, 2 lines left out because they are not bullet points or numbered lines";
const MIXED_LINE = "mixed.md: 2 items, 2 lines left out because they are not bullet points or numbered lines";

test("a note counts the lines with words in them that become no item, and its items stay the same", () => {
  const text = [
    "---", "tags: [garden]", "---",
    "# Heading", "", "Prose.", "> Quoted", "---", "- [ ] A task", "  carried on", "* Star", "2) Number",
    "```", "code", "", "```", "-", "Last words",
  ].join("\n");
  const note = scanNote(text);
  assert.deepEqual(note.items.map((item) => item.text), ["A task carried on", "Star", "Number"]);
  assert.deepEqual(note.items, findListItems(text));
  // The heading, the paragraph, the quoted line, the code line and the last line.
  assert.equal(note.leftOut, 5);
  assert.equal(scanNote("- a\n- b\n").leftOut, 0);
  assert.equal(scanNote("").leftOut, 0);
});

test("the line for a file has counts, one or many, and no line when nothing was lost", () => {
  assert.equal(leftOutLine("a.md", 3, 0), null);
  assert.equal(leftOutLine("a.md", 1, 1), "a.md: 1 item, 1 line left out because it is not a bullet point or a numbered line");
  assert.equal(leftOutLine("a.md", 0, 2, null), 'a.md: 0 items, 2 lines left out because they do not start with "- "');
  assert.equal(leftOutLine("a\nb.md", 0, 1)?.startsWith("a b.md: "), true);
});

test("the dry run, the write, the check and the load each say what each file loses", (t) => {
  const { notes, data } = makeNotes(t);
  const dry = runCli(FOLDER_CLI, ["--folder", notes]);
  assert.equal(dry.status, 0, dry.stderr);
  assert.deepEqual(dry.stderr.trim().split("\n"), [MIXED_LINE, PROSE_LINE]);
  assert.equal(existsSync(join(notes, "pack.json")), false);

  const written = runCli(FOLDER_CLI, ["--folder", notes, "--write"]);
  assert.equal(written.status, 0, written.stderr);
  assert.deepEqual(written.stderr.trim().split("\n"), [MIXED_LINE, PROSE_LINE]);

  const checked = runCli(PACK_CLI, ["check", notes]);
  assert.equal(checked.status, 0, checked.stderr);
  assert.equal(checked.stdout, `pack notes: 3 files, 3 items\n${MIXED_LINE}\n${PROSE_LINE}\nready to load\n`);

  const loaded = runCli(PACK_CLI, [notes, data]);
  assert.equal(loaded.status, 0, loaded.stderr);
  assert.equal(loaded.stdout, `pack notes: 3 files, 3 items, 0 unchanged\n${MIXED_LINE}\n${PROSE_LINE}\n`);

  const again = runCli(PACK_CLI, [notes, data]);
  assert.equal(again.stdout, "pack notes: 0 files, 0 items, 3 unchanged\n");
  for (const run of [dry, written, checked, loaded]) {
    assert.equal(`${run.stdout}${run.stderr}`.includes(PROSE), false);
  }
});

test("a pack read as written says its own rule for what starts an item", (t) => {
  const { notes } = makeNotes(t);
  writeFileSync(join(notes, "pack.json"), JSON.stringify({
    packVersion: 1, name: "As written", life: "personal", confidential: false,
    files: [{ path: "mixed.md", kind: "note" }, { path: "bullets.md", kind: "note" }],
  }));
  assert.deepEqual(leftOutLines(readPack(notes)), [
    'mixed.md: 1 item, 3 lines left out because they do not start with "- "',
  ]);
});

test("a notes folder inside a repository is refused before pack.json is written", (t) => {
  const { notes } = makeNotes(t);
  mkdirSync(join(dirname(notes), ".git"));
  for (const extra of [["--write"], []]) {
    const run = runCli(FOLDER_CLI, ["--folder", notes, ...extra]);
    assert.equal(run.status, 1);
    assert.equal(run.stdout, "");
    assert.equal(
      run.stderr.trim(),
      "the notes folder is inside a repository; move or copy the notes folder outside any repository and run again",
    );
    assert.equal(existsSync(join(notes, "pack.json")), false);
  }
  assert.equal(readFileSync(join(notes, "bullets.md"), "utf8"), "- Only a bullet\n");
});
