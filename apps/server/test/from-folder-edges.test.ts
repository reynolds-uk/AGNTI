import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  MAX_FILE_BYTES,
  MAX_FILES,
  MAX_NAME_CHARS,
  MAX_PATH_CHARS,
  MAX_PROJECT_CHARS,
  MAX_TOTAL_BYTES,
  cleanNoteText,
  findListItems,
  packFromFolder,
  parseFrontMatter,
  tagsFromNote,
} from "../src/packs/from-folder.ts";
import { checkPack } from "../../../packages/shared/src/pack.ts";

function makeDir(t: { after: (fn: () => void) => void }, prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeAt(path: string, data: string | Buffer = ""): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
}

function plainError(pattern: RegExp): (error: unknown) => boolean {
  return (error) => {
    if (!(error instanceof Error) || error instanceof TypeError) return false;
    return pattern.test(error.message);
  };
}

function checksumTree(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const visit = (at: string, prefix: string): void => {
    const entries = readdirSync(at, { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    );
    for (const entry of entries) {
      const relative = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      const full = join(at, entry.name);
      if (entry.isDirectory()) visit(full, relative);
      else if (entry.isFile()) {
        out[relative] = createHash("sha256").update(readFileSync(full)).digest("hex");
      }
    }
  };
  visit(root, "");
  return out;
}

test("empty note text and an empty notes folder are handled plainly", (t) => {
  assert.deepEqual(parseFrontMatter(""), {
    properties: {},
    tags: [],
    aliases: [],
    body: "",
    bodyStartLine: 1,
  });
  assert.equal(cleanNoteText(""), "");
  assert.deepEqual(tagsFromNote(""), []);
  assert.deepEqual(findListItems(""), []);

  const root = makeDir(t, "agnti-from-folder-empty-");
  const folder = join(root, "Empty");
  mkdirSync(folder, { recursive: true });
  const options = { life: "personal" as const, confidential: false };
  assert.throws(() => packFromFolder(folder, options), plainError(/no Markdown files/));
  assert.throws(() => packFromFolder("", options), plainError(/notes folder path must be text/));
  assert.throws(() => packFromFolder("   ", options), plainError(/notes folder path must be text/));
});

test("the largest pack name and project are accepted and one character more is refused", (t) => {
  const root = makeDir(t, "agnti-from-folder-largest-names-");
  const folder = join(root, "Notes");
  writeAt(join(folder, "notes.md"), "- One note\n");
  const name = "n".repeat(MAX_NAME_CHARS);
  const project = "p".repeat(MAX_PROJECT_CHARS);

  const result = packFromFolder(folder, {
    name,
    project,
    life: "work",
    confidential: true,
  });
  assert.equal(result.manifest.name, name);
  assert.equal(result.manifest.name.length, MAX_NAME_CHARS);
  assert.equal(result.manifest.project, project);
  assert.equal(result.manifest.project?.length, MAX_PROJECT_CHARS);
  assert.equal(checkPack(result.manifest).ok, true);

  assert.throws(
    () =>
      packFromFolder(folder, {
        name: "n".repeat(MAX_NAME_CHARS + 1),
        life: "personal",
        confidential: false,
      }),
    plainError(new RegExp(`pack name must be at most ${MAX_NAME_CHARS} characters`)),
  );
  assert.throws(
    () =>
      packFromFolder(folder, {
        project: "p".repeat(MAX_PROJECT_CHARS + 1),
        life: "personal",
        confidential: false,
      }),
    plainError(new RegExp(`project must be at most ${MAX_PROJECT_CHARS} characters`)),
  );
});

test("a file at the largest allowed size is kept and one byte more is left out", (t) => {
  const root = makeDir(t, "agnti-from-folder-largest-file-");
  const folder = join(root, "Notes");
  const exact = Buffer.alloc(MAX_FILE_BYTES, 97);
  writeAt(join(folder, "exact.md"), exact);
  writeAt(join(folder, "over.md"), Buffer.alloc(MAX_FILE_BYTES + 1, 98));

  const result = packFromFolder(folder, { life: "personal", confidential: false });
  assert.deepEqual(result.manifest.files.map((file) => file.path), ["exact.md"]);
  assert.equal(result.bytes, MAX_FILE_BYTES);
  assert.deepEqual(result.skipped, [{ path: "over.md", reason: "over 1 MB" }]);
  assert.equal(checkPack(result.manifest).ok, true);
});

test("a pack of exactly 20 MB is accepted and one byte more is left out", (t) => {
  const root = makeDir(t, "agnti-from-folder-largest-total-");
  const folder = join(root, "Notes");
  const oneMb = Buffer.alloc(MAX_FILE_BYTES, 97);
  const count = MAX_TOTAL_BYTES / MAX_FILE_BYTES;
  mkdirSync(folder, { recursive: true });
  for (let i = 0; i < count; i++) {
    writeFileSync(join(folder, `part-${String(i).padStart(2, "0")}.md`), oneMb);
  }
  writeFileSync(join(folder, "z-extra.md"), "x");

  const result = packFromFolder(folder, { life: "personal", confidential: false });
  assert.equal(result.manifest.files.length, count);
  assert.equal(result.bytes, MAX_TOTAL_BYTES);
  assert.deepEqual(result.skipped, [
    { path: "z-extra.md", reason: "over the 20 MB pack limit" },
  ]);
  assert.equal(checkPack(result.manifest).ok, true);
});

test("a file path of 200 characters is kept and one character more is left out", (t) => {
  const root = makeDir(t, "agnti-from-folder-largest-path-");
  const folder = join(root, "Notes");
  const fits = `${"p".repeat(MAX_PATH_CHARS - 3)}.md`;
  const tooLong = `${"q".repeat(MAX_PATH_CHARS - 2)}.md`;
  assert.equal(fits.length, MAX_PATH_CHARS);
  assert.equal(tooLong.length, MAX_PATH_CHARS + 1);
  writeAt(join(folder, fits), "- Fits\n");
  writeAt(join(folder, tooLong), "- Too long\n");

  const result = packFromFolder(folder, { life: "personal", confidential: false });
  assert.deepEqual(result.manifest.files.map((file) => file.path), [fits]);
  assert.deepEqual(result.skipped, [
    { path: tooLong, reason: "path is not valid for a pack" },
  ]);
  assert.equal(checkPack(result.manifest).ok, true);
});

test("wrong folder types and shapes are refused plainly without a TypeError", (t) => {
  const root = makeDir(t, "agnti-from-folder-folder-types-");
  const folder = join(root, "Notes");
  writeAt(join(folder, "notes.md"), "- One note\n");
  const options = { life: "personal" as const, confidential: false };
  const badFolders: unknown[] = [
    undefined,
    null,
    42,
    true,
    {},
    [],
    new String(folder),
    () => folder,
    1n,
    Symbol("folder"),
  ];
  for (const bad of badFolders) {
    assert.throws(
      () => packFromFolder(bad as string, options),
      plainError(/notes folder path must be text/),
    );
  }
  assert.throws(
    () => packFromFolder(`${folder}\0x`, options),
    plainError(/notes folder path is not valid/),
  );
  assert.throws(
    () => packFromFolder(join(root, "missing"), options),
    plainError(/notes folder cannot be read/),
  );
  const notFolder = join(root, "not-a-folder.txt");
  writeAt(notFolder, "plain file");
  assert.throws(
    () => packFromFolder(notFolder, options),
    plainError(/notes folder is not a folder/),
  );
});

test("missing, inherited, wrong-typed or unreadable options are refused plainly", (t) => {
  const root = makeDir(t, "agnti-from-folder-options-");
  const folder = join(root, "Notes");
  writeAt(join(folder, "notes.md"), "- One note\n");

  const cases: [unknown, RegExp][] = [
    [undefined, /pack options must be an object/],
    [null, /pack options must be an object/],
    [42, /pack options must be an object/],
    ["yes", /pack options must be an object/],
    [[], /pack options must be an object/],
    [() => true, /pack options must be an object/],
    [{}, /life must be "work" or "personal"/],
    [{ confidential: false }, /life must be "work" or "personal"/],
    [{ life: "work" }, /confidential must be true or false/],
    [{ life: "holiday", confidential: false }, /life must be "work" or "personal"/],
    [{ life: "work", confidential: "false" }, /confidential must be true or false/],
    [{ life: "work", confidential: 1 }, /confidential must be true or false/],
    [
      Object.create({ life: "work", confidential: false }),
      /life must be "work" or "personal"/,
    ],
  ];
  for (const [value, expected] of cases) {
    assert.throws(
      () => packFromFolder(folder, value as never),
      plainError(expected),
    );
  }

  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  assert.throws(
    () => packFromFolder(folder, revoked.proxy as never),
    plainError(/pack options cannot be read/),
  );
  const hostile = {
    get life(): never {
      throw new Error("no");
    },
  };
  assert.throws(
    () => packFromFolder(folder, hostile as never),
    plainError(/pack options cannot be read/),
  );
});

test("wrong project and pack name values give a plain error for each rule", (t) => {
  const root = makeDir(t, "agnti-from-folder-option-text-");
  const folder = join(root, "Notes");
  writeAt(join(folder, "notes.md"), "- One note\n");
  const base = { life: "personal" as const, confidential: false };

  assert.throws(
    () => packFromFolder(folder, { ...base, project: 7 as never }),
    plainError(/project must be text/),
  );
  assert.throws(
    () => packFromFolder(folder, { ...base, project: "   " }),
    plainError(/project must not be empty/),
  );
  assert.throws(
    () => packFromFolder(folder, { ...base, project: "a\0b" }),
    plainError(/project is not valid/),
  );
  assert.throws(
    () => packFromFolder(folder, { ...base, project: "p".repeat(MAX_PROJECT_CHARS + 1) }),
    plainError(/project must be at most 80 characters/),
  );

  assert.throws(
    () => packFromFolder(folder, { ...base, name: 7 as never }),
    plainError(/pack name must be text/),
  );
  assert.throws(
    () => packFromFolder(folder, { ...base, name: "   " }),
    plainError(/pack name must not be empty/),
  );
  assert.throws(
    () => packFromFolder(folder, { ...base, name: "a\0b" }),
    plainError(/pack name is not valid/),
  );
  assert.throws(
    () => packFromFolder(folder, { ...base, name: "n".repeat(MAX_NAME_CHARS + 1) }),
    plainError(/pack name must be at most 80 characters/),
  );

  const noProject = packFromFolder(folder, { ...base, project: null });
  assert.equal("project" in noProject.manifest, false);
});

test("a notes folder that cannot be listed is refused plainly", (t) => {
  const root = makeDir(t, "agnti-from-folder-locked-folder-");
  const folder = join(root, "Notes");
  writeAt(join(folder, "notes.md"), "- One note\n");
  chmodSync(folder, 0o000);
  try {
    assert.throws(
      () => packFromFolder(folder, { life: "personal", confidential: false }),
      plainError(/notes folder cannot be read/),
    );
  } finally {
    chmodSync(folder, 0o700);
  }
});

test("quotes, emoji and non-English letters are kept in names, paths and notes", (t) => {
  const root = makeDir(t, "agnti-from-folder-text-");
  const chosenFolder = 'Équipe "North" 🚀';
  const folder = join(root, chosenFolder);
  const noteName = "notes-café-日本語-🙂.md";
  const noteText = [
    "---",
    'title: He said "café" — 日本語 Привет 🙂',
    'título: "café"',
    "tags: [café, 日本]",
    "---",
    "# Notes",
    "",
    "- She said \"it's fine\" 🚀",
    "",
  ].join("\n");
  const project = '日本 project — "Привет"';
  writeAt(join(folder, noteName), noteText);

  const result = packFromFolder(folder, {
    project,
    life: "work",
    confidential: false,
  });
  assert.equal(result.manifest.name, chosenFolder);
  assert.equal(result.manifest.project, project);
  assert.deepEqual(result.manifest.files, [{ path: noteName, kind: "note" }]);
  assert.equal(checkPack(result.manifest).ok, true);

  const parts = parseFrontMatter(noteText);
  assert.equal(parts.properties.title, 'He said "café" — 日本語 Привет 🙂');
  assert.equal(parts.properties["título"], "café");
  assert.deepEqual(parts.tags, ["café", "日本"]);
  assert.ok(cleanNoteText(noteText).includes('She said "it\'s fine" 🚀'));
  const tags = tagsFromNote(noteText);
  assert.ok(tags.includes("café"));
  assert.ok(tags.includes("日本"));
});

// Fault: front matter keys named __proto__ were dropped or changed the properties prototype.
test("front matter keys named toString and __proto__ stay own plain properties and pollute nothing", () => {
  const text = [
    "---",
    "toString: plain",
    "__proto__: safe",
    "constructor: c",
    "---",
    "Body",
  ].join("\n");
  const parts = parseFrontMatter(text);
  assert.equal(Object.getPrototypeOf(parts.properties), Object.prototype);
  assert.equal(Object.hasOwn(parts.properties, "toString"), true);
  assert.equal(parts.properties.toString, "plain");
  assert.equal(Object.hasOwn(parts.properties, "__proto__"), true);
  assert.equal(parts.properties.__proto__, "safe");
  assert.equal(Object.hasOwn(parts.properties, "constructor"), true);
  assert.equal(parts.properties.constructor, "c");
  assert.equal(Object.getPrototypeOf({}), Object.prototype);
  assert.equal(({} as Record<string, unknown>).safe, undefined);

  const listed = parseFrontMatter(
    ["---", "__proto__:", "  - one", "  - two", "tags:", "  - __proto__", "---", "Body"].join(
      "\n",
    ),
  );
  assert.deepEqual(listed.properties.__proto__, ["one", "two"]);
  assert.deepEqual(listed.tags, ["__proto__"]);
  assert.equal(Object.getPrototypeOf(listed.properties), Object.prototype);
});

test("pack names and file names matching object keys stay plain", (t) => {
  const root = makeDir(t, "agnti-from-folder-key-names-");
  const folder = join(root, "__proto__");
  writeAt(join(folder, "toString.md"), "- One note\n");
  writeAt(join(folder, "__proto__.md"), "- Two note\n");

  const result = packFromFolder(folder, {
    name: "constructor",
    project: "hasOwnProperty",
    life: "personal",
    confidential: false,
  });
  assert.equal(result.manifest.name, "constructor");
  assert.equal(result.manifest.project, "hasOwnProperty");
  assert.deepEqual(
    result.manifest.files.map((file) => file.path),
    ["__proto__.md", "toString.md"],
  );
  assert.equal(checkPack(result.manifest).ok, true);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});

// Fault: parser functions threw TypeError on non-string text instead of a safe empty value.
test("note parsers answer with safe empty values for non-string input", () => {
  const badInputs: unknown[] = [
    null,
    undefined,
    42,
    true,
    1n,
    Symbol("text"),
    {},
    [],
    () => "text",
    new String("text"),
  ];
  for (const bad of badInputs) {
    assert.deepEqual(parseFrontMatter(bad as string), {
      properties: {},
      tags: [],
      aliases: [],
      body: "",
      bodyStartLine: 1,
    });
    assert.equal(cleanNoteText(bad as string), "");
    assert.deepEqual(tagsFromNote(bad as string), []);
    assert.deepEqual(findListItems(bad as string), []);
  }
  const items = findListItems("- Keep\n", 7 as unknown as string);
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, "note");
});

