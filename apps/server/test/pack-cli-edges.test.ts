import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { format } from "node:util";
import { main } from "../src/packs/cli.ts";
import { runCli, type CliRun } from "./run-cli.ts";

const CLI = resolve(dirname(fileURLToPath(import.meta.url)), "../src/packs/cli.ts");

function makeDir(t: { after: (fn: () => void) => void }, prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function goodManifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    packVersion: 1,
    name: "Garden Room",
    life: "personal",
    confidential: false,
    files: [{ path: "notes.md", kind: "note" }],
    ...overrides,
  };
}

function makePack(
  dir: string,
  overrides: Record<string, unknown> = {},
  rawManifest: string | null = null,
  files: Record<string, string> = { "notes.md": "- A made-up note about cedar cladding.\n" },
): void {
  mkdirSync(dir, { recursive: true });
  if (rawManifest !== null) {
    writeFileSync(join(dir, "pack.json"), rawManifest);
  } else {
    writeFileSync(join(dir, "pack.json"), JSON.stringify(goodManifest(overrides)));
  }
  for (const [name, content] of Object.entries(files)) {
    const full = join(dir, name);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
}

/**
 * Runs the command's own main() here and keeps what it printed. A new process for each of the 70 or
 * so commands below took over 30 seconds, nearly all of it spent loading the same files again. The
 * first test holds that this and a process of its own give the same answer.
 */
function runHere(args: string[]): CliRun {
  const out: string[] = [];
  const err: string[] = [];
  const { log, error } = console;
  console.log = (...words: unknown[]) => { out.push(`${format(...words)}\n`); };
  console.error = (...words: unknown[]) => { err.push(`${format(...words)}\n`); };
  try {
    const status = main(args);
    return { status, stdout: out.join(""), stderr: err.join("") };
  } finally {
    console.log = log;
    console.error = error;
  }
}

function runCheck(packDir: string): CliRun {
  return runHere(["check", packDir]);
}

function runLoad(packDir: string, dataDir: string): CliRun {
  return runHere([packDir, dataDir]);
}

function runExport(
  project: string,
  outDir: string,
  dataDir: string,
  extra: string[] = [],
): CliRun {
  return runHere(["export", project, outDir, dataDir, ...extra]);
}

function assertNoLeak(result: CliRun, root?: string): void {
  const output = result.stdout + result.stderr;
  assert.equal(output.includes(homedir()), false, "printed the home folder");
  if (root !== undefined) {
    assert.equal(output.includes(root), false, "printed a full folder path");
  }
  assert.equal(/\n\s+at\s/.test(output), false, "printed a stack trace");
  assert.equal(/\.(?:ts|mjs|js):\d+/.test(output), false, "printed a code location");
  assert.equal(output.includes("TypeError"), false, "printed a TypeError");
  assert.equal(output.includes("ReferenceError"), false, "printed a ReferenceError");
}

function assertRefused(result: CliRun, patterns: RegExp[], root?: string): void {
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stdout, "");
  const lines = result.stderr.trim().split(/\r?\n/).filter(Boolean);
  assert.equal(lines.length, 1, result.stderr);
  assert.match(lines[0], /^refused: /);
  for (const pattern of patterns) assert.match(lines[0], pattern);
  assertNoLeak(result, root);
}

function assertCheckProblems(result: CliRun, patterns: RegExp[], root?: string): void {
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stderr, "");
  assert.equal(result.stdout.includes("ready to load"), false);
  const problems = result.stdout.split(/\r?\n/).filter((line) => line.startsWith("problem: "));
  assert.ok(problems.length >= 1, result.stdout);
  for (const pattern of patterns) assert.match(result.stdout, pattern);
  assertNoLeak(result, root);
}

