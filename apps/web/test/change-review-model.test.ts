import test from "node:test";
import assert from "node:assert/strict";
import {
  REVIEW_MARKS,
  REVIEW_NOTE_COUNT_FROM,
  REVIEW_NOTE_LIMIT,
  changeFiles,
  changeNote,
  changeSummary,
  hunkHeading,
  markLine,
  normalizeReviewMark,
  pathParts,
  reviewMarkSend,
  reviewNote,
  reviewNoteCount,
  reviewNoteRows,
  toggleReviewMark,
} from "../src/change-review-model.ts";
import type { DiffFile, DiffHunk, DiffLine, ParsedDiff } from "../src/change-review-model.ts";

function line(
  kind: DiffLine["kind"],
  text: string,
  oldLine: number | null,
  newLine: number | null,
): DiffLine {
  return { kind, text, oldLine, newLine };
}

function hunk(header: string, lines: DiffLine[]): DiffHunk {
  return { header, lines };
}

function file(over: Partial<DiffFile> = {}): DiffFile {
  return {
    path: "src/app/main.ts",
    oldPath: null,
    change: "changed",
    added: 1,
    removed: 0,
    binary: false,
    hunks: [],
    cut: false,
    ...over,
  };
}

function diff(over: Partial<ParsedDiff> = {}): ParsedDiff {
  return { files: [], added: 0, removed: 0, cut: false, ...over };
}

test("the summary gives one sentence for the whole change", () => {
  const change = diff({
    files: [file({ path: "a.ts" }), file({ path: "b.ts" }), file({ path: "c.ts" })],
    added: 42,
    removed: 7,
  });
  assert.equal(changeSummary(change), "3 files changed: 42 lines added, 7 removed.");
});

test("the summary uses singulars and says nothing to show for no files", () => {
  const one = diff({
    files: [file({ path: "a.ts" })],
    added: 1,
    removed: 0,
  });
  assert.equal(changeSummary(one), "1 file changed: 1 line added, none removed.");
  assert.equal(changeSummary(diff()), "Nothing to show.");
  assert.equal(
    changeSummary(diff({ files: [file()], added: 0, removed: 2 })),
    "1 file changed: none added, 2 removed.",
  );
});

test("files give their name, folder and label in order", () => {
  const change = diff({
    files: [
      file({ path: "README.md", change: "changed" }),
      file({ path: "src/new-file.ts", change: "new" }),
      file({ path: "src/old.ts", change: "deleted" }),
      file({ path: "src/new-name.ts", oldPath: "src/old-name.ts", change: "renamed" }),
    ],
  });
  const files = changeFiles(change);
  assert.deepEqual(
    files.map((entry) => ({ name: entry.name, folder: entry.folder, label: entry.label })),
    [
      { name: "README.md", folder: "", label: null },
      { name: "new-file.ts", folder: "src", label: "New file" },
      { name: "old.ts", folder: "src", label: "Deleted" },
      { name: "new-name.ts", folder: "src", label: "Renamed from src/old-name.ts" },
    ],
  );
});

test("files give their counts both to show and to speak", () => {
  const [fileEntry] = changeFiles(
    diff({ files: [file({ added: 12, removed: 3 })], added: 12, removed: 3 }),
  );
  assert.equal(fileEntry.counts, "+12 -3");
  assert.equal(fileEntry.countsSpoken, "12 lines added, 3 removed");

  const [one] = changeFiles(diff({ files: [file({ added: 1, removed: 0 })] }));
  assert.equal(one.counts, "+1 -0");
  assert.equal(one.countsSpoken, "1 line added, none removed");
});

test("a binary or cut file says why its lines are not shown", () => {
  const files = changeFiles(
    diff({
      files: [
        file({ binary: true }),
        file({ cut: true }),
        file(),
      ],
    }),
  );
  assert.equal(files[0].note, "Binary file, not shown.");
  assert.equal(files[1].note, "Too long to show whole. This is the first part.");
  assert.equal(files[2].note, null);
});