test("repeated calls on the same folder give the same answer", (t) => {
  const root = makeDir(t, "agnti-from-folder-repeat-");
  const folder = join(root, "Vault");
  writeAt(join(folder, "one.md"), "- One\n");
  writeAt(join(folder, "sub", "two.md"), "- Two\n");
  writeAt(join(folder, ".hidden.md"), "- Hidden\n");
  writeAt(join(folder, "image.png"), Buffer.from([1, 2, 3]));
  const options = {
    name: "Same Name",
    project: "Same Project",
    life: "work" as const,
    confidential: true,
  };

  const first = packFromFolder(folder, options);
  const second = packFromFolder(folder, options);
  assert.deepEqual(second, first);

  const text = "---\ntags: [a]\n---\n- One [[Link]]\n";
  assert.deepEqual(parseFrontMatter(text), parseFrontMatter(text));
  assert.equal(cleanNoteText(text), cleanNoteText(text));
  assert.deepEqual(tagsFromNote(text), tagsFromNote(text));
  assert.deepEqual(findListItems(text), findListItems(text));
});

test("the person's files are byte-for-byte unchanged after a run", (t) => {
  const root = makeDir(t, "agnti-from-folder-checksum-");
  const folder = join(root, "Vault");
  writeAt(
    join(folder, "notes.md"),
    '---\ntags: [garden]\n---\n# Notes\n- "Café" 🚀\n',
  );
  writeAt(join(folder, "sub", "more.md"), "- More\n");
  writeAt(join(folder, "image.png"), Buffer.from([0, 1, 2, 255, 0, 7]));
  writeAt(join(folder, ".obsidian", "app.json"), '{"hidden":true}\n');
  writeAt(join(folder, "plain.txt"), "not markdown\n");

  const before = checksumTree(folder);
  const first = packFromFolder(folder, { life: "personal", confidential: false });
  const second = packFromFolder(folder, { life: "personal", confidential: false });
  assert.deepEqual(second, first);
  assert.deepEqual(checksumTree(folder), before);
  assert.equal(existsSync(join(folder, "pack.json")), false);
});

