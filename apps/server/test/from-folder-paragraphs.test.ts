// Paragraphs read as notes, only when asked: what joins, what stays out, and that lists are read as before.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { leftOutLine, packFromFolder, scanNote, fileOfPassage, passageOf } from "../src/packs/from-folder.ts";
import { readPack } from "../src/packs/read-pack.ts";
import { runCli } from "./run-cli.ts";

const read = (text: string) => scanNote(text, "note", { paragraphs: true });
const words = (text: string) => read(text).items.map((item) => item.text);

test("a paragraph is one note, its wrapped lines joined, with its first line's number", () => {
  assert.deepEqual(read("# Title\n\nOne thought\nover two lines.\n\nAnother.\n"), {
    items: [
      { line: 3, kind: "note", text: "One thought over two lines.", heading: "Title" },
      { line: 6, kind: "note", text: "Another.", heading: "Title" },
    ],
    leftOut: 0,
  });
  assert.deepEqual(words("One\r\ntwo\r\n\r\nThree"), ["One two", "Three"]);
  assert.deepEqual(words("One\n   \nTwo"), ["One", "Two"], "a line of spaces is an empty line");
});

test("links, emphasis and wikilinks read as their words, even across a wrapped line", () => {
  assert.deepEqual(words("Ask [[People/Sam|Sam]] about **the\nold sink** and [the\nplan](https://example.com)."),
    ["Ask Sam about the old sink and the plan."]);
});

test("headings, rules, code, front matter, pictures alone and link addresses are not notes", () => {
  const nothing: [string, number][] = [
    ["# One\n## Two ##\n", 0],
    ["Costs\n=====\n", 0],
    ["Costs\n---\n", 0],
    ["---\n***\n___\n", 0],
    ["| a | b |\n|---|---|\n", 0],
    ["```\nconst a = 1;\n\nb\n```\n", 2],
    ["~~~\ncode\n~~~\n", 1],
    ["---\ntitle: x\ntags: [a]\n---\n", 0],
    ["![The door](door.jpg)\n", 1],
    ["![[plan.png]] ![x](y.png)\n", 1],
    ["[![Alt](a.png)](https://example.com)\n", 1],
    ["[id]: https://example.com\n", 1],
    ["\n\n  \n", 0],
    ["%%hidden on purpose%%\n", 1],
  ];
  for (const [text, leftOut] of nothing) assert.deepEqual(read(text), { items: [], leftOut }, JSON.stringify(text));
});

test("what only looks like one of those is still a note", () => {
  assert.deepEqual(words("#tag is not a heading"), ["#tag is not a heading"]);
  assert.deepEqual(words("Either this | or that"), ["Either this | or that"]);
  assert.deepEqual(words("The door ![photo](a.jpg) is green"), ["The door photo is green"]);
  assert.deepEqual(words("[Sam]: are you coming?"), ["[Sam]: are you coming?"]);
  const long = "A whole paragraph on one line. ".repeat(5).trim();
  assert.deepEqual(words(`${long}\n---\n`), [long], "a long line over a rule is not a title");
  assert.deepEqual(words("One\ntwo\n---\n"), ["One two"]);
  assert.deepEqual(words("| a |\n|---|\nAfter the table"), ["After the table"]);
});

test("a quoted block's words come in without its marks", () => {
  assert.deepEqual(words("Before\n> [!note] The agent\n> says March.\n>\n> - Chain free\n> - [ ] Ring back\nAfter"),
    ["Before", "The agent says March.", "Chain free", "Ring back", "After"]);
  assert.deepEqual(read("> # Heading\n"), { items: [], leftOut: 0 });
});

test("lists give the same notes with and without paragraphs", () => {
  const text = "Intro\n- One\n  carries on\n    - Nested\nloose words\n\n  after\n1. First\n2) Second\n* [ ] Task\n- \n\nEnd";
  const lists = scanNote(text).items;
  assert.deepEqual(lists.map((item) => item.text), ["One carries on", "Nested", "First", "Second", "Task"]);
  const both = read(text).items;
  assert.deepEqual(both.filter((item) => lists.some((one) => one.line === item.line)), lists.map((item) => (item.text === "Task" ? { ...item, text: "To do: Task" } : item)), "and a task says whether it is done");
  assert.deepEqual(both.filter((item) => !lists.some((one) => one.line === item.line)).map((item) => item.text),
    ["Intro", "loose words", "after", "End"]);
});