test("the command in a process of its own prints and exits just as main() does here", (t) => {
  const root = makeDir(t, "agnti-pack-cli-own-process-");
  const good = join(root, "good");
  const bad = join(root, "bad");
  makePack(good, { project: "Garden Room" });
  makePack(bad, {}, "{ not json", {});

  const commands = (at: string): [string, string[], number][] => [
    ["usage", [], 2],
    ["help", ["--help"], 0],
    ["check, ready", ["check", good], 0],
    ["check, a problem", ["check", bad], 1],
    ["load", [good, join(at, "data")], 0],
    ["load, refused", [bad, join(at, "data")], 1],
    ["export", ["export", "Garden Room", join(at, "out"), join(at, "data")], 0],
    ["export, refused", ["export", "No Such Project", join(at, "out"), join(at, "data")], 1],
  ];
  const own = commands(join(root, "own"));
  const here = commands(join(root, "here"));
  for (const [i, [label, args, status]] of own.entries()) {
    const result = runCli(CLI, args);
    assert.equal(result.status, status, `${label}: ${result.stderr}`);
    if (status === 0) assert.equal(result.stderr, "", label);
    assert.deepEqual(runHere(here[i][1]), result, label);
    assertNoLeak(result, root);
  }
  assert.equal(
    readFileSync(join(root, "own", "out", "pack.json"), "utf8"),
    readFileSync(join(root, "here", "out", "pack.json"), "utf8"),
  );
});

// Fault: no arguments printed usage and exited 1 instead of 2.
test("no arguments prints the plain usage on standard error and exits 2", () => {
  const result = runHere([]);
  assert.equal(result.status, 2);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^usage: node \S*packs\/cli\.ts <pack folder> <data folder>\n$/);
  assertNoLeak(result);
});

test("an unknown word prints plain usage and exits 2", () => {
  for (const args of [["frobnicate"], ["frobnicate", "one", "two"]]) {
    const result = runHere(args);
    assert.equal(result.status, 2, args.join(" "));
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^usage: node \S*packs\/cli\.ts <pack folder> <data folder>\n$/);
    assertNoLeak(result);
  }
});

test("wrong word counts for check and export print usage and exit 2", (t) => {
  const root = makeDir(t, "agnti-pack-cli-args-");
  const pack = join(root, "pack");
  const data = join(root, "data");
  const out = join(root, "out");
  makePack(pack);

  const cases: [string[], RegExp][] = [
    [["check"], /check <pack folder>/],
    [["check", pack, "extra"], /check <pack folder>/],
    [["export", "Garden Room", out], /export <project>/],
    [["export", "Garden Room", out, data, "extra"], /export <project>/],
    [["export", "Garden Room", out, data, "--other"], /export <project>/],
  ];
  for (const [args, expected] of cases) {
    const result = runHere(args);
    assert.equal(result.status, 2, args.join(" "));
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^usage: node \S*packs\/cli\.ts /);
    assert.match(result.stderr, expected);
    assertNoLeak(result, root);
  }
  assert.equal(existsSync(data), false);
  assert.equal(existsSync(out), false);
});

// Fault: --help printed a usage error on standard error and exited 1.
test("--help prints all three usages on standard output and exits 0", () => {
  for (const flag of ["--help", "-h"]) {
    const result = runHere([flag]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "");
    assert.match(result.stdout, /usage: node \S*packs\/cli\.ts <pack folder> <data folder>/);
    assert.match(result.stdout, /usage: node \S*packs\/cli\.ts check <pack folder>/);
    assert.match(result.stdout, /usage: node \S*packs\/cli\.ts export <project> <out folder> <data folder> \[--confidential\]/);
    assertNoLeak(result);
  }
});

test("an empty pack.json is refused as invalid JSON with a plain fix", (t) => {
  const root = makeDir(t, "agnti-pack-cli-empty-json-");
  const pack = join(root, "pack");
  const data = join(root, "data");
  makePack(pack, {}, "", { "notes.md": "- A made-up note.\n" });

  const check = runCheck(pack);
  assertCheckProblems(check, [/pack\.json is not valid JSON/, /fix the JSON syntax/], root);
  assert.match(check.stdout, /^pack unknown: 0 files, 0 items$/m);

  const load = runLoad(pack, data);
  assertRefused(load, [/pack\.json is not valid JSON/, /fix the JSON syntax/], root);
  assert.equal(existsSync(data), false);
});