test("a vault of 3,000 notes keeps 500 files and reports the other 2,500", (t) => {
  const root = makeDir(t, "agnti-from-folder-vault-");
  const folder = join(root, "Vault");
  mkdirSync(folder, { recursive: true });
  for (let i = 0; i < 3000; i++) {
    writeFileSync(join(folder, `note-${String(i).padStart(4, "0")}.md`), "");
  }

  const result = packFromFolder(folder, { life: "personal", confidential: false });
  assert.equal(result.manifest.files.length, MAX_FILES);
  assert.equal(result.manifest.files[0].path, "note-0000.md");
  assert.equal(result.manifest.files[MAX_FILES - 1].path, "note-0499.md");
  assert.equal(result.skipped.length, 3000 - MAX_FILES);
  assert.equal(result.skipped[0].path, "note-0500.md");
  assert.ok(result.skipped.every((file) => /500/.test(file.reason)));
  assert.equal(checkPack(result.manifest).ok, true);
});

test("a note that is only front matter has an empty body and keeps its tags", () => {
  const text = [
    "---",
    "tags: [garden]",
    'aliases: [Shed, "Back yard"]',
    "---",
  ].join("\n");
  const parts = parseFrontMatter(text);
  assert.equal(parts.body, "");
  assert.equal(parts.bodyStartLine, 5);
  assert.deepEqual(parts.tags, ["garden"]);
  assert.deepEqual(parts.aliases, ["Shed", "Back yard"]);
  assert.equal(cleanNoteText(text), "");
  assert.deepEqual(findListItems(text), []);
  assert.deepEqual(tagsFromNote(text), ["garden"]);
});

