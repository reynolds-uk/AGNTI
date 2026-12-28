import test from "node:test";
import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { exportPack } from "../src/packs/export.ts";
import { RecordStore } from "../src/record/record.ts";

const OPTS = { includeConfidential: false };
const FILE_NAMES = ["decisions.md", "facts.md", "notes.md", "pack.json", "promises.md"];

function withTemp(fn: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), "agnti-export-edges-"));
  try {
    fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function openStore(root: string): RecordStore {
  return new RecordStore({
    path: join(root, "record.db"),
    now: () => "2026-01-01T00:00:00.000Z",
  });
}

function plainError(pattern: RegExp): (error: unknown) => boolean {
  return (error) => {
    if (!(error instanceof Error) || error instanceof TypeError) return false;
    return pattern.test(error.message);
  };
}

function fakeStore(projectRow: Record<string, unknown>, rows: () => unknown): RecordStore {
  return {
    db: {
      prepare: () => ({
        get: () => projectRow,
        all: rows,
      }),
    },
  } as unknown as RecordStore;
}

test("an empty project exports five empty files and no items", () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      store.addProject("Garden", "personal");
      const dir = join(root, "export");
      const result = exportPack(store, "Garden", dir, OPTS);

      assert.deepEqual(result, { files: 5, items: 0 });
      assert.deepEqual(readdirSync(dir).sort(), FILE_NAMES);
      for (const name of ["notes.md", "decisions.md", "facts.md", "promises.md"]) {
        assert.equal(readFileSync(join(dir, name), "utf8"), "");
      }
      assert.deepEqual(JSON.parse(readFileSync(join(dir, "pack.json"), "utf8")), {
        packVersion: 1,
        name: "Garden",
        life: "personal",
        confidential: false,
        files: {
          notes: "notes.md",
          decisions: "decisions.md",
          facts: "facts.md",
          promises: "promises.md",
        },
      });
    } finally {
      store.close();
    }
  });
});

test("an empty project name and an unknown project are refused plainly and create nothing", () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      store.addProject("Garden");
      const emptyDir = join(root, "empty-name");
      assert.throws(
        () => exportPack(store, "", emptyDir, OPTS),
        plainError(/no project ""/),
      );
      assert.equal(existsSync(emptyDir), false);

      const missingDir = join(root, "missing-project");
      assert.throws(
        () => exportPack(store, "Missing", missingDir, OPTS),
        plainError(/no project "Missing"/),
      );
      assert.equal(existsSync(missingDir), false);
    } finally {
      store.close();
    }
  });
});

// Fault: project names over 80 characters or only spaces were written as a pack that cannot be loaded.
test("a project name of 80 characters exports and one past it is refused plainly", () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      const fits = "p".repeat(80);
      store.addProject(fits);
      const goodDir = join(root, "fits");
      assert.deepEqual(exportPack(store, fits, goodDir, OPTS), { files: 5, items: 0 });
      assert.equal(
        JSON.parse(readFileSync(join(goodDir, "pack.json"), "utf8")).name,
        fits,
      );

      const tooLong = "q".repeat(81);
      store.addProject(tooLong);
      const badDir = join(root, "too-long");
      assert.throws(
        () => exportPack(store, tooLong, badDir, OPTS),
        plainError(/at most 80 characters/),
      );
      assert.equal(existsSync(badDir), false);

      store.addProject("   ");
      assert.throws(
        () => exportPack(store, "   ", join(root, "blank"), OPTS),
        plainError(/must not be blank/),
      );
    } finally {
      store.close();
    }
  });
});

test("a record text of exactly 20,000 characters exports whole and one past it cannot be saved", () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      const projectId = store.addProject("Garden");
      const sourceId = store.addSource({ kind: "person", title: "The owner" });
      const longest = "word ".repeat(4000);
      assert.equal(longest.length, 20000);
      assert.throws(
        () => store.save({
          kind: "note", text: longest + "x", origin: "said", sourceId, projectId,
        }),
        /CHECK constraint failed|constraint/i,
      );
      store.save({ kind: "note", text: longest, origin: "said", sourceId, projectId });

      const dir = join(root, "export");
      assert.deepEqual(exportPack(store, "Garden", dir, OPTS), { files: 5, items: 1 });
      assert.equal(readFileSync(join(dir, "notes.md"), "utf8"), `- ${longest}\n`);
    } finally {
      store.close();
    }
  });
});