test("an empty files list and an empty file entry are refused with plain fixes", (t) => {
  const root = makeDir(t, "agnti-pack-cli-empty-files-");
  const data = join(root, "data");

  const noFiles = join(root, "no-files");
  makePack(noFiles, { files: [] }, null, {});
  const checkNoFiles = runCheck(noFiles);
  assertCheckProblems(
    checkNoFiles,
    [/files must have at least 1 file/, /list at least 1 file in pack\.json/],
    root,
  );
  assertRefused(runLoad(noFiles, data), [/files must have at least 1 file/], root);

  const emptyEntry = join(root, "empty-entry");
  makePack(emptyEntry, { files: [{}] }, null, {});
  const checkEmpty = runCheck(emptyEntry);
  assertCheckProblems(
    checkEmpty,
    [/file 1: path is required/, /add a path ending in \.md/, /file 1: kind is required/, /add a kind/],
    root,
  );
  assertRefused(
    runLoad(emptyEntry, data),
    [/file 1: path is required/, /file 1: kind is required/],
    root,
  );
  assert.equal(existsSync(data), false);
});

test("a manifest missing every required field lists each missing field and its fix", (t) => {
  const root = makeDir(t, "agnti-pack-cli-missing-");
  const pack = join(root, "pack");
  const data = join(root, "data");
  makePack(pack, {}, "{}", {});

  const check = runCheck(pack);
  assertCheckProblems(
    check,
    [
      /packVersion is required/,
      /add "packVersion": 1/,
      /name is required/,
      /life is required/,
      /confidential must be given as true or false/,
      /files is required/,
    ],
    root,
  );
  const problems = check.stdout.split(/\r?\n/).filter((line) => line.startsWith("problem: "));
  assert.equal(problems.length, 5, check.stdout);

  const load = runLoad(pack, data);
  assertRefused(
    load,
    [
      /packVersion is required/,
      /name is required/,
      /life is required/,
      /confidential must be given as true or false/,
      /files is required/,
    ],
    root,
  );
  assert.equal(existsSync(data), false);
});

// Fault: a file entry that was not an object lost its specific fix and fell back to the generic line.
test("wrong types and wrong shapes are refused with plain problems, not a crash", (t) => {
  const root = makeDir(t, "agnti-pack-cli-types-");
  const cases: [string, RegExp[]][] = [
    ["null", [/the pack must be an object/]],
    ["[]", [/the pack must be an object/]],
    ['"a pack"', [/the pack must be an object/]],
    ["42", [/the pack must be an object/]],
    [
      JSON.stringify(
        goodManifest({
          packVersion: "1",
          name: 5,
          project: 7,
          life: "school",
          confidential: "false",
          files: {},
        }),
      ),
      [
        /packVersion must be 1/,
        /name must be text/,
        /project must be text/,
        /life must be "work" or "personal"/,
        /confidential must be true or false/,
        /files must be a list/,
      ],
    ],
    [
      JSON.stringify(goodManifest({ files: [{ path: 5, kind: 7 }] })),
      [/file 1: path must be text/, /file 1: kind must be note, decision, fact or commitment/],
    ],
    [
      JSON.stringify(goodManifest({ files: ["notes.md"] })),
      [/file 1: each file entry must be an object/, /write it as/],
    ],
    [
      JSON.stringify(goodManifest({ files: [null] })),
      [/file 1: each file entry must be an object/, /write it as/],
    ],
    [
      JSON.stringify(goodManifest({ files: [{ path: "notes.md", kind: "note", extra: true }] })),
      [/file 1: unknown key "extra"/, /remove that key/],
    ],
    [
      JSON.stringify(
        goodManifest({
          files: [
            { path: "notes.md", kind: "note" },
            { path: "notes.md", kind: "note" },
          ],
        }),
      ),
      [/appears more than once/, /list each file only once/],
    ],
  ];

  for (let i = 0; i < cases.length; i++) {
    const [raw, patterns] = cases[i];
    const pack = join(root, `types-${i}`);
    makePack(pack, {}, raw, {});
    const check = runCheck(pack);
    assertCheckProblems(check, patterns, root);
    for (const problem of check.stdout.split(/\r?\n/).filter((line) => line.startsWith("problem: "))) {
      assert.equal(problem.endsWith("check the pack folder and run again"), false, problem);
    }
  }

  const data = join(root, "data");
  assertRefused(
    runLoad(join(root, "types-0"), data),
    [/the pack must be an object/],
    root,
  );
  assertRefused(
    runLoad(join(root, "types-4"), data),
    [/packVersion must be 1/, /name must be text/, /files must be a list/],
    root,
  );
  assert.equal(existsSync(data), false);
});