test("a file is open when the change has three files or fewer and it has 80 lines or fewer", () => {
  const eighty = Array.from({ length: 80 }, (_, i) => line("context", `line ${i + 1}`, i + 1, i + 1));
  const more = Array.from({ length: 81 }, (_, i) => line("context", `line ${i + 1}`, i + 1, i + 1));

  const three = changeFiles(
    diff({
      files: [file({ hunks: [hunk("@@ -1 +1 @@", eighty)] }), file(), file()],
    }),
  );
  assert.equal(three[0].open, true);

  const four = changeFiles(
    diff({
      files: [file(), file(), file(), file()],
    }),
  );
  assert.equal(four[0].open, false);

  const long = changeFiles(
    diff({ files: [file({ hunks: [hunk("@@ -1 +1 @@", more)] })] }),
  );
  assert.equal(long[0].open, false);
});

test("hunks say where they are and give each line its sign, spoken word, number and text", () => {
  const [fileEntry] = changeFiles(
    diff({
      files: [
        file({
          hunks: [
            hunk("@@ -4,3 +4,3 @@", [
              line("context", "same", 4, 4),
              line("removed", "old", 5, null),
              line("added", "new", null, 5),
            ]),
          ],
        }),
      ],
    }),
  );
  assert.deepEqual(fileEntry.hunks, [
    {
      where: "Lines 4 to 6",
      inside: "",
      lines: [
        { sign: "", spoken: null, number: 4, text: "same" },
        { sign: "-", spoken: "removed", number: 5, text: "old" },
        { sign: "+", spoken: "added", number: 5, text: "new" },
      ],
    },
  ]);
});

test("a hunk heading reads one line, several lines, or a count left out", () => {
  assert.deepEqual(hunkHeading("@@ -10,7 +10,8 @@ export function quoteTotal() {", "changed", 1), {
    where: "Lines 10 to 17",
    inside: "export function quoteTotal() {",
  });
  assert.deepEqual(hunkHeading("@@ -10 +10 @@", "changed", 1), { where: "Line 10", inside: "" });
  assert.deepEqual(hunkHeading("@@ -10,1 +10,1 @@", "changed", 1), { where: "Line 10", inside: "" });
  assert.deepEqual(hunkHeading("@@ -3 +3 @@", "changed", 2), { where: "Line 3", inside: "" });
  assert.deepEqual(hunkHeading("@@ -7,4 +9,2 @@", "changed", 1), { where: "Lines 9 to 10", inside: "" });
});

test("a deleted file's heading uses the old file's lines", () => {
  assert.deepEqual(hunkHeading("@@ -1,3 +0,0 @@", "deleted", 1), {
    where: "Lines 1 to 3",
    inside: "",
  });
  const [fileEntry] = changeFiles(
    diff({
      files: [file({ change: "deleted", hunks: [hunk("@@ -1,3 +0,0 @@", [])] })],
    }),
  );
  assert.equal(fileEntry.hunks[0].where, "Lines 1 to 3");
});

test("a hunk heading carries the text after the marks, trimmed, or none", () => {
  assert.equal(hunkHeading("@@ -1,2 +1,2 @@   const thing = 1;  ", "changed", 1).inside, "const thing = 1;");
  assert.equal(hunkHeading("@@ -1,2 +1,2 @@", "changed", 1).inside, "");
  assert.equal(hunkHeading("@@ -1,2 +1,2 @@   ", "changed", 1).inside, "");
});

test("a header that is not a hunk gives its place as a part and never throws", () => {
  assert.deepEqual(hunkHeading("not a hunk header", "changed", 1), { where: "Part 1", inside: "" });
  assert.deepEqual(hunkHeading("@@ broken @@", "deleted", 3), { where: "Part 3", inside: "" });
  const [fileEntry] = changeFiles(
    diff({
      files: [
        file({
          hunks: [
            hunk("@@ -1 +1 @@", []),
            hunk("something else", []),
            hunk("@@ again", []),
          ],
        }),
      ],
    }),
  );
  assert.deepEqual(
    fileEntry.hunks.map((entry) => ({ where: entry.where, inside: entry.inside })),
    [
      { where: "Line 1", inside: "" },
      { where: "Part 2", inside: "" },
      { where: "Part 3", inside: "" },
    ],
  );
});

test("a cut whole change gives its note, and an uncut one gives none", () => {
  assert.equal(
    changeNote(diff({ cut: true, files: [file()] })),
    "This change is too large to show whole. What follows is the first part.",
  );
  assert.equal(changeNote(diff({ cut: false, files: [file()] })), null);
});