test("front matter that never closes is treated as ordinary note text", () => {
  const text = ["---", "tags: [garden]", "- Keep this line", ""].join("\n");
  const parts = parseFrontMatter(text);
  assert.equal(parts.body, text);
  assert.equal(parts.bodyStartLine, 1);
  assert.deepEqual(parts.properties, {});
  assert.deepEqual(parts.tags, []);
  assert.deepEqual(tagsFromNote(text), []);
  assert.equal(cleanNoteText(text).includes("- Keep this line"), true);
  const items = findListItems(text);
  assert.deepEqual(items.map((item) => item.text), ["Keep this line"]);
  assert.equal(items[0].line, 3);
});

test("a note with Windows line endings parses cleanly without carriage returns", () => {
  const text =
    [
      "---",
      "tags: [garden]",
      "status: open",
      "---",
      "# Notes",
      "",
      "- [ ] Buy seeds #todo",
    ].join("\r\n") + "\r\n";
  const parts = parseFrontMatter(text);
  assert.deepEqual(parts.tags, ["garden"]);
  assert.equal(parts.properties.status, "open");
  assert.equal(parts.bodyStartLine, 5);
  assert.equal(parts.body.includes("\r"), false);
  assert.ok(parts.body.startsWith("# Notes"));
  const clean = cleanNoteText(text);
  assert.equal(clean.includes("\r"), false);
  assert.ok(clean.includes("- Buy seeds #todo"));
  const items = findListItems(text);
  assert.deepEqual(items.map((item) => item.text), ["Buy seeds #todo"]);
  assert.equal(items[0].line, 7);
  const tags = tagsFromNote(text);
  assert.ok(tags.includes("garden"));
  assert.ok(tags.includes("todo"));
});