test("unknown keys named toString and __proto__ are refused plainly and pollute nothing", (t) => {
  const root = makeDir(t, "agnti-pack-cli-keys-");
  const pack = join(root, "pack");
  const raw = JSON.stringify(goodManifest()).replace(
    /}$/,
    ',"toString":"x","__proto__":{"polluted":true}}',
  ).replace(
    '"kind":"note"}',
    '"kind":"note","toString":"x","__proto__":true}',
  );
  makePack(pack, {}, raw, {});

  const check = runCheck(pack);
  assertCheckProblems(
    check,
    [
      /unknown key "__proto__"/,
      /unknown key "toString"/,
      /file 1: unknown key "__proto__"/,
      /file 1: unknown key "toString"/,
      /remove that key/,
    ],
    root,
  );
  assertRefused(
    runLoad(pack, join(root, "data")),
    [/unknown key "__proto__"/, /file 1: unknown key "toString"/],
    root,
  );
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.equal(Object.getPrototypeOf({}), Object.prototype);
});

test("names such as toString and __proto__ as pack names and paths work plainly", (t) => {
  const root = makeDir(t, "agnti-pack-cli-key-values-");
  const data = join(root, "data");

  const first = join(root, "first");
  makePack(
    first,
    {
      name: "__proto__",
      files: [{ path: "toString.md", kind: "note" }],
    },
    null,
    { "toString.md": "- A safe item.\n" },
  );
  const firstCheck = runCheck(first);
  assert.equal(firstCheck.status, 0, firstCheck.stderr);
  assert.equal(firstCheck.stdout, "pack __proto__: 1 files, 1 items\nready to load\n");
  const firstLoad = runLoad(first, data);
  assert.equal(firstLoad.status, 0, firstLoad.stderr);
  assert.equal(firstLoad.stdout.trim(), "pack __proto__: 1 files, 1 items, 0 unchanged");
  assertNoLeak(firstCheck, root);
  assertNoLeak(firstLoad, root);

  const second = join(root, "second");
  makePack(
    second,
    {
      name: "toString",
      files: [{ path: "__proto__.md", kind: "note" }],
    },
    null,
    { "__proto__.md": "- A safe second item.\n" },
  );
  const secondCheck = runCheck(second);
  assert.equal(secondCheck.status, 0, secondCheck.stderr);
  assert.equal(secondCheck.stdout, "pack toString: 1 files, 1 items\nready to load\n");
  assertNoLeak(secondCheck, root);
});

test("the largest allowed name and path work and one character more is refused", (t) => {
  const root = makeDir(t, "agnti-pack-cli-largest-");
  const data = join(root, "data");
  const name80 = "n".repeat(80);
  const path200 = `${"p".repeat(197)}.md`;

  const max = join(root, "max");
  makePack(
    max,
    {
      name: name80,
      files: [{ path: path200, kind: "note" }],
    },
    null,
    { [path200]: "- The longest allowed line.\n" },
  );
  const maxCheck = runCheck(max);
  assert.equal(maxCheck.status, 0, maxCheck.stderr);
  assert.equal(maxCheck.stdout, `pack ${name80}: 1 files, 1 items\nready to load\n`);
  assertNoLeak(maxCheck, root);

  const longName = join(root, "long-name");
  makePack(longName, { name: "n".repeat(81) }, null, {});
  const nameCheck = runCheck(longName);
  assertCheckProblems(nameCheck, [/name must be 1 to 80 characters/, /use a name of 1 to 80 characters/], root);
  assertRefused(runLoad(longName, data), [/name must be 1 to 80 characters/], root);

  const longPath = join(root, "long-path");
  makePack(longPath, { files: [{ path: `${"p".repeat(198)}.md`, kind: "note" }] }, null, {});
  const pathCheck = runCheck(longPath);
  assertCheckProblems(pathCheck, [/path must be at most 200 characters/, /shorten the path/], root);
  assertRefused(runLoad(longPath, data), [/path must be at most 200 characters/], root);
  assert.equal(existsSync(data), false);
});