// Fault: wrong project, folder or record shapes threw TypeError or reached the database instead of a plain error.
test("wrong project, folder and record types are refused plainly and create nothing", () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      store.addProject("Garden");
      const never = join(root, "never");
      const badProjects: unknown[] = [
        undefined, null, 42, true, {}, [], new String("Garden"), () => "Garden",
        1n, Symbol("p"), { toString: () => "Garden" },
      ];
      for (const bad of badProjects) {
        assert.throws(
          () => exportPack(store, bad as string, never, OPTS),
          plainError(/project name must be text/),
        );
      }

      const badDirs: unknown[] = [
        undefined, null, 42, true, {}, [], new String("out"), () => "out",
      ];
      for (const bad of badDirs) {
        assert.throws(
          () => exportPack(store, "Garden", bad as string, OPTS),
          plainError(/export folder must be text/),
        );
      }
      for (const bad of ["", "   \t "]) {
        assert.throws(
          () => exportPack(store, "Garden", bad, OPTS),
          plainError(/export folder must be a non-empty path/),
        );
      }
      assert.throws(
        () => exportPack(store, "Garden", join(root, "bad\0path"), OPTS),
        plainError(/export folder path is not valid/),
      );
      assert.throws(
        () => exportPack(store, "Gar\0den", never, OPTS),
        plainError(/project name is not valid/),
      );

      for (const badStore of [null, undefined, {}, { db: null }, { db: {} }]) {
        assert.throws(
          () => exportPack(badStore as unknown as RecordStore, "Garden", never, OPTS),
          plainError(/record is not available/),
        );
      }
      assert.equal(existsSync(never), false);
    } finally {
      store.close();
    }
  });
});

// Fault: missing or wrong export options threw TypeError or trusted an inherited or non-boolean value.
test("missing or wrong options are refused plainly instead of guessing about confidential items", () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      const projectId = store.addProject("Garden");
      const sourceId = store.addSource({ kind: "person", title: "The owner" });
      store.save({
        kind: "note", text: "Private note", origin: "said", sourceId, projectId,
        confidential: true,
      });

      const never = join(root, "never");
      const revoked = Proxy.revocable({}, {});
      revoked.revoke();
      const cases: [unknown, RegExp][] = [
        [undefined, /export options must be an object/],
        [null, /export options must be an object/],
        [42, /export options must be an object/],
        ["yes", /export options must be an object/],
        [[], /export options must be an object/],
        [() => true, /export options must be an object/],
        [{}, /includeConfidential must be true or false/],
        [{ includeConfidential: "false" }, /includeConfidential must be true or false/],
        [{ includeConfidential: "true" }, /includeConfidential must be true or false/],
        [{ includeConfidential: 1 }, /includeConfidential must be true or false/],
        [Object.create({ includeConfidential: true }), /includeConfidential must be true or false/],
        [
          {
            get includeConfidential(): boolean {
              throw new Error("read");
            },
          },
          /export options cannot be read/,
        ],
        [revoked.proxy, /export options cannot be read/],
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

test("quotes, emoji and non-English letters in record text are exported exactly", () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      const projectId = store.addProject("Garden");
      const sourceId = store.addSource({ kind: "person", title: "The owner" });
      const text = 'Line "one" — café 日本語 Привет 🙂\nLine two \'quoted\'\nLine three 🚀';
      store.save({ kind: "note", text, origin: "said", sourceId, projectId });
      const dir = join(root, "export");
      assert.deepEqual(exportPack(store, "Garden", dir, OPTS), { files: 5, items: 1 });
      assert.equal(
        readFileSync(join(dir, "notes.md"), "utf8"),
        '- Line "one" — café 日本語 Привет 🙂\n  Line two \'quoted\'\n  Line three 🚀\n',
      );
    } finally {
      store.close();
    }
  });
});

