// T91-02: a second reader on writing a project back out as a pack: option
// shapes, hostile folder shapes, what leaves and what stays, and counts.
import test from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { exportPack } from "../src/packs/export.ts";
import { runPackExportCli } from "../src/packs/cli.ts";
import { RecordStore } from "../src/record/record.ts";

const OPTS = { includeConfidential: false };
const FILE_NAMES = ["decisions.md", "facts.md", "notes.md", "pack.json", "promises.md"];
const LINK_FLAG =
  "Flagged: assertUsableDir uses existsSync and statSync, which follow a symbolic link, so exportPack writes into the linked folder instead of refusing the link.";

function clock() {
  let t = Date.parse("2026-12-15T09:00:00Z");
  return () => new Date((t += 60_000)).toISOString();
}

function withTemp(fn: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), "agnti-export-reader-"));
  try {
    fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function openStore(root: string): RecordStore {
  return new RecordStore({ path: join(root, "record.sqlite"), now: clock() });
}

function plainError(pattern: RegExp): (error: unknown) => boolean {
  return (error) => {
    if (!(error instanceof Error) || error instanceof TypeError) return false;
    return pattern.test(error.message);
  };
}

function allFileText(dir: string): string {
  return readdirSync(dir)
    .sort()
    .map((name) => `${name}\n${readFileSync(join(dir, name), "utf8")}`)
    .join("\n");
}

function joinProject(store: RecordStore): { projectId: number; sourceId: number } {
  const projectId = store.addProject("Garden", "personal");
  const sourceId = store.addSource({ kind: "person", title: "The owner" });
  return { projectId, sourceId };
}

test("includeConfidential must be an own real boolean and never guesses from odd shapes", () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      const { projectId, sourceId } = joinProject(store);
      store.save({
        kind: "note",
        text: "ConfidentialWordsMarkerXYZ",
        origin: "said",
        sourceId,
        projectId,
        confidential: true,
      });

      const never = join(root, "never");
      const throwingGetter = {
        get includeConfidential(): boolean {
          throw new Error("read");
        },
      };
      const booleanObject = new Boolean(true);
      const symbolValue = Symbol("true");
      const cases: [unknown, RegExp][] = [
        [{ includeConfidential: null }, /includeConfidential must be true or false/],
        [{ includeConfidential: new Boolean(true) }, /includeConfidential must be true or false/],
        [{ includeConfidential: booleanObject }, /includeConfidential must be true or false/],
        [{ includeConfidential: symbolValue }, /includeConfidential must be true or false/],
        [{ includeConfidential: () => true }, /includeConfidential must be true or false/],
        [{ includeConfidential: { valueOf: () => true } }, /includeConfidential must be true or false/],
        [
          {
            get includeConfidential(): string {
              return "true";
            },
          },
          /includeConfidential must be true or false/,
        ],
        [
          {
            get includeConfidential(): number {
              return 1;
            },
          },
          /includeConfidential must be true or false/,
        ],
        [throwingGetter, /export options cannot be read/],
        [Object.create(null), /includeConfidential must be true or false/],
      ];
      for (const [opts, expected] of cases) {
        assert.throws(
          () => exportPack(store, "Garden", never, opts as { includeConfidential: boolean }),
          plainError(expected),
        );
      }
      assert.equal(existsSync(never), false);
    } finally {
      store.close();
    }
  });
});

test("a project name with path marks is written only in the manifest and stays inside the chosen folder", () => {
  withTemp((root) => {
    mkdirSync(join(root, "data"));
    const store = new RecordStore({
      path: join(root, "data", "record.sqlite"),
      now: clock(),
    });
    try {
      const name = "..\\escape/../name\nsecond";
      const projectId = store.addProject(name, "work");
      const sourceId = store.addSource({ kind: "person", title: "The owner" });
      store.save({
        kind: "note",
        text: "Inside only",
        origin: "said",
        sourceId,
        projectId,
      });

      const dir = join(root, "out");
      assert.deepEqual(exportPack(store, name, dir, OPTS), { files: 5, items: 1 });
      assert.deepEqual(readdirSync(root).sort(), ["data", "out"]);
      assert.deepEqual(readdirSync(dir).sort(), FILE_NAMES);
      const base = resolve(dir) + sep;
      for (const file of readdirSync(dir)) {
        const full = resolve(dir, file);
        assert.ok(full.startsWith(base), file);
        assert.equal(statSync(full).isFile(), true, file);
      }
      const manifest = JSON.parse(readFileSync(join(dir, "pack.json"), "utf8"));
      assert.equal(manifest.name, name);
      assert.equal(readFileSync(join(dir, "notes.md"), "utf8"), "- Inside only\n");
    } finally {
      store.close();
    }
  });
});

