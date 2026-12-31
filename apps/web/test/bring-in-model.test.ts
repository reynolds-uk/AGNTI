// Bringing in notes: what the sheet reads, refuses and says.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as M from "../src/bring-in-model.ts";
import type { BringInFile } from "../../../packages/shared/src/bring-in.ts";
import { states } from "../src/gallery/bring-in-data.ts";

const source = (name: string) => readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8");
const report = (name: string, notes: number, more: Partial<BringInFile> = {}): BringInFile =>
  ({ name, notes, leftOut: 0, tooLong: 0, already: 0, why: null, ...more });
const bytes = (words: string) => new TextEncoder().encode(words);
const pick = (name: string, data: Uint8Array, size = data.length) =>
  ({ name, size, arrayBuffer: async () => data.slice().buffer as ArrayBuffer });

test("files are read as text, and one that is not text is left out rather than kept as rubbish", async () => {
  const chosen = await M.readChosen([
    pick("a.md", bytes("- Café")),
    pick("photo.jpg", bytes("x")),
    pick("b.txt", new Uint8Array([0xff, 0xfe, 0x2d, 0, 0x20, 0, 0x41, 0])),
    pick("really-a-photo.md", new Uint8Array([0xff, 0xd8, 0xff, 0xe0])),
    pick("big.md", bytes("x"), 1024 * 1024 + 1),
    { name: "gone.md", size: 4, arrayBuffer: async () => { throw new Error("gone"); } },
  ]);
  assert.deepEqual(chosen.files, [{ name: "a.md", text: "- Café" }, { name: "b.txt", text: "- A" }]);
  assert.deepEqual(chosen.reports.map((one) => one.why), [null, "kind", null, "unreadable", "big", "unreadable"]);
  const merged = M.withReports(chosen, [report("a.md", 1), report("b.txt", 2)]);
  assert.deepEqual(merged.reports.map((one) => [one.name, one.notes]),
    [["a.md", 1], ["photo.jpg", 0], ["b.txt", 2], ["really-a-photo.md", 0], ["big.md", 0], ["gone.md", 0]]);
});

test("too many files, or too much together, is said before anything is read", () => {
  const files = (count: number, size: number, name = "a.md") => Array.from({ length: count }, () => ({ name, size }));
  assert.equal(M.tooMuchWords(files(200, 10)), null);
  assert.match(M.tooMuchWords(files(1000, 10))!, /^You chose 1,000 files, and up to 200 come in at a time\./);
  assert.match(M.tooMuchWords(files(6, 1024 * 1024))!, /^Those files come to 6 MB, and up to 5 MB comes in at a time\./);
  assert.equal(M.tooMuchWords(files(6, 1024 * 1024, "film.mov")), null, "files that stay out anyway are not counted");
});

test("the summary, each row and the reason are plain whole words", () => {
  const files = [report("a.md", 1200, { leftOut: 2 }), report("b.md", 1), report("c.jpg", 0, { why: "kind" })];
  assert.equal(M.summaryWords(files), "1,201 notes from 2 files");
  assert.equal(M.summaryWords([report("a.md", 1)]), "1 note from 1 file");
  assert.equal(M.summaryWords([report("a.md", 0, { leftOut: 3 })]), "Nothing to bring in");
  assert.equal(M.summaryWords([report("a.md", 0, { why: "same" })]), "Nothing new to bring in");
  assert.equal(M.fileWords(files[0]!), "2 lines left out");
  assert.equal(M.fileWords(files[1]!), null);
  assert.equal(M.fileWords(files[2]!), "Left out, because it is not a text or Markdown file.");
  assert.equal(M.fileWords(report("a.md", 0)), "There is nothing written in it.");
  assert.equal(M.fileWords(report("a.md", 1, { leftOut: 1, tooLong: 1, already: 1 })),
    "1 line left out, 1 note too long to keep, 1 note already here");
  assert.match(M.leftOutWords(files)!, /^The lines left out are code or pictures\. Your files stay as they are\.$/);
  assert.match(M.leftOutWords([report("a.md", 0, { leftOut: 3 })])!, /^There are only headings, code or pictures here/);
  assert.doesNotMatch(M.leftOutWords([report("a.md", 0, { leftOut: 1, tooLong: 1 })])!, /There are only/);
  assert.match(M.BRING_IN_LINE, /Each paragraph, bullet point and table row becomes a note/);
  assert.equal(M.leftOutWords([report("a.md", 1)]), null);
  assert.equal(M.bringInLabel(1), "Bring in 1 note");
  assert.equal(M.savedWords(1, "Kitchen"), "1 note is in Kitchen.");
  assert.equal(M.savedWords(23, "Kitchen"), "23 notes are in Kitchen.");
  assert.match(M.savedLine(2, true), /confidential/);
});

