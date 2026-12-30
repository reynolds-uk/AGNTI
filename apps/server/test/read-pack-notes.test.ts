// T82-01: a pack made from a folder of notes is read by the notes rules; every other pack
// is read exactly as before.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readPack } from "../src/packs/read-pack.ts";
import { packFromFolder } from "../src/packs/from-folder.ts";
import { runPackCheckCli } from "../src/packs/cli.ts";

type T = { after: (fn: () => void) => void };

function makeDir(t: T): string {
  const dir = mkdtempSync(join(tmpdir(), "agnti-pack-notes-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writePack(t: T, text: string, extra: Record<string, unknown> = {}, kind = "note"): string {
  const dir = makeDir(t);
  writeFileSync(join(dir, "notes.md"), text);
  writeFileSync(
    join(dir, "pack.json"),
    JSON.stringify({
      packVersion: 1,
      name: "Notes pack",
      life: "personal",
      confidential: false,
      ...extra,
      files: [{ path: "notes.md", kind }],
    }),
  );
  return dir;
}

const words = (dir: string) => readPack(dir).files[0].items.map((item) => item.text);

const NOTES = [
  "- [ ] Ring the plumber",
  "- [x] Order the worktop",
  "- [X] Pay the deposit",
  "- See [[Kitchen plan]] before Friday",
  "- Ask [[People/Sam Carter|Sam]] about the quote",
  "- Photo: ![[attachments/worktop.png]]",
  "* A star starts an item",
  "+ A plus starts an item",
  "- Run `[[not a link]]` as written",
  "- ![[ ]]",
  "",
].join("\n");

test("notes: a task box is dropped and the words are kept", (t) => {
  const got = words(writePack(t, NOTES, { readAs: "notes" }));
  assert.deepEqual(got.slice(0, 3), ["Ring the plumber", "Order the worktop", "Pay the deposit"]);
});

test("notes: a wikilink reads as its page or its shown words", (t) => {
  const got = words(writePack(t, NOTES, { readAs: "notes" }));
  assert.equal(got[3], "See Kitchen plan before Friday");
  assert.equal(got[4], "Ask Sam about the quote");
});

test("notes: an embed reads as its file's name", (t) => {
  const got = words(writePack(t, NOTES, { readAs: "notes" }));
  assert.equal(got[5], "Photo: worktop.png");
});

test("notes: a star and a plus start an item too", (t) => {
  const got = words(writePack(t, NOTES, { readAs: "notes" }));
  assert.deepEqual(got.slice(6, 8), ["A star starts an item", "A plus starts an item"]);
});

test("notes: inline code is kept as written", (t) => {
  const got = words(writePack(t, NOTES, { readAs: "notes" }));
  assert.equal(got[8], "Run `[[not a link]]` as written");
});

test("notes: an item left with no words is not kept", (t) => {
  const got = words(writePack(t, NOTES, { readAs: "notes" }));
  assert.equal(got.length, 9);
  assert.ok(got.every((text) => text.trim() !== ""));
});

test("notes: each item keeps its true line and its file entry's kind", (t) => {
  const dir = writePack(
    t,
    "---\ntitle: Kitchen\n---\n\n- [ ] First\n\n```\n- not an item\n```\n- [[Second]]\n",
    { readAs: "notes" },
    "decision",
  );
  assert.deepEqual(readPack(dir).files[0].items, [
    { file: "notes.md", line: 5, kind: "decision", text: "First" },
    { file: "notes.md", line: 10, kind: "decision", text: "Second" },
  ]);
});

test("without the key the same file is read exactly as written", (t) => {
  const got = words(writePack(t, NOTES));
  assert.deepEqual(got, [
    "[ ] Ring the plumber",
    "[x] Order the worktop",
    "[X] Pay the deposit",
    "See [[Kitchen plan]] before Friday",
    "Ask [[People/Sam Carter|Sam]] about the quote",
    "Photo: ![[attachments/worktop.png]]",
    "Run `[[not a link]]` as written",
    "![[ ]]",
  ]);
});

test("without the key an item AGNTI wrote reads back the same, marks and all", (t) => {
  const text = "- The note said [[Page]] and [ ] and ![[file.png]]\n- [ ] kept whole\n";
  assert.deepEqual(words(writePack(t, text)), [
    "The note said [[Page]] and [ ] and ![[file.png]]",
    "[ ] kept whole",
  ]);
});

test("any other value for the key is refused in plain words", (t) => {
  for (const bad of ["words", "", "Notes", true, 1, null, ["notes"]]) {
    const dir = writePack(t, "- One\n", { readAs: bad });
    assert.throws(() => readPack(dir), { message: 'pack.json readAs must be "notes" or "paragraphs"' });
  }
});

test("a pack made from a folder of notes says so, and loads as plain words", (t) => {
  const dir = makeDir(t);
  writeFileSync(join(dir, "kitchen.md"), "# Kitchen\n\n- [ ] Ring [[Sam Carter|Sam]]\n- ![[plan.pdf]] is the drawing\n");
  const made = packFromFolder(dir, { life: "personal", confidential: false });
  assert.equal(made.manifest.readAs, "notes");
  writeFileSync(join(dir, "pack.json"), JSON.stringify(made.manifest, null, 2));
  assert.deepEqual(words(dir), ["Ring Sam", "plan.pdf is the drawing"]);
});

test("the check command counts a notes pack's items and says it is ready", (t) => {
  const dir = writePack(t, NOTES, { readAs: "notes" });
  const result = runPackCheckCli(dir);
  assert.equal(result.ready, true);
  assert.deepEqual(result.lines, ["pack Notes pack: 1 files, 9 items", "ready to load"]);
});

test("the check command says how to mend a wrong value", (t) => {
  const dir = writePack(t, "- One\n", { readAs: "obsidian" });
  const result = runPackCheckCli(dir);
  assert.equal(result.ready, false);
  assert.deepEqual(result.lines.slice(1), [
    'problem: readAs must be "notes" or "paragraphs"; set "readAs" to "notes" or "paragraphs" in pack.json, or remove it to read the files as written',
  ]);
});

test("the check command names the key among those allowed", (t) => {
  const dir = writePack(t, "- One\n", { colour: "blue" });
  const result = runPackCheckCli(dir);
  assert.equal(result.ready, false);
  assert.match(result.lines.join("\n"), /allowed keys are packVersion, name, project, life, confidential, readAs and files/);
});

test("the exporter never writes the key, so what AGNTI wrote reads back as written", () => {
  const source = readFileSync(new URL("../src/packs/export.ts", import.meta.url), "utf8");
  assert.equal(source.includes("readAs"), false);
});

test("an item that begins with a link keeps the link's words", (t) => {
  const dir = writePack(t, "- [[Kitchen plan]] needs updating\n- [[Kitchen plan|The plan]] is old\n- [a](https://example.com) is a link\n- [x] Ring the plumber\n", { readAs: "notes" });
  const read = words(dir);
  assert.deepEqual(read.slice(0, 3), ["Kitchen plan needs updating", "The plan is old", "a is a link"]);
  assert.match(read[3]!, /Ring the plumber$/);
});

test("the check finds an item that is too long to load, and names its file and line", (t) => {
  const dir = writePack(t, `- One.\n- ${"x".repeat(20_001)}\n`, { readAs: "notes" });
  const result = runPackCheckCli(dir);
  assert.equal(result.ready, false);
  assert.match(result.lines.join("\n"), /problem: notes\.md, line 2: text must be at most 20000 characters/);
});

test("notes: a line of thousands of brackets is refused with the file's name, and not read for minutes", (t) => {
  assert.throws(() => readPack(writePack(t, `- ${"[".repeat(200_000)}`, { readAs: "notes" })), /thousands of brackets.*notes\.md/);
});