test("a pack of 500 files is accepted and one more is refused", (t) => {
  const root = makeDir(t, "agnti-pack-cli-many-files-");
  const pack = join(root, "pack");
  const files = Array.from({ length: 500 }, (_, i) => ({ path: `file-${i}.md`, kind: "note" }));
  makePack(pack, { name: "Many Files", files }, null, {});
  for (const entry of files) writeFileSync(join(pack, entry.path), "");

  const check = runCheck(pack);
  assert.equal(check.status, 0, check.stderr);
  assert.equal(check.stdout, "pack Many Files: 500 files, 0 items\nready to load\n");
  assertNoLeak(check, root);

  const tooMany = join(root, "too-many");
  const more = Array.from({ length: 501 }, (_, i) => ({ path: `file-${i}.md`, kind: "note" }));
  makePack(tooMany, { name: "Too Many", files: more }, null, {});
  const refused = runCheck(tooMany);
  assertCheckProblems(
    refused,
    [/files must have at most 500 files/, /list at most 500 files in pack\.json/],
    root,
  );
});

test("quotes, emoji and non-English letters in the pack name and path are kept plainly", (t) => {
  const root = makeDir(t, "agnti-pack-cli-text-");
  const pack = join(root, "pack");
  const data = join(root, "data");
  const name = 'Équipe "North" — 日本語 🚀';
  const path = "notes-café-日本語.md";
  const itemText = 'He said "café" — Привет 🙂';
  makePack(
    pack,
    {
      name,
      files: [{ path, kind: "note" }],
    },
    null,
    { [path]: `- ${itemText}\n` },
  );

  const check = runCheck(pack);
  assert.equal(check.status, 0, check.stderr);
  assert.equal(check.stdout, `pack ${name}: 1 files, 1 items\nready to load\n`);
  assert.equal(check.stdout.includes(itemText), false);
  assertNoLeak(check, root);

  const load = runLoad(pack, data);
  assert.equal(load.status, 0, load.stderr);
  assert.equal(load.stdout.trim(), `pack ${name}: 1 files, 1 items, 0 unchanged`);
  assert.equal(load.stdout.includes(itemText), false);
  assert.equal(load.stderr.includes(itemText), false);
  assertNoLeak(load, root);
});

test("a folder that does not exist is refused plainly and writes no data", (t) => {
  const root = makeDir(t, "agnti-pack-cli-missing-folder-");
  const missing = join(root, "missing-pack");
  const data = join(root, "data");

  const check = runCheck(missing);
  assertCheckProblems(
    check,
    [/no readable pack\.json/, /put a readable pack\.json in the pack folder/],
    root,
  );
  assert.match(check.stdout, /^pack unknown: 0 files, 0 items$/m);

  const load = runLoad(missing, data);
  assertRefused(
    load,
    [/no readable pack\.json/, /put a readable pack\.json in the pack folder/],
    root,
  );
  assert.equal(existsSync(data), false);
});

test("a folder that is not a pack is refused plainly", (t) => {
  const root = makeDir(t, "agnti-pack-cli-not-pack-");
  const empty = join(root, "empty-folder");
  const plainFile = join(root, "plain-file");
  mkdirSync(empty);
  writeFileSync(plainFile, "just a file\n");
  const data = join(root, "data");

  for (const folder of [empty, plainFile]) {
    const check = runCheck(folder);
    assertCheckProblems(
      check,
      [/no readable pack\.json/, /put a readable pack\.json in the pack folder/],
      root,
    );
    const load = runLoad(folder, data);
    assertRefused(
      load,
      [/no readable pack\.json/, /put a readable pack\.json in the pack folder/],
      root,
    );
  }
  assert.equal(existsSync(data), false);
});