test("file names with a trailing space, a leading dot or 200 characters are handled", (t) => {
  const root = makeDir(t, "agnti-from-folder-names-");
  const folder = join(root, "Vault");
  const trailName = "trail .md";
  const hiddenName = ".hidden.md";
  const endSpaceName = "note.md ";
  const longName = `${"x".repeat(MAX_PATH_CHARS - 3)}.md`;
  writeAt(join(folder, trailName), "- Trail\n");
  writeAt(join(folder, hiddenName), "- Hidden\n");
  writeAt(join(folder, endSpaceName), "- Not markdown\n");
  writeAt(join(folder, longName), "- Long\n");

  const result = packFromFolder(folder, { life: "personal", confidential: false });
  const expected = [trailName, longName].sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  assert.deepEqual(
    result.manifest.files.map((file) => file.path),
    expected,
  );
  assert.equal(result.manifest.files.some((file) => file.path === hiddenName), false);
  assert.equal(result.manifest.files.some((file) => file.path === endSpaceName), false);
  assert.deepEqual(result.skipped, []);
  assert.equal(checkPack(result.manifest).ok, true);
});

test("two notes whose names differ only by case are handled deterministically", (t) => {
  const root = makeDir(t, "agnti-from-folder-case-");
  const folder = join(root, "Vault");
  writeAt(join(folder, "Case.md"), "- Upper\n");
  writeAt(join(folder, "case.md"), "- Lower\n");
  const present = readdirSync(folder).filter((name) => name.toLowerCase() === "case.md");

  const first = packFromFolder(folder, { life: "personal", confidential: false });
  const second = packFromFolder(folder, { life: "personal", confidential: false });
  assert.deepEqual(second, first);
  assert.equal(first.manifest.files.length, present.length);
  if (present.length === 2) {
    assert.deepEqual(
      first.manifest.files.map((file) => file.path),
      ["Case.md", "case.md"],
    );
  } else {
    assert.equal(first.manifest.files.length, 1);
    assert.equal(first.manifest.files[0].path.toLowerCase(), "case.md");
  }
  assert.equal(checkPack(first.manifest).ok, true);
});