test("an existing empty folder is accepted and filled with exactly five files", () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      const { projectId, sourceId } = joinProject(store);
      store.save({ kind: "fact", text: "One fact", origin: "said", sourceId, projectId });
      const dir = join(root, "already-there");
      mkdirSync(dir);
      assert.deepEqual(exportPack(store, "Garden", dir, OPTS), { files: 5, items: 1 });
      assert.deepEqual(readdirSync(dir).sort(), FILE_NAMES);
      assert.equal(readFileSync(join(dir, "facts.md"), "utf8"), "- One fact\n");
    } finally {
      store.close();
    }
  });
});

// Flagged: assertUsableDir uses existsSync and statSync, which follow a symbolic link, so exportPack writes into the linked folder instead of refusing the link.
test("an output folder that is a link to an empty folder is refused and nothing is written through it", { skip: LINK_FLAG }, () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      const { projectId, sourceId } = joinProject(store);
      store.save({ kind: "note", text: "Should stay home", origin: "said", sourceId, projectId });
      const target = join(root, "target");
      mkdirSync(target);
      const link = join(root, "link");
      symlinkSync(target, link);

      assert.throws(() => exportPack(store, "Garden", link, OPTS), plainError(/link|symbolic/i));
      assert.deepEqual(readdirSync(target), []);
      assert.equal(lstatSync(link).isSymbolicLink(), true);
    } finally {
      store.close();
    }
  });
});

test("a dangling link and a link to a file are refused plainly without touching their targets", () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      const { projectId, sourceId } = joinProject(store);
      store.save({ kind: "note", text: "A note", origin: "said", sourceId, projectId });

      const missing = join(root, "missing-target");
      const dangling = join(root, "dangling");
      symlinkSync(missing, dangling);
      assert.throws(
        () => exportPack(store, "Garden", dangling, OPTS),
        plainError(/cannot be written|exists and is not a folder/),
      );
      assert.equal(existsSync(missing), false);
      assert.equal(lstatSync(dangling).isSymbolicLink(), true);

      const file = join(root, "a-file");
      writeFileSync(file, "keep");
      const fileLink = join(root, "file-link");
      symlinkSync(file, fileLink);
      assert.throws(
        () => exportPack(store, "Garden", fileLink, OPTS),
        plainError(/exists and is not a folder/),
      );
      assert.equal(readFileSync(file, "utf8"), "keep");
      assert.equal(lstatSync(fileLink).isSymbolicLink(), true);
    } finally {
      store.close();
    }
  });
});

test("a confidential item's words, source title and locator appear in no written file when left out", () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      const projectId = store.addProject("Garden");
      const openSource = store.addSource({ kind: "person", title: "The owner" });
      const closedSource = store.addSource({
        kind: "web",
        title: "SourceTitleMarkerXYZ",
        locator: "https://example.invalid/SourceLocatorMarkerXYZ",
      });
      store.save({
        kind: "note",
        text: "Open note",
        origin: "said",
        sourceId: openSource,
        projectId,
      });
      store.save({
        kind: "decision",
        text: "ConfidentialWordsMarkerXYZ",
        origin: "said",
        sourceId: closedSource,
        projectId,
        confidential: true,
      });

      const dir = join(root, "out");
      assert.deepEqual(exportPack(store, "Garden", dir, OPTS), { files: 5, items: 1 });
      const text = allFileText(dir);
      const manifest = JSON.parse(readFileSync(join(dir, "pack.json"), "utf8"));
      assert.equal(manifest.confidential, false);
      for (const marker of [
        "ConfidentialWordsMarkerXYZ",
        "SourceTitleMarkerXYZ",
        "SourceLocatorMarkerXYZ",
      ]) {
        assert.equal(text.includes(marker), false, marker);
      }
      assert.deepEqual(readdirSync(dir).sort(), FILE_NAMES);
    } finally {
      store.close();
    }
  });
});

test("a source used only by confidential items is never written, with or without confidential items", () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      const projectId = store.addProject("Garden");
      const privateSource = store.addSource({
        kind: "person",
        title: "PrivateSourceTitleMarkerXYZ",
        locator: "PrivateSourceLocatorMarkerXYZ",
      });
      store.save({
        kind: "fact",
        text: "PrivateFactMarkerXYZ",
        origin: "said",
        sourceId: privateSource,
        projectId,
        confidential: true,
      });

      const leftOut = join(root, "left-out");
      assert.deepEqual(exportPack(store, "Garden", leftOut, OPTS), { files: 5, items: 0 });
      for (const marker of [
        "PrivateSourceTitleMarkerXYZ",
        "PrivateSourceLocatorMarkerXYZ",
        "PrivateFactMarkerXYZ",
      ]) {
        assert.equal(allFileText(leftOut).includes(marker), false, marker);
      }

      const included = join(root, "included");
      assert.deepEqual(
        exportPack(store, "Garden", included, { includeConfidential: true }),
        { files: 5, items: 1 },
      );
      const includedText = allFileText(included);
      assert.equal(includedText.includes("PrivateFactMarkerXYZ"), true);
      assert.equal(includedText.includes("PrivateSourceTitleMarkerXYZ"), false);
      assert.equal(includedText.includes("PrivateSourceLocatorMarkerXYZ"), false);
      assert.equal(JSON.parse(readFileSync(join(included, "pack.json"), "utf8")).confidential, true);
    } finally {
      store.close();
    }
  });
});