test("paths with spaces work for check, load and export", (t) => {
  const root = makeDir(t, "agnti-pack-cli-spaces-");
  const pack = join(root, "pack folder with spaces");
  const data = join(root, "data folder with spaces");
  const out = join(root, "export folder with spaces");
  makePack(
    pack,
    {
      name: "Space Pack",
      project: "Space Project",
      files: [{ path: "notes.md", kind: "note" }],
    },
    null,
    { "notes.md": "- A made-up line about shelves.\n" },
  );

  const check = runCheck(pack);
  assert.equal(check.status, 0, check.stderr);
  assert.equal(check.stdout, "pack Space Pack: 1 files, 1 items\nready to load\n");

  const load = runLoad(pack, data);
  assert.equal(load.status, 0, load.stderr);
  assert.equal(load.stdout.trim(), "pack Space Pack: 1 files, 1 items, 0 unchanged");

  const exported = runExport("Space Project", out, data);
  assert.equal(exported.status, 0, exported.stderr);
  assert.equal(exported.stdout.trim(), "project Space Project: 5 files, 1 items written");
  assert.equal(readFileSync(join(out, "notes.md"), "utf8"), "- A made-up line about shelves.\n");
});

test("a half-good pack lists every refused part and exits 1", (t) => {
  const root = makeDir(t, "agnti-pack-cli-half-");
  const pack = join(root, "pack");
  const data = join(root, "data");
  const itemText = "A made-up item that must not be printed.";
  makePack(
    pack,
    {
      name: "Half Good",
      files: [
        { path: "good.md", kind: "note" },
        { path: "../outside.md", kind: "diary" },
        { path: "good.md", kind: "note" },
      ],
    },
    null,
    { "good.md": `- ${itemText}\n` },
  );

  const check = runCheck(pack);
  assertCheckProblems(
    check,
    [
      /pack Half Good: 3 files, 0 items/,
      /file 2: path must not contain "\.\."/,
      /file 2: kind must be note, decision, fact or commitment/,
      /file 3: path "good\.md" appears more than once/,
    ],
    root,
  );
  assert.equal(check.stdout.includes(itemText), false);

  const load = runLoad(pack, data);
  assertRefused(
    load,
    [
      /file 2: path must not contain "\.\."/,
      /file 2: kind must be note, decision, fact or commitment/,
      /file 3: path "good\.md" appears more than once/,
    ],
    root,
  );
  assert.equal(load.stderr.includes(itemText), false);
  assert.equal(existsSync(data), false);
});

test("repeated check and refused load calls give the same answer", (t) => {
  const root = makeDir(t, "agnti-pack-cli-repeat-");
  const data = join(root, "data");

  const good = join(root, "good");
  makePack(good);
  const first = runCheck(good);
  const second = runCheck(good);
  assert.equal(first.status, 0, first.stderr);
  assert.deepEqual(second, first);

  const bad = join(root, "bad");
  makePack(bad, { name: "Bad Repeat", files: [{ path: "notes.md", kind: "note" }, {}] }, null, {});
  const badFirst = runCheck(bad);
  const badSecond = runCheck(bad);
  assert.equal(badFirst.status, 1);
  assert.deepEqual(badSecond, badFirst);

  const loadFirst = runLoad(bad, data);
  const loadSecond = runLoad(bad, data);
  assertRefused(loadFirst, [/file 2: path is required/, /file 2: kind is required/], root);
  assert.deepEqual(loadSecond, loadFirst);
  assert.equal(existsSync(data), false);
});

test("check mode reports a missing file or a folder with its rule and fix", (t) => {
  const root = makeDir(t, "agnti-pack-cli-check-files-");

  const missing = join(root, "missing");
  makePack(missing, { name: "Missing File" }, null, {});
  const missingCheck = runCheck(missing);
  assertCheckProblems(
    missingCheck,
    [
      /^pack Missing File: 1 files, 0 items$/m,
      /pack file is missing: notes\.md/,
      /add that file to the pack folder or remove it from pack\.json/,
    ],
    root,
  );

  const folder = join(root, "folder");
  makePack(folder, { name: "Folder File" }, null, {});
  mkdirSync(join(folder, "notes.md"));
  const folderCheck = runCheck(folder);
  assertCheckProblems(
    folderCheck,
    [
      /pack file is not a regular file: notes\.md/,
      /use a plain \.md file, not a folder/,
    ],
    root,
  );
});