// Fault: change-review.tsx drew the folder with break-all, so a long path broke inside a word.
test("path parts cut a folder after each slash and keep every slash", () => {
  assert.deepEqual(pathParts("a/b/c"), ["a/", "b/", "c"]);
  assert.deepEqual(pathParts(""), []);
  assert.deepEqual(pathParts("README.md"), ["README.md"]);
  assert.deepEqual(pathParts("a//b"), ["a/", "/", "b"]);
  assert.deepEqual(pathParts("///"), ["/", "/", "/"]);
  const longPart = "x".repeat(300);
  assert.deepEqual(pathParts(longPart), [longPart]);
  assert.deepEqual(pathParts(`a/${longPart}/b`), ["a/", `${longPart}/`, "b"]);
  for (const folder of ["a/b/c", "", "README.md", "a//b", "///", `a/${longPart}/b`]) {
    assert.equal(pathParts(folder).join(""), folder);
  }
});

test("there are exactly three marks with their words and meaning lines", () => {
  assert.deepEqual(REVIEW_MARKS, [
    { id: "looks-right", label: "Looks right", line: "Ready to be applied when you say so." },
    { id: "set-aside", label: "Set aside", line: "Not to be applied. It stays where it is." },
    { id: "needs-a-reader", label: "Needs a reader", line: "Someone should read the code before this is applied." },
  ]);
  assert.equal(markLine("looks-right"), "Ready to be applied when you say so.");
  assert.equal(markLine("set-aside"), "Not to be applied. It stays where it is.");
  assert.equal(markLine("needs-a-reader"), "Someone should read the code before this is applied.");
  assert.equal(markLine(null), null);
  assert.equal(normalizeReviewMark("other"), null);
  assert.equal(normalizeReviewMark("set-aside"), "set-aside");
});

test("choosing the chosen mark again gives null and choosing another keeps the new one", () => {
  assert.equal(toggleReviewMark(null, "looks-right"), "looks-right");
  assert.equal(toggleReviewMark("looks-right", "looks-right"), null);
  assert.equal(toggleReviewMark("looks-right", "set-aside"), "set-aside");
  assert.equal(toggleReviewMark("set-aside", "needs-a-reader"), "needs-a-reader");
});

test("the note is trimmed and cut at 500 characters", () => {
  assert.equal(REVIEW_NOTE_LIMIT, 500);
  assert.equal(reviewNote("  Check the rounding.  "), "Check the rounding.");
  assert.equal(reviewNote("   "), "");
  assert.equal(reviewNote("x".repeat(600)), "x".repeat(500));
  assert.equal(reviewNote("y".repeat(500)).length, 500);
  assert.equal(reviewNote(7), "");
});

test("a note alone with no mark is kept and sent with a null mark", () => {
  assert.deepEqual(reviewMarkSend(null, "  Check the tax line.  "), {
    mark: null,
    note: "Check the tax line.",
  });
  assert.deepEqual(reviewMarkSend("needs-a-reader", "  "), {
    mark: "needs-a-reader",
    note: "",
  });
  assert.deepEqual(reviewMarkSend(null, ""), { mark: null, note: "" });
  assert.deepEqual(reviewMarkSend("other" as never, "x".repeat(501)), {
    mark: null,
    note: "x".repeat(500),
  });
});

test("the note field grows from one row to three and the count starts at 400", () => {
  assert.equal(REVIEW_NOTE_COUNT_FROM, 400);
  assert.equal(reviewNoteRows(""), 1);
  assert.equal(reviewNoteRows("short"), 1);
  assert.equal(reviewNoteRows("x".repeat(50)), 2);
  assert.equal(reviewNoteRows("x".repeat(200)), 3);
  assert.equal(reviewNoteRows("a\nb\nc\nd"), 3);
  assert.equal(reviewNoteCount("x".repeat(420)), "420 of 500 characters");
});

test("a list that a package program wrote stays folded, and says what it is", () => {
  const [list, own] = changeFiles({ files: [file({ path: "web/package-lock.json", cut: true }), file({ path: "package.json" })], added: 2, removed: 0, cut: true });
  assert.deepEqual([list!.open, own!.open], [false, true]);
  assert.match(list!.note!, /A program wrote this list\. Too long to show whole/);
});