// Fault: a notes folder that was itself a symbolic link was followed instead of refused.
test("a notes folder that is itself a symbolic link is refused plainly", (t) => {
  const root = makeDir(t, "agnti-from-folder-root-link-");
  const real = join(root, "Real Notes");
  writeAt(join(real, "notes.md"), "- Real note\n");
  const link = join(root, "Linked Notes");
  symlinkSync(real, link);

  assert.throws(
    () => packFromFolder(link, { life: "personal", confidential: false }),
    plainError(/symbolic link/),
  );
});

// Fault: an unreadable note was listed as readable instead of being reported and left out.
test("an unreadable file is reported while the rest of the notes are carried on", (t) => {
  const root = makeDir(t, "agnti-from-folder-unreadable-");
  const folder = join(root, "Vault");
  const locked = join(folder, "locked.md");
  writeAt(join(folder, "a.md"), "- A\n");
  writeAt(locked, "- Locked\n");
  writeAt(join(folder, "z.md"), "- Z\n");
  chmodSync(locked, 0o000);
  try {
    const result = packFromFolder(folder, { life: "personal", confidential: false });
    assert.deepEqual(
      result.manifest.files.map((file) => file.path),
      ["a.md", "z.md"],
    );
    assert.deepEqual(result.skipped, [{ path: "locked.md", reason: "cannot be read" }]);
    assert.equal(checkPack(result.manifest).ok, true);
  } finally {
    chmodSync(locked, 0o600);
  }
});