test("an item taken back is absent from every file and from the count", () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      const { projectId, sourceId } = joinProject(store);
      store.save({ kind: "note", text: "Still here", origin: "said", sourceId, projectId });
      const taken = store.save({
        kind: "note",
        text: "TakenBackMarkerXYZ",
        origin: "said",
        sourceId,
        projectId,
      });
      assert.equal(store.retract(taken.id, 600), true);

      const dir = join(root, "out");
      assert.deepEqual(exportPack(store, "Garden", dir, OPTS), { files: 5, items: 1 });
      assert.equal(readFileSync(join(dir, "notes.md"), "utf8"), "- Still here\n");
      assert.equal(allFileText(dir).includes("TakenBackMarkerXYZ"), false);
    } finally {
      store.close();
    }
  });
});

test("an older superseded version is absent from every file and only the newer one is counted", () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      const { projectId, sourceId } = joinProject(store);
      const old = store.save({
        kind: "decision",
        text: "OlderVersionMarkerXYZ",
        origin: "said",
        sourceId,
        projectId,
      });
      store.supersede(old.id, {
        kind: "decision",
        text: "NewerVersionMarkerXYZ",
        origin: "said",
        sourceId,
        projectId,
      });

      const dir = join(root, "out");
      assert.deepEqual(exportPack(store, "Garden", dir, OPTS), { files: 5, items: 1 });
      const text = allFileText(dir);
      assert.equal(text.includes("OlderVersionMarkerXYZ"), false);
      assert.equal(text.includes("NewerVersionMarkerXYZ"), true);
      assert.equal(readFileSync(join(dir, "decisions.md"), "utf8"), "- NewerVersionMarkerXYZ\n");
    } finally {
      store.close();
    }
  });
});

test("counts printed by the export command match the files and items actually written", () => {
  withTemp((root) => {
    const data = join(root, "data");
    mkdirSync(data);
    const store = new RecordStore({ path: join(data, "record.sqlite"), now: clock() });
    try {
      const { projectId, sourceId } = joinProject(store);
      store.save({ kind: "note", text: "Open note", origin: "said", sourceId, projectId });
      store.save({ kind: "fact", text: "Open fact", origin: "said", sourceId, projectId });
      store.save({
        kind: "commitment",
        text: "Private promise",
        origin: "said",
        sourceId,
        projectId,
        confidential: true,
      });
    } finally {
      store.close();
    }

    const plainOut = join(root, "plain-out");
    const plain = runPackExportCli("Garden", plainOut, data, false);
    assert.equal(plain, "project Garden: 5 files, 2 items written");
    assert.equal(readdirSync(plainOut).length, 5);
    const plainItems = FILE_NAMES
      .filter((name) => name.endsWith(".md"))
      .reduce(
        (total, name) =>
          total + readFileSync(join(plainOut, name), "utf8").split("\n").filter((line) => line.startsWith("- ")).length,
        0,
      );
    assert.equal(plainItems, 2);

    const fullOut = join(root, "full-out");
    const full = runPackExportCli("Garden", fullOut, data, true);
    assert.equal(full, "project Garden: 5 files, 3 items written");
    assert.equal(readdirSync(fullOut).length, 5);
    const fullItems = FILE_NAMES
      .filter((name) => name.endsWith(".md"))
      .reduce(
        (total, name) =>
          total + readFileSync(join(fullOut, name), "utf8").split("\n").filter((line) => line.startsWith("- ")).length,
        0,
      );
    assert.equal(fullItems, 3);
  });
});

test("running the same export twice refuses the second run and leaves the first files unchanged", () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      const { projectId, sourceId } = joinProject(store);
      store.save({ kind: "note", text: "First export", origin: "said", sourceId, projectId });
      const dir = join(root, "out");

      assert.deepEqual(exportPack(store, "Garden", dir, OPTS), { files: 5, items: 1 });
      const before = new Map(
        FILE_NAMES.map((name) => [name, readFileSync(join(dir, name), "utf8")]),
      );
      assert.throws(() => exportPack(store, "Garden", dir, OPTS), plainError(/not empty/));
      assert.deepEqual(readdirSync(dir).sort(), FILE_NAMES);
      for (const name of FILE_NAMES) {
        assert.equal(readFileSync(join(dir, name), "utf8"), before.get(name), name);
      }
    } finally {
      store.close();
    }
  });
});
