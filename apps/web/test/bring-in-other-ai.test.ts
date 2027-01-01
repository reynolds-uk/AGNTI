import { test } from "node:test";
import assert from "node:assert/strict";
import { asFiles, bareAnswer, lifeOf, partsOf, questionFor, readChosen, suggestedName } from "../src/bring-in-model.ts";
import { scanNote } from "../../server/src/packs/from-folder.ts";

const TWO = "# Harbour Cafe\n\n## Decisions\n- No delivery before April.\n\n# Field guide\n## Where it stands\n- It has 96 pages.\n";

test("the question asks about one project or about all of them, and never for secrets", () => {
  assert.match(questionFor(null), /one part for each project/);
  assert.match(questionFor("Harbour Cafe"), /my project "Harbour Cafe"/);
  assert.doesNotMatch(questionFor("Harbour Cafe"), /one part for each/);
  assert.match(questionFor(null), /# Name of the project \(work\)\n# Name of another one \(personal\)\n# About me \(personal\)/);
  for (const q of [questionFor(null), questionFor("x")]) assert.match(q, /Leave out passwords, keys and account numbers/);
});

test("an answer in a code block, with talk round it, is read without them", () => {
  assert.equal(bareAnswer(`Here is what I know:\n\n\`\`\`markdown\n${TWO}\`\`\`\n\nTell me if you want more.`), TWO.trim());
  assert.equal(bareAnswer("````\r\n# A\r\n```js\r\nx\r\n```\r\nlong enough to be most of it\r\n````"), "# A\n```js\nx\n```\nlong enough to be most of it");
  const small = "- One thing that is long enough to be most of what was written here.\n```\nx\n```\n- Another.";
  assert.equal(bareAnswer(small), small);
});

test("each top heading is a project; one, or none, is all one piece", () => {
  assert.deepEqual(partsOf(TWO).map((p) => p.title), ["Harbour Cafe", "Field guide"]);
  assert.match(partsOf(TWO)[0]!.text, /^## Decisions\n- No delivery/);
  assert.deepEqual(partsOf("# **Cafe**\n- a\n# Empty\n# Guide #\n- b\n# cafe\n- c").map((p) => [p.title, p.text]), [["Guide", "- b"], ["Cafe", "- a\n- c"]]);
  assert.deepEqual(partsOf("# Cafe\n- a"), [{ title: "Cafe", text: "- a" }]);
  assert.deepEqual(partsOf("- a\n- b"), [{ title: "", text: "- a\n- b" }]);
  assert.deepEqual(partsOf("Hello.\n# A\n- a\n# B\n- b")[0], { title: "A", text: "Hello.\n\n- a" });
  assert.deepEqual(partsOf("  \n"), []);
});

test("the parts go the way of files, and their lines become notes with their heading", async () => {
  const chosen = await readChosen(asFiles([...partsOf(TWO), { title: "Sales/Marketing", text: "- x" }]));
  assert.deepEqual(chosen.files.map((f) => f.name), ["Harbour Cafe, from another AI.md", "Field guide, from another AI.md", "Sales and Marketing, from another AI.md"]);
  assert.deepEqual(scanNote(chosen.files[0]!.text, "note", { paragraphs: true }).items.map((n) => [n.heading, n.text]), [["Decisions", "No delivery before April."]]);
  const only = { notes: 1, leftOut: 0, tooLong: 0, already: 0, why: null };
  assert.equal(suggestedName([{ ...only, name: "Cafe, from another AI.md" }]), "Cafe", "the project is called what it is called");
  assert.equal(suggestedName([{ ...only, name: asFiles([{ title: "", text: "- a" }])[0]!.name }]), "My notes");
});

test("the part of life after a name is read and is no part of the name", () => {
  const two = partsOf("# Harbour Cafe (work)\n## Facts\n- a\n# Allotment (Personal)\n## Facts\n- b");
  assert.deepEqual(two.map((p) => [p.title, p.life]), [["Harbour Cafe", "work"], ["Allotment", "personal"]]);
  assert.deepEqual(partsOf("# Allotment (personal)\n- b"), [{ title: "Allotment", text: "- b", life: "personal" }]);
  assert.deepEqual([lifeOf("About me"), lifeOf("Cafe")], ["personal", "work"]);
});

test("a short block that holds the answer is taken out of longer talk, and a small one in an answer is left where it is", () => {
  const talk = (block: string): string => `Here is what I know of your work, as far as you told me:\n\n\`\`\`markdown\n${block}\n\`\`\`\n\nTell me if you want more.`;
  assert.deepEqual(partsOf(talk("# Harbour Cafe\n- No delivery before April.")), [{ title: "Harbour Cafe", text: "- No delivery before April." }]);
  const code = "# Cafe\n- Start the till like this, and wait until the light on it is green before you do anything else:\n```sh\n# first\nrun till\n```\n- Then open.";
  assert.equal(bareAnswer(code), code);
  assert.equal(bareAnswer(talk("run till")), talk("run till"));
});

// Shapes written for this test, not answers of a real AI.
test("projects are found wherever the AI put their names", () => {
  const two = [{ title: "Cafe", text: "### Decisions\n- a" }, { title: "Boats", text: "### Facts\n- b" }];
  assert.deepEqual(partsOf("## Cafe\n### Decisions\n- a\n## Boats\n### Facts\n- b"), two);
  assert.deepEqual(partsOf("# What I know about your work\n\n## 1. Cafe\n### Decisions\n- a\n## Project: Boats\n### Facts\n- b"), two);
  assert.deepEqual(partsOf("# Decisions\n- a\n# Facts\n- b"), [{ title: "", text: "# Decisions\n- a\n# Facts\n- b" }], "the headings asked for are no projects");
});

test("a code block for each project is read as one answer", () => {
  assert.deepEqual(partsOf("Here:\n\n```markdown\n# Cafe\n- One that is long.\n```\n\nAnd the other:\n\n```markdown\n# Boats\n- Another that is long.\n```\nDone."), [{ title: "Cafe", text: "- One that is long." }, { title: "Boats", text: "- Another that is long." }]);
});