test("names such as toString and __proto__ as project names and text stay plain and pollute nothing", () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      const protoId = store.addProject("__proto__");
      const stringId = store.addProject("toString");
      const sourceId = store.addSource({ kind: "person", title: "The owner" });
      store.save({
        kind: "note", text: "toString __proto__ constructor hasOwnProperty",
        origin: "said", sourceId, projectId: protoId,
      });
      store.save({
        kind: "note", text: "__proto__ says hi",
        origin: "said", sourceId, projectId: stringId,
      });

      const protoDir = join(root, "proto");
      assert.deepEqual(exportPack(store, "__proto__", protoDir, OPTS), { files: 5, items: 1 });
      const protoManifest = JSON.parse(readFileSync(join(protoDir, "pack.json"), "utf8"));
      assert.equal(protoManifest.name, "__proto__");
      assert.equal(Object.getPrototypeOf(protoManifest), Object.prototype);
      assert.equal(protoManifest.files.notes, "notes.md");
      assert.deepEqual(Object.keys(protoManifest), [
        "packVersion", "name", "life", "confidential", "files",
      ]);
      assert.equal(
        readFileSync(join(protoDir, "notes.md"), "utf8"),
        "- toString __proto__ constructor hasOwnProperty\n",
      );
      assert.equal(({} as Record<string, unknown>).polluted, undefined);

      const stringDir = join(root, "string");
      assert.deepEqual(exportPack(store, "toString", stringDir, OPTS), { files: 5, items: 1 });
      assert.equal(
        JSON.parse(readFileSync(join(stringDir, "pack.json"), "utf8")).name,
        "toString",
      );
      assert.equal(readFileSync(join(stringDir, "notes.md"), "utf8"), "- __proto__ says hi\n");
    } finally {
      store.close();
    }
  });
});

test("repeated exports of the same project give the same answer and the same files", () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      const projectId = store.addProject("Garden");
      const sourceId = store.addSource({ kind: "person", title: "The owner" });
      store.save({ kind: "note", text: "Open note", origin: "said", sourceId, projectId });
      store.save({ kind: "decision", text: "Build raised beds", origin: "said", sourceId, projectId });
      store.save({
        kind: "fact", text: "Private fact", origin: "said", sourceId, projectId,
        confidential: true,
      });

      const firstDir = join(root, "first");
      const secondDir = join(root, "second");
      const first = exportPack(store, "Garden", firstDir, OPTS);
      const second = exportPack(store, "Garden", secondDir, OPTS);
      assert.deepEqual(first, { files: 5, items: 2 });
      assert.deepEqual(second, first);
      for (const name of ["notes.md", "decisions.md", "facts.md", "promises.md", "pack.json"]) {
        assert.equal(readFileSync(join(secondDir, name), "utf8"), readFileSync(join(firstDir, name), "utf8"));
      }
    } finally {
      store.close();
    }
  });
});

test("a project name with slashes, dots and emoji keeps every exported file inside the chosen folder", () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      const name = "../outside/2026.v2 🚀/..";
      const projectId = store.addProject(name);
      const sourceId = store.addSource({ kind: "person", title: "The owner" });
      store.save({
        kind: "note", text: "Inside the chosen folder", origin: "said", sourceId, projectId,
      });

      const dir = join(root, "chosen-out");
      assert.deepEqual(exportPack(store, name, dir, OPTS), { files: 5, items: 1 });
      assert.equal(existsSync(join(root, "outside")), false);
      assert.equal(existsSync(join(root, "2026.v2 🚀")), false);
      assert.deepEqual(readdirSync(dir).sort(), FILE_NAMES);
      const rootPath = resolve(dir);
      for (const file of readdirSync(dir)) {
        const full = resolve(dir, file);
        assert.ok(full.startsWith(rootPath + sep));
        assert.equal(statSync(full).isFile(), true);
      }
      const manifest = JSON.parse(readFileSync(join(dir, "pack.json"), "utf8"));
      assert.equal(manifest.name, name);
      assert.equal(readFileSync(join(dir, "notes.md"), "utf8"), "- Inside the chosen folder\n");
    } finally {
      store.close();
    }
  });
});

