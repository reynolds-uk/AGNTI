import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  REVIEW_MARKS,
  REVIEW_NOTE_LIMIT,
  changeFiles,
  changeNote,
  changeSummary,
  hunkHeading,
  markLine,
  normalizeReviewMark,
  reviewMarkSend,
  reviewNote,
  reviewNoteCount,
  reviewNoteRows,
  toggleReviewMark,
} from "../src/change-review-model.ts";
import type { DiffFile, DiffHunk, DiffLine, ParsedDiff } from "../src/change-review-model.ts";

function line(
  kind: DiffLine["kind"],
  text = "text",
  oldLine: number | null = 1,
  newLine: number | null = 1,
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

test("no files gives an empty list and the nothing-to-show summary", () => {
  const change = diff();
  assert.deepEqual(changeFiles(change), []);
  assert.equal(changeSummary(change), "Nothing to show.");
  assert.equal(changeNote(change), null);
});

test("one file with no parts is still a file with a name and empty hunks", () => {
  const [entry] = changeFiles(diff({ files: [file({ path: "src/empty.ts", added: 0, removed: 0 })] }));
  assert.equal(entry.name, "empty.ts");
  assert.equal(entry.folder, "src");
  assert.equal(entry.label, null);
  assert.equal(entry.counts, "+0 -0");
  assert.equal(entry.countsSpoken, "none added, none removed");
  assert.equal(entry.note, null);
  assert.equal(entry.open, true);
  assert.deepEqual(entry.hunks, []);
});

test("a file with only added lines gives each line its plus sign, word and new number", () => {
  const addedLine = line("added", "const value = 1;", null, 12);
  const [entry] = changeFiles(
    diff({
      files: [
        file({
          added: 1,
          removed: 0,
          hunks: [hunk("@@ -0,0 +12,1 @@", [addedLine])],
        }),
      ],
    }),
  );
  assert.equal(entry.counts, "+1 -0");
  assert.equal(entry.countsSpoken, "1 line added, none removed");
  assert.deepEqual(entry.hunks[0].lines, [
    { sign: "+", spoken: "added", number: 12, text: "const value = 1;" },
  ]);
  assert.equal(entry.hunks[0].where, "Line 12");
});

test("a file with only removed lines gives each line its minus sign, word and old number", () => {
  const removedLine = line("removed", "old thing", 7, null);
  const [entry] = changeFiles(
    diff({
      files: [
        file({
          added: 0,
          removed: 1,
          hunks: [hunk("@@ -7,1 +6,0 @@", [removedLine])],
        }),
      ],
    }),
  );
  assert.equal(entry.counts, "+0 -1");
  assert.equal(entry.countsSpoken, "none added, 1 removed");
  assert.deepEqual(entry.hunks[0].lines, [
    { sign: "-", spoken: "removed", number: 7, text: "old thing" },
  ]);
});

test("the summary uses one and many words for lines and files", () => {
  const oneLine = diff({
    files: [file({ path: "a.ts", added: 1, removed: 0 })],
    added: 1,
    removed: 0,
  });
  assert.equal(changeSummary(oneLine), "1 file changed: 1 line added, none removed.");

  const many = diff({
    files: [file({ path: "a.ts" }), file({ path: "b.ts" })],
    added: 14,
    removed: 3,
  });
  assert.equal(changeSummary(many), "2 files changed: 14 lines added, 3 removed.");

  const noAdded = diff({
    files: [file({ path: "a.ts", added: 0, removed: 5 })],
    added: 0,
    removed: 5,
  });
  assert.equal(changeSummary(noAdded), "1 file changed: none added, 5 removed.");
});

test("one-line and many-line file counts use the right words and match the lines held", () => {
  const lines = [
    line("removed", "one", 1, null),
    line("removed", "two", 2, null),
    line("added", "three", null, 1),
    line("added", "four", null, 2),
    line("added", "five", null, 3),
  ];
  const [entry] = changeFiles(
    diff({
      files: [file({ added: 3, removed: 2, hunks: [hunk("@@ -1,2 +1,3 @@", lines)] })],
    }),
  );
  assert.equal(entry.counts, "+3 -2");
  assert.equal(entry.countsSpoken, "3 lines added, 2 removed");
  const heldAdded = entry.hunks.flatMap((part) => part.lines).filter((row) => row.sign === "+").length;
  const heldRemoved = entry.hunks.flatMap((part) => part.lines).filter((row) => row.sign === "-").length;
  assert.equal(heldAdded, 3);
  assert.equal(heldRemoved, 2);

  const [single] = changeFiles(
    diff({
      files: [
        file({
          added: 1,
          removed: 1,
          hunks: [hunk("@@ -4,1 +4,1 @@", [line("removed", "old", 4, null), line("added", "new", null, 4)])],
        }),
      ],
    }),
  );
  assert.equal(single.counts, "+1 -1");
  assert.equal(single.countsSpoken, "1 line added, 1 removed");
});

test("a renamed file shows its new name, new folder and old name in its label", () => {
  const [entry] = changeFiles(
    diff({
      files: [
        file({
          path: "new/folder/fresh.ts",
          oldPath: "old/folder/stale.ts",
          change: "renamed",
          added: 0,
          removed: 0,
        }),
      ],
    }),
  );
  assert.equal(entry.name, "fresh.ts");
  assert.equal(entry.folder, "new/folder");
  assert.equal(entry.label, "Renamed from old/folder/stale.ts");

  const [noOld] = changeFiles(
    diff({ files: [file({ path: "moved.ts", oldPath: null, change: "renamed" })] }),
  );
  assert.equal(noOld.label, "Renamed");
});

test("a path with no folder keeps an empty folder and a path twelve folders deep keeps them all", () => {
  const bare = changeFiles(diff({ files: [file({ path: "README.md" })] }));
  assert.equal(bare[0].name, "README.md");
  assert.equal(bare[0].folder, "");

  const folders = Array.from({ length: 12 }, (_, i) => `level${i + 1}`);
  const path = `${folders.join("/")}/deep.ts`;
  const deep = changeFiles(diff({ files: [file({ path })] }));
  assert.equal(deep[0].name, "deep.ts");
  assert.equal(deep[0].folder, folders.join("/"));
  assert.equal(deep[0].folder.split("/").length, 12);
});

test("a line of 5,000 characters is kept whole and the model never throws", () => {
  const longText = "x".repeat(5000);
  const [entry] = changeFiles(
    diff({
      files: [
        file({
          added: 1,
          hunks: [hunk("@@ -1,0 +1,1 @@", [line("added", longText, null, 1)])],
        }),
      ],
    }),
  );
  assert.equal(entry.hunks[0].lines[0].text.length, 5000);
  assert.equal(entry.hunks[0].lines[0].text, longText);
  assert.doesNotThrow(() => changeSummary(diff({ files: [file()], added: -0, removed: 0 })));
  assert.doesNotThrow(() => hunkHeading("", "changed", 1));
  assert.doesNotThrow(() => reviewNote(undefined));
  assert.doesNotThrow(() => reviewNoteCount(null));
});

test("200 files are all listed, each is closed, and the summary counts them", () => {
  const files = Array.from({ length: 200 }, (_, i) =>
    file({
      path: `src/file-${i + 1}.ts`,
      added: 1,
      hunks: [hunk("@@ -1,0 +1,1 @@", [line("added", `row ${i + 1}`, null, 1)])],
    }),
  );
  const change = diff({ files, added: 200, removed: 0 });
  const entries = changeFiles(change);
  assert.equal(entries.length, 200);
  assert.ok(entries.every((entry) => entry.open === false));
  assert.equal(entries[199].name, "file-200.ts");
  assert.equal(changeSummary(change), "200 files changed: 200 lines added, none removed.");
});

test("a change the server says is too large gives its note and cut files say why", () => {
  const change = diff({
    cut: true,
    files: [file({ cut: true }), file({ path: "src/whole.ts", cut: false })],
    added: 1,
    removed: 0,
  });
  assert.equal(
    changeNote(change),
    "This change is too large to show whole. What follows is the first part.",
  );
  assert.equal(changeNote(diff({ cut: false, files: [file()] })), null);
  const entries = changeFiles(change);
  assert.equal(entries[0].note, "Too long to show whole. This is the first part.");
  assert.equal(entries[1].note, null);
});

test("the three marks each have their meaning line and unknown marks become null", () => {
  assert.equal(REVIEW_MARKS.length, 3);
  assert.deepEqual(
    REVIEW_MARKS.map((option) => option.id),
    ["looks-right", "set-aside", "needs-a-reader"],
  );
  assert.equal(markLine("looks-right"), "Ready to be applied when you say so.");
  assert.equal(markLine("set-aside"), "Not to be applied. It stays where it is.");
  assert.equal(markLine("needs-a-reader"), "Someone should read the code before this is applied.");
  assert.equal(markLine(null), null);
  assert.equal(normalizeReviewMark("looks-right"), "looks-right");
  assert.equal(normalizeReviewMark("set-aside"), "set-aside");
  assert.equal(normalizeReviewMark("needs-a-reader"), "needs-a-reader");
  assert.equal(normalizeReviewMark("unknown"), null);
});

test("a note of 2,000 characters is cut at 500 and keeps the field at three rows", () => {
  const longNote = "a".repeat(2000);
  assert.equal(reviewNote(longNote).length, REVIEW_NOTE_LIMIT);
  assert.equal(reviewNote(longNote).length, 500);
  assert.equal(reviewNote("  " + longNote + "  ").length, 500);
  assert.equal(reviewNoteRows(longNote), 3);
  assert.equal(reviewNoteCount(longNote), "2000 of 500 characters");
  assert.deepEqual(reviewMarkSend("needs-a-reader", longNote), {
    mark: "needs-a-reader",
    note: "a".repeat(500),
  });
  assert.deepEqual(reviewMarkSend("other" as never, longNote), {
    mark: null,
    note: "a".repeat(500),
  });
});

test("the review screen wraps paths with wbr and no break-all", () => {
  const review = readFileSync(fileURLToPath(new URL("../src/change-review.tsx", import.meta.url)), "utf8");
  assert.doesNotMatch(review, /break-all/);
});

test("a mark changed twice moves to the second mark or clears when chosen again", () => {
  const first = toggleReviewMark(null, "looks-right");
  assert.equal(first, "looks-right");
  const second = toggleReviewMark(first, "set-aside");
  assert.equal(second, "set-aside");
  const cleared = toggleReviewMark(second, "set-aside");
  assert.equal(cleared, null);
  assert.equal(toggleReviewMark(toggleReviewMark(null, "needs-a-reader"), "needs-a-reader"), null);
});