test("the notes start from the project they were opened in, one of the same name, or a new one", () => {
  const projects = [{ id: 4, name: "Kitchen", life: "personal" as const }];
  assert.equal(M.suggestedName([report("Kitchen.md", 3), report("x.jpg", 0, { why: "kind" })]), "Kitchen");
  assert.equal(M.suggestedName([report("a.md", 3), report("b.md", 1)]), "My notes");
  assert.equal(M.suggestedName([report(".md", 3)]), "My notes");
  assert.equal(M.suggestedName([report("wall.md", 3)], [{ name: "wall.md", text: "# Garden wall\n\n## Bricks\n\nAbout 400." }]), "Garden wall");
  assert.equal(M.suggestedName([report("wall.md", 3)], [{ name: "wall.md", text: "# One\n\nx\n\n# Two\n\ny" }]), "wall", "several titles name parts of it, not the whole");
  assert.equal(M.firstPlace(9, "Kitchen", projects).projectId, 9);
  assert.equal(M.firstPlace(null, "Kitchen", projects).projectId, 4);
  assert.deepEqual(M.firstPlace(null, "Garden", projects), { projectId: null, name: "Garden", life: "work" });
  assert.equal(M.placeWhy({ projectId: null, name: "  ", life: "work" }), M.BRING_IN_NAME_WHY);
  assert.equal(M.placeWhy({ projectId: null, name: "x".repeat(81), life: "work" }), M.BRING_IN_NAME_LONG_WHY);
  assert.equal(M.placeWhy({ projectId: 4, name: "", life: "work" }), null);
});

test("a file's words are never written to the browser's storage, and go when the sheet closes", () => {
  for (const name of ["bring-in.tsx", "bring-in-model.ts"]) {
    assert.doesNotMatch(source(name), /localStorage|sessionStorage|indexedDB|device-store|last-good|caches\./, name);
  }
  assert.match(source("bring-in.tsx"), /window\.removeEventListener\("drop", drop\);\s*reset\(\);/);
});

test("a file dropped anywhere while the sheet is open is read, never opened in place of the app", () => {
  const sheet = source("bring-in.tsx");
  assert.match(sheet, /const drop = [\s\S]*?event\.preventDefault\(\);/);
  assert.match(sheet, /const drag = [\s\S]*?event\.preventDefault\(\);/);
});

test("the gallery has each state the sheet can be in, once, with one lead", () => {
  const names = states.map((state) => state.state);
  assert.equal(new Set(names).size, names.length);
  assert.equal(states.filter((state) => state.lead).length, 1);
  for (const name of ["Nothing chosen", "Reading", "Ready", "Some left out", "Too much", "Saving", "Saved", "Refused", "Offline"]) {
    assert.ok(names.includes(name), name);
  }
  for (const state of states) assert.match(state.note ?? "", /^[A-Z][^!]*\.$/, state.state);
});

test("what a file has to do with the projects is said in whole words", () => {
  assert.equal(M.fileWords(report("a.md", 2, { elsewhere: 2 })), "Also in another project");
  assert.equal(M.fileWords(report("a.md", 3, { already: 1, elsewhere: 2 })), "1 note already here, 2 also in another project");
  assert.equal(M.fileWords(report("a.md", 0, { why: "same" })), "Already here.");
  assert.equal(M.knownIn([report("a.md", 0, { why: "same" })]), true);
  assert.equal(M.knownIn([report("a.jpg", 0, { why: "kind" })]), false);
  // A heading that only says what kind of list it is does not name a project.
  assert.equal(M.suggestedName([report("Mill Lane.md", 1)], [{ name: "Mill Lane.md", text: "# To do\n- One" }]), "Mill Lane");
  const projects = [{ id: 1, name: "Allotment", life: "personal" as const }, { id: 2, name: "Mill Lane", life: "work" as const }];
  assert.equal(M.firstPlace(null, "Mill Lane", projects, 1).projectId, 2, "the project of that name comes before the one that has the files");
  assert.equal(M.firstPlace(null, "Other", projects, 1).projectId, 1);
  assert.equal(M.firstPlace(null, "Other", projects, 9).projectId, null);
  assert.equal(M.projectCalled(projects, "mill lane")?.id, 2);
});

test("a day that moved is shown with both days, and a confidential one without its old day", () => {
  const moved = (count: number, from: string | null = "2027-01-05") => report("a.md", count, { moved: { count, first: [{ text: "Review pricing", from, to: "2027-01-07" }] } });
  assert.equal(M.movedIn([report("a.md", 1)]), null);
  assert.deepEqual(M.movedIn([moved(1)]), { title: "One promise has another day now", rows: [{ text: "Review pricing", line: "Was 5th January, now 7th January" }], rest: null });
  assert.equal(M.movedIn([moved(1, null)])!.rows[0]!.line, "Now 7th January");
  assert.deepEqual([M.movedIn([moved(3)])!.title, M.movedIn([moved(3)])!.rest], ["3 promises have another day now", "And 2 more."]);
  assert.match(M.movedLine(1, false), /stays in its history/);
  assert.match(M.movedLine(2, true), /Both days stand/);
  assert.equal(M.overdueWords([report("a.md", 1)]), null);
  assert.equal(M.overdueWords([report("a.md", 4, { overdue: 4 })]), "4 open to-dos have a day that has gone by");
});