// Fault: an unwritable folder surfaced a raw filesystem error instead of a plain one.
test("a folder that cannot be written is refused plainly and leaves no files behind", () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      const projectId = store.addProject("Garden");
      const sourceId = store.addSource({ kind: "person", title: "The owner" });
      store.save({ kind: "note", text: "A note", origin: "said", sourceId, projectId });

      const blocker = join(root, "blocker");
      writeFileSync(blocker, "keep");
      const blocked = join(blocker, "export");
      assert.throws(
        () => exportPack(store, "Garden", blocked, OPTS),
        plainError(/cannot be written/),
      );
      assert.equal(readFileSync(blocker, "utf8"), "keep");

      if ((process.getuid?.() ?? -1) !== 0) {
        const locked = join(root, "locked");
        mkdirSync(locked);
        chmodSync(locked, 0o500);
        try {
          const insideLocked = join(locked, "export");
          assert.throws(
            () => exportPack(store, "Garden", insideLocked, OPTS),
            plainError(/cannot be written/),
          );
          assert.equal(existsSync(insideLocked), false);

          const readOnlyOut = join(root, "readonly-out");
          mkdirSync(readOnlyOut);
          chmodSync(readOnlyOut, 0o500);
          try {
            assert.throws(
              () => exportPack(store, "Garden", readOnlyOut, OPTS),
              plainError(/cannot be written/),
            );
            assert.deepEqual(readdirSync(readOnlyOut), []);
          } finally {
            chmodSync(readOnlyOut, 0o700);
          }
        } finally {
          chmodSync(locked, 0o700);
        }
      }
    } finally {
      store.close();
    }
  });
});

test("a file already in the output folder is refused and never overwritten", () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      const projectId = store.addProject("Garden");
      const sourceId = store.addSource({ kind: "person", title: "The owner" });
      store.save({ kind: "note", text: "A note", origin: "said", sourceId, projectId });

      const existing = join(root, "existing");
      mkdirSync(existing);
      writeFileSync(join(existing, "notes.md"), "keep this note\n");
      assert.throws(
        () => exportPack(store, "Garden", existing, OPTS),
        plainError(/not empty/),
      );
      assert.equal(readFileSync(join(existing, "notes.md"), "utf8"), "keep this note\n");
      assert.equal(existsSync(join(existing, "pack.json")), false);
      assert.deepEqual(readdirSync(existing), ["notes.md"]);
    } finally {
      store.close();
    }
  });
});

test("an existing regular file at the export path is refused and left untouched", () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      store.addProject("Garden");
      const filePath = join(root, "already-a-file");
      writeFileSync(filePath, "keep");
      assert.throws(
        () => exportPack(store, "Garden", filePath, OPTS),
        plainError(/exists and is not a folder/),
      );
      assert.equal(readFileSync(filePath, "utf8"), "keep");
    } finally {
      store.close();
    }
  });
});

test("a folder inside a git working copy is refused plainly and nothing is created", () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      store.addProject("Garden");
      const repo = join(root, "repo");
      mkdirSync(join(repo, ".git"), { recursive: true });
      const insideRepo = join(repo, "nested", "export");
      assert.throws(
        () => exportPack(store, "Garden", insideRepo, OPTS),
        plainError(/must not sit inside a git working copy/),
      );
      assert.equal(existsSync(join(repo, "nested")), false);
    } finally {
      store.close();
    }
  });
});

// Fault: an unreadable folder surfaced a raw filesystem error instead of a plain one.
test("an unreadable existing folder is refused plainly", () => {
  withTemp((root) => {
    if ((process.getuid?.() ?? -1) === 0) return;
    const store = openStore(root);
    try {
      store.addProject("Garden");
      const locked = join(root, "unreadable");
      mkdirSync(locked);
      chmodSync(locked, 0o000);
      try {
        assert.throws(
          () => exportPack(store, "Garden", locked, OPTS),
          plainError(/cannot be read/),
        );
      } finally {
        chmodSync(locked, 0o700);
      }
    } finally {
      store.close();
    }
  });
});

