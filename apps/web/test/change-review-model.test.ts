import test from "node:test";
import assert from "node:assert/strict";
import { changeFiles, changeNote, changeSummary } from "../src/change-review-model.ts";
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
  assert.equal(files[1].note, "Too long to show whole.");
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

test("hunks keep their header and give each line its sign, spoken word, number and text", () => {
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
      header: "@@ -4,3 +4,3 @@",
      lines: [
        { sign: "", spoken: null, number: 4, text: "same" },
        { sign: "-", spoken: "removed", number: 5, text: "old" },
        { sign: "+", spoken: "added", number: 5, text: "new" },
      ],
    },
  ]);
});

test("a cut whole change gives its note, and an uncut one gives none", () => {
  assert.equal(
    changeNote(diff({ cut: true, files: [file()] })),
    "This change is too large to show whole. What follows is the first part.",
  );
  assert.equal(changeNote(diff({ cut: false, files: [file()] })), null);
});