// Fault: an unreadable file surfaced a raw filesystem error that printed the full folder path.
test("an unreadable file is refused plainly without its path or a stack trace", (t) => {
  const root = makeDir(t, "agnti-pack-cli-unreadable-");
  const pack = join(root, "pack");
  const data = join(root, "data");
  makePack(pack, { name: "Locked File" }, null, { "notes.md": "- A locked note.\n" });
  if ((process.getuid?.() ?? -1) === 0) {
    t.skip("root can read a locked file");
    return;
  }

  const note = join(pack, "notes.md");
  chmodSync(note, 0o000);
  try {
    const check = runCheck(pack);
    assert.equal(check.status, 1);
    assert.equal(check.stderr, "");
    assert.match(check.stdout, /pack file cannot be read; check the file is readable/);
    assert.equal(check.stdout.includes("EACCES"), false);
    assert.equal(check.stdout.includes("permission denied"), false);
    assertNoLeak(check, root);

    const load = runLoad(pack, data);
    assertRefused(load, [/pack file cannot be read/, /check the file is readable/], root);
    assert.equal(load.stderr.includes("EACCES"), false);
    assert.equal(existsSync(data), false);
  } finally {
    chmodSync(note, 0o600);
  }
});

// Fault: a data folder that was an existing file surfaced a raw filesystem error with its full path.
test("a data folder that is an existing file is refused plainly without a path", (t) => {
  const root = makeDir(t, "agnti-pack-cli-data-file-");
  const pack = join(root, "pack");
  const dataFile = join(root, "data-is-a-file");
  const out = join(root, "out");
  makePack(pack);
  writeFileSync(dataFile, "not a folder\n");

  const load = runLoad(pack, dataFile);
  assertRefused(
    load,
    [/the data folder cannot be created/, /check the data folder path/],
    root,
  );
  assert.equal(load.stderr.includes("EEXIST"), false);

  const exported = runExport("Garden Room", out, dataFile);
  assert.equal(exported.status, 1);
  assert.equal(exported.stdout, "");
  assert.match(exported.stderr, /the data folder cannot be created/);
  assert.equal(exported.stderr.includes("EEXIST"), false);
  assertNoLeak(exported, root);
  assert.equal(existsSync(out), false);
});

// Fault: export refused a folder inside a repository by printing its full path raw.
test("export refuses a folder inside a repository with plain words and no path", (t) => {
  const root = makeDir(t, "agnti-pack-cli-export-repo-");
  const repo = join(root, "repo");
  mkdirSync(join(repo, ".git"), { recursive: true });
  const pack = join(root, "pack");
  const data = join(root, "data");
  const out = join(root, "out");
  makePack(pack, { project: "Garden Room" });

  const outInRepo = join(repo, "out");
  const first = runExport("Garden Room", outInRepo, data);
  assert.equal(first.status, 1);
  assert.equal(first.stdout, "");
  assert.match(first.stderr, /the out folder is inside a repository/);
  assert.match(first.stderr, /move the out folder outside any repository and run again/);
  assertNoLeak(first, root);
  assert.equal(existsSync(outInRepo), false);

  const dataInRepo = join(repo, "data");
  const second = runExport("Garden Room", out, dataInRepo);
  assert.equal(second.status, 1);
  assert.equal(second.stdout, "");
  assert.match(second.stderr, /the data folder is inside a repository/);
  assert.match(second.stderr, /move the data folder outside any repository and run again/);
  assertNoLeak(second, root);
  assert.equal(existsSync(dataInRepo), false);
  assert.equal(existsSync(out), false);
});

test("no failure prints the home folder, a folder path or a stack trace", (t) => {
  const root = makeDir(t, "agnti-pack-cli-leaks-");
  const data = join(root, "data");
  const out = join(root, "out");
  const bad = join(root, "bad");
  makePack(bad, {}, "{ not json", {});

  const results: CliRun[] = [
    runHere([]),
    runCheck(bad),
    runLoad(bad, data),
    runExport("No Such Project", out, data),
    runLoad(join(root, "no-such-pack"), data),
  ];

  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "keep.txt"), "keep\n");
  results.push(runExport("No Such Project", out, data));

  for (const result of results) {
    assert.notEqual(result.status, 0);
    assertNoLeak(result, root);
    const output = result.stdout + result.stderr;
    assert.equal(output.includes("node:internal"), false);
    assert.equal(output.includes("Error:"), false);
  }
});