// Fault: a malformed project row could be written as an invalid pack or export silently instead of a plain error.
test("a malformed project row or unreadable record rows are refused plainly", () => {
  withTemp((root) => {
    const goodFolder = join(root, "never-created");
    const badRows: [Record<string, unknown>, RegExp][] = [
      [{ id: 1, name: "Garden", life: "school" }, /life must be work or personal/],
      [{ id: 0, name: "Garden", life: "work" }, /no usable number/],
      [{ id: "not-a-number", name: "Garden", life: "work" }, /no usable number/],
      [{ id: 1, name: 42, life: "work" }, /no usable name/],
      [{ id: 1, name: "   ", life: "work" }, /must not be blank/],
    ];
    for (const [row, expected] of badRows) {
      assert.throws(
        () => exportPack(fakeStore(row, () => []), "Garden", goodFolder, OPTS),
        plainError(expected),
      );
    }
    assert.equal(existsSync(goodFolder), false);

    const brokenRows = fakeStore(
      { id: 1, name: "Garden", life: "work" },
      () => {
        throw new Error("rows unreadable");
      },
    );
    assert.throws(
      () => exportPack(brokenRows, "Garden", goodFolder, OPTS),
      plainError(/record cannot be read/),
    );
    assert.equal(existsSync(goodFolder), false);
  });
});

// Fault: a closed record surfaced the database's own error instead of a plain one.
test("a closed record is refused with a plain error", () => {
  withTemp((root) => {
    const store = openStore(root);
    store.close();
    const dir = join(root, "out");
    assert.throws(
      () => exportPack(store, "Garden", dir, OPTS),
      plainError(/record cannot be read/),
    );
    assert.equal(existsSync(dir), false);
  });
});

test("confidential items are left out by default and counted only when included", () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      const projectId = store.addProject("Garden");
      const sourceId = store.addSource({ kind: "person", title: "The owner" });
      store.save({ kind: "note", text: "Open note", origin: "said", sourceId, projectId });
      store.save({
        kind: "note", text: "Private note", origin: "said", sourceId, projectId,
        confidential: true,
      });
      store.save({
        kind: "fact", text: "Private fact", origin: "said", sourceId, projectId,
        confidential: true,
      });

      const plainDir = join(root, "plain");
      assert.deepEqual(exportPack(store, "Garden", plainDir, OPTS), { files: 5, items: 1 });
      assert.equal(JSON.parse(readFileSync(join(plainDir, "pack.json"), "utf8")).confidential, false);
      assert.equal(readFileSync(join(plainDir, "notes.md"), "utf8"), "- Open note\n");
      assert.equal(readFileSync(join(plainDir, "facts.md"), "utf8"), "");

      const fullDir = join(root, "full");
      assert.deepEqual(
        exportPack(store, "Garden", fullDir, { includeConfidential: true }),
        { files: 5, items: 3 },
      );
      assert.equal(JSON.parse(readFileSync(join(fullDir, "pack.json"), "utf8")).confidential, true);
      assert.equal(
        readFileSync(join(fullDir, "notes.md"), "utf8"),
        "- Open note\n- Private note\n",
      );
      assert.equal(readFileSync(join(fullDir, "facts.md"), "utf8"), "- Private fact\n");
    } finally {
      store.close();
    }
  });
});

test("a project of 5,000 items is exported in order with every item kept", () => {
  withTemp((root) => {
    const store = openStore(root);
    try {
      const projectId = store.addProject("Garden");
      const sourceId = store.addSource({ kind: "person", title: "The owner" });
      const kinds = [
        ["note", "notes.md"],
        ["decision", "decisions.md"],
        ["fact", "facts.md"],
        ["commitment", "promises.md"],
      ] as const;

      store.db.exec("BEGIN");
      try {
        for (const [kind] of kinds) {
          for (let i = 0; i < 1250; i++) {
            store.save({
              kind, text: `${kind} ${i}`, origin: "said", sourceId, projectId,
            });
          }
        }
        store.db.exec("COMMIT");
      } catch (error) {
        store.db.exec("ROLLBACK");
        throw error;
      }

      const dir = join(root, "export");
      assert.deepEqual(exportPack(store, "Garden", dir, OPTS), { files: 5, items: 5000 });
      for (const [kind, file] of kinds) {
        const content = readFileSync(join(dir, file), "utf8");
        const lines = content.trimEnd().split("\n");
        assert.equal(lines.length, 1250);
        assert.equal(lines[0], `- ${kind} 0`);
        assert.equal(lines[1249], `- ${kind} 1249`);
      }
    } finally {
      store.close();
    }
  });
});