test("without the choice nothing changes: paragraphs are left out and counted", () => {
  assert.deepEqual(scanNote("One\ntwo\n\n- Three\n> four"), { items: [{ line: 4, kind: "note", text: "Three", heading: null }], leftOut: 3 });
  assert.match(leftOutLine("a.md", 0, 2)!, /not bullet points or numbered lines$/);
  assert.equal(leftOutLine("a.md", 1, 2, "paragraphs"), "a.md: 1 item, 2 lines left out because they are code, pictures or the addresses of links");
});

test("the folder command reads paragraphs only behind --paragraphs", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agnti-paragraphs-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, "a.md"), "# Title\n\nA thought.\n\n- A bullet\n");
  const options = { life: "work" as const, confidential: false };
  assert.equal(packFromFolder(root, options).manifest.readAs, "notes");
  assert.equal(packFromFolder(root, { ...options, paragraphs: false }).manifest.readAs, "notes");
  assert.throws(() => packFromFolder(root, { ...options, paragraphs: "yes" as unknown as boolean }), /paragraphs must be true or false/);

  const cli = fileURLToPath(new URL("../src/packs/from-folder-cli.ts", import.meta.url));
  const plain = runCli(cli, ["--folder", root]);
  assert.match(plain.stdout, /"readAs": "notes"/);
  assert.equal(runCli(cli, ["--folder", root, "--paragraphs", "--paragraphs"]).status, 2);
  const made = runCli(cli, ["--folder", root, "--paragraphs", "--write"]);
  assert.equal(made.status, 0);
  assert.doesNotMatch(made.stderr, /left out/);
  assert.equal((JSON.parse(readFileSync(join(root, "pack.json"), "utf8")) as { readAs: string }).readAs, "paragraphs");
  assert.deepEqual(readPack(root).files[0].items.map((item) => item.text), ["A thought.", "A bullet"]);
});

test("a table's rows are notes, each cell under the name of its column", () => {
  assert.deepEqual(words("| Job | State | Left |\n|:--|---|--:|\n| Kitchen | Finished | |\n| **Window** | Ordered. | Fit `a|b` \\| more |\n"),
    ["Kitchen. State: Finished", "Window. State: Ordered. Left: Fit `a|b` | more"]);
  assert.deepEqual(words("a | b\n--- | ---\nc | d\n\nAfter"), ["c. b: d", "After"]);
  assert.deepEqual(words("| no | names |\n| at | all |"), ["no. names", "at. all"]);
});

test("each note knows the headings it stands under, without the one title of the whole file", () => {
  const at = (text: string) => read(text).items.map((i) => [i.text, i.heading]);
  assert.deepEqual(at("Top\n\n# Plan\n\nOne\n\n## Next ##\n\n- Two\n\n### **Soon**\n\nThree\n\n## Later\n\nFour\n"),
    [["Top", null], ["One", "Plan"], ["Two", "Next"], ["Three", "Next › Soon"], ["Four", "Later"]]);
  assert.deepEqual(at("Costs\n=====\n\nOne\n\nRent\n---\n\nTwo"), [["One", "Costs"], ["Two", "Rent"]]);
  assert.equal(read(`# ${"long ".repeat(200)}\n\nOne`).items[0]!.heading!.length <= 200, true);
});

test("a place gives its file's name back, whatever the headings are", () => {
  assert.equal(passageOf("a/b.md", { line: 4, heading: "Next: soon › 3:15" }), "a/b.md › Next: soon › 3:15:4");
  assert.equal(fileOfPassage("a/b.md › Next: soon › 3:15:4"), "a/b.md");
  assert.equal(fileOfPassage("a/b.md:4"), "a/b.md");
  assert.equal(fileOfPassage("said in passing"), null);
});
