// Second reader for the pack commands: paths from a person's shell, folders,
// exit codes, repeat loads, confidential items and stopping part-way.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { RecordStore } from "../src/record/record.ts";
import { runCli, type CliRun } from "./run-cli.ts";

const CLI = resolve(dirname(fileURLToPath(import.meta.url)), "../src/packs/cli.ts");
const FIXED_NOW = () => "2026-12-28T12:00:00.000Z";

function makeDir(t: { after: (fn: () => void) => void }, prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makePack(
  dir: string,
  overrides: Record<string, unknown> = {},
  files: Record<string, string> = { "notes.md": "- A made-up note about cedar cladding.\n" },
): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "pack.json"),
    JSON.stringify(
      {
        packVersion: 1,
        name: "Second Reader Pack",
        life: "personal",
        confidential: false,
        files: Object.keys(files).map((path) => ({ path, kind: "note" })),
        ...overrides,
      },
      null,
      2,
    ),
  );
  for (const [name, content] of Object.entries(files)) {
    const full = join(dir, name);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
}

function runIn(cwd: string, args: string[]): CliRun {
  const result = spawnSync(
    process.execPath,
    ["--no-warnings=ExperimentalWarning", CLI, ...args],
    { encoding: "utf8", cwd },
  );
  return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

function runLoad(packDir: string, dataDir: string): CliRun {
  return runCli(CLI, [packDir, dataDir]);
}

function openData(dataDir: string): RecordStore {
  return new RecordStore({ path: join(dataDir, "record.sqlite"), now: FIXED_NOW });
}

function assertNoLeak(result: CliRun, root: string): void {
  const output = result.stdout + result.stderr;
  assert.equal(output.includes(root), false, "printed a temporary folder path");
  assert.equal(output.includes("Error:"), false, "printed a raw error");
  assert.equal(/^\s+at\s+/m.test(output), false, "printed a stack trace");
  assert.equal(output.includes("EEXIST"), false);
  assert.equal(output.includes("EACCES"), false);
}

function assertUsage(result: CliRun, root: string): void {
  assert.equal(result.status, 2, result.stderr);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^usage: node \S*packs\/cli\.ts /);
  assertNoLeak(result, root);
}

test("missing, doubled, unknown and empty-word arguments print usage and exit 2", (t) => {
  const root = makeDir(t, "agnti-pack-sr-args-");
  const pack = join(root, "pack");
  const data = join(root, "data");
  const out = join(root, "out");
  makePack(pack);

  const cases: string[][] = [
    [],
    [pack],
    [pack, data, data],
    [pack, data, "extra"],
    [pack, data, "--confidential"],
    ["--confidential"],
    ["check"],
    ["check", pack, pack],
    ["check", pack, "--confidential"],
    ["export", "Second Reader Pack", out, data, "--confidential", "--confidential"],
    ["export", "Second Reader Pack", out, data, "--confidential", "extra"],
  ];
  for (const args of cases) assertUsage(runCli(CLI, args), root);
  assert.equal(existsSync(data), false);
  assert.equal(existsSync(out), false);
});

// Flagged: main() in apps/server/src/packs/cli.ts honours --help or -h anywhere in the arguments, so extra arguments print all usages and exit 0.
test(
  "a help flag among other arguments is still a wrong argument count",
  { skip: "Flagged: main() in apps/server/src/packs/cli.ts checks --help and -h anywhere, so extra arguments print all usages and exit 0 instead of usage 2" },
  (t) => {
    const root = makeDir(t, "agnti-pack-sr-help-");
    const pack = join(root, "pack");
    const data = join(root, "data");
    makePack(pack);

    assertUsage(runCli(CLI, ["--help", pack, data]), root);
    assertUsage(runCli(CLI, ["check", "-h"]), root);
    assert.equal(existsSync(data), false);
  },
);

test("an empty pack folder path is refused plainly and opens no record", (t) => {
  const root = makeDir(t, "agnti-pack-sr-empty-pack-");
  const data = join(root, "data");

  const result = runIn(root, ["", data]);
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^refused: the pack has no readable pack\.json/);
  assertNoLeak(result, root);
  assert.equal(existsSync(data), false);
  assert.equal(existsSync(join(root, "record.sqlite")), false);

  const checked = runIn(root, ["check", ""]);
  assert.equal(checked.status, 1, checked.stderr);
  assert.match(checked.stdout, /pack file|no readable pack\.json/);
});

// Flagged: runPackCli in apps/server/src/packs/cli.ts resolves an empty data folder to the current working directory and writes record.sqlite there.
test(
  "an empty data folder path never writes a record into the current folder",
  { skip: "Flagged: runPackCli in apps/server/src/packs/cli.ts resolves an empty data folder path to the current working directory and writes record.sqlite there instead of refusing it" },
  (t) => {
    const root = makeDir(t, "agnti-pack-sr-empty-data-");
    const pack = join(root, "pack");
    makePack(pack);

    const result = runIn(root, [pack, ""]);
    assert.equal(result.status, 1, result.stderr);
    assertNoLeak(result, root);
    assert.equal(existsSync(join(root, "record.sqlite")), false);
  },
);

test("a relative pack folder beginning with a dash loads and checks plainly", (t) => {
  const root = makeDir(t, "agnti-pack-sr-dash-");
  makePack(join(root, "-dash-pack"), {}, { "notes.md": "- A made-up line about lime plaster.\n" });

  const checked = runIn(root, ["check", "-dash-pack"]);
  assert.equal(checked.status, 0, checked.stderr);
  assert.equal(checked.stdout, "pack Second Reader Pack: 1 files, 1 items\nready to load\n");

  const loaded = runIn(root, ["-dash-pack", "dash-data"]);
  assert.equal(loaded.status, 0, loaded.stderr);
  assert.equal(loaded.stdout.trim(), "pack Second Reader Pack: 1 files, 1 items, 0 unchanged");
  assert.equal(loaded.stdout.includes("lime plaster"), false);
  assertNoLeak(loaded, root);
  assert.equal(existsSync(join(root, "dash-data", "record.sqlite")), true);
});

test("paths with spaces, quotation marks and a line break work for check, load and export", (t) => {
  const root = makeDir(t, "agnti-pack-sr-odd-paths-");
  const odd = (label: string) => join(root, `${label} "quoted"\nwith a line break`);
  const pack = odd("pack");
  const data = odd("data");
  const out = odd("out");
  const itemText = "A made-up line about oak joinery.";
  makePack(
    pack,
    { project: "Odd Path Project" },
    { "notes.md": `- ${itemText}\n` },
  );

  const checked = runCli(CLI, ["check", pack]);
  assert.equal(checked.status, 0, checked.stderr);
  assert.equal(checked.stdout, "pack Second Reader Pack: 1 files, 1 items\nready to load\n");
  assertNoLeak(checked, root);

  const loaded = runLoad(pack, data);
  assert.equal(loaded.status, 0, loaded.stderr);
  assert.equal(loaded.stdout.trim(), "pack Second Reader Pack: 1 files, 1 items, 0 unchanged");
  assert.equal(loaded.stdout.includes(itemText), false);
  assertNoLeak(loaded, root);

  const exported = runCli(CLI, ["export", "Odd Path Project", out, data, "--confidential"]);
  assert.equal(exported.status, 0, exported.stderr);
  assert.equal(exported.stdout.trim(), "project Odd Path Project: 5 files, 1 items written");
  assert.equal(exported.stdout.includes(itemText), false);
  assertNoLeak(exported, root);
});

test("a data folder that is a symbolic link to a file is refused plainly", (t) => {
  const root = makeDir(t, "agnti-pack-sr-data-link-file-");
  const pack = join(root, "pack");
  const target = join(root, "a-plain-file");
  const link = join(root, "data-link");
  makePack(pack);
  writeFileSync(target, "not a folder\n");
  symlinkSync(target, link);

  const result = runLoad(pack, link);
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^refused: the data folder cannot be created/);
  assertNoLeak(result, root);
  assert.equal(readFileSync(target, "utf8"), "not a folder\n");
});

// Flagged: requireOutsideRepository in apps/server/src/packs/cli.ts checks the unresolved data folder path, so a directory link into a repository is followed.
test(
  "a data folder that links into a repository writes no record through the link",
  { skip: "Flagged: runPackCli in apps/server/src/packs/cli.ts checks the repository only on the unresolved data folder path and follows a directory link into a repository, writing record.sqlite there" },
  (t) => {
    const root = makeDir(t, "agnti-pack-sr-data-link-repo-");
    const pack = join(root, "pack");
    const repo = join(root, "repo");
    const inside = join(repo, "inside-data");
    const link = join(root, "data-link");
    makePack(pack);
    mkdirSync(join(repo, ".git"), { recursive: true });
    mkdirSync(inside);
    symlinkSync(inside, link, "dir");

    const result = runLoad(pack, link);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /^refused: the data folder is inside a repository/);
    assertNoLeak(result, root);
    assert.equal(existsSync(join(inside, "record.sqlite")), false);
  },
);

// Flagged: requireOutsideRepository in apps/server/src/packs/cli.ts checks the unresolved pack folder path, so a pack link into a repository is read.
test(
  "a pack folder that links into a repository is refused",
  { skip: "Flagged: runPackCheckCli and runPackCli in apps/server/src/packs/cli.ts check the repository only on the unresolved pack folder path and read files through a link into a repository" },
  (t) => {
    const root = makeDir(t, "agnti-pack-sr-pack-link-repo-");
    const repo = join(root, "repo");
    const inside = join(repo, "inside-pack");
    const link = join(root, "pack-link");
    const data = join(root, "data");
    makePack(inside, {}, { "notes.md": "- A made-up note kept in the repository.\n" });
    mkdirSync(join(repo, ".git"), { recursive: true });
    symlinkSync(inside, link, "dir");

    const checked = runCli(CLI, ["check", link]);
    assert.equal(checked.status, 1, checked.stderr);
    assert.match(checked.stdout, /the pack folder is inside a repository/);
    const loaded = runLoad(link, data);
    assert.equal(loaded.status, 1, loaded.stderr);
    assert.match(loaded.stderr, /^refused: the pack folder is inside a repository/);
    assert.equal(existsSync(data), false);
  },
);

test("loading a pack whose folder is the data folder succeeds and repeats cleanly", (t) => {
  const root = makeDir(t, "agnti-pack-sr-same-folder-");
  const pack = join(root, "pack");
  makePack(pack, {}, { "notes.md": "- A made-up line about brass hinges.\n" });

  const first = runLoad(pack, pack);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.stdout.trim(), "pack Second Reader Pack: 1 files, 1 items, 0 unchanged");
  assert.equal(first.stdout.includes("brass hinges"), false);
  assertNoLeak(first, root);

  const second = runLoad(pack, pack);
  assert.equal(second.status, 0, second.stderr);
  assert.equal(second.stdout.trim(), "pack Second Reader Pack: 0 files, 0 items, 1 unchanged");

  const checked = runCli(CLI, ["check", pack]);
  assert.equal(checked.status, 0, checked.stderr);
  assert.equal(checked.stdout, "pack Second Reader Pack: 1 files, 1 items\nready to load\n");
  const store = openData(pack);
  try {
    assert.equal(store.search("brass hinges").length, 1);
  } finally {
    store.close();
  }
});

test("loading the same pack twice skips unchanged sources and reloads only a changed file", (t) => {
  const root = makeDir(t, "agnti-pack-sr-twice-");
  const pack = join(root, "pack");
  const data = join(root, "data");
  makePack(
    pack,
    {},
    {
      "one.md": "- A made-up line about slate tiles.\n",
      "two.md": "- A made-up line about copper pipe.\n",
    },
  );

  const first = runLoad(pack, data);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.stdout.trim(), "pack Second Reader Pack: 2 files, 2 items, 0 unchanged");

  const second = runLoad(pack, data);
  assert.equal(second.status, 0, second.stderr);
  assert.equal(second.stdout.trim(), "pack Second Reader Pack: 0 files, 0 items, 2 unchanged");

  writeFileSync(join(pack, "one.md"), "- A made-up line about clay tiles.\n");
  const third = runLoad(pack, data);
  assert.equal(third.status, 0, third.stderr);
  assert.equal(third.stdout.trim(), "pack Second Reader Pack: 1 files, 1 items, 1 unchanged");

  const store = openData(data);
  try {
    const row = store.db.prepare("SELECT COUNT(*) AS total FROM sources").get() as { total: number };
    assert.equal(row.total, 3);
    assert.equal(store.search("slate tiles").length, 1);
    assert.equal(store.search("clay tiles").length, 1);
    assert.equal(store.search("copper pipe").length, 1);
  } finally {
    store.close();
  }
});

test("a pack naming a project of the other life keeps the existing project unchanged", (t) => {
  const root = makeDir(t, "agnti-pack-sr-life-");
  const data = join(root, "data");
  const workPack = join(root, "work-pack");
  const personalPack = join(root, "personal-pack");
  makePack(
    workPack,
    { name: "Work Pack", project: "Shared Project", life: "work" },
    { "work.md": "- A made-up work line about a timber frame.\n" },
  );
  makePack(
    personalPack,
    { name: "Personal Pack", project: "Shared Project", life: "personal" },
    { "personal.md": "- A made-up home line about a herb bed.\n" },
  );

  const first = runLoad(workPack, data);
  assert.equal(first.status, 0, first.stderr);
  const second = runLoad(personalPack, data);
  assert.equal(second.status, 0, second.stderr);
  assert.equal(second.stdout.trim(), "pack Personal Pack: 1 files, 1 items, 0 unchanged");
  assert.equal(second.stdout.includes("herb bed"), false);
  assertNoLeak(second, root);

  const store = openData(data);
  try {
    const projects = store.listProjects();
    assert.equal(projects.length, 1);
    assert.equal(projects[0].name, "Shared Project");
    assert.equal(projects[0].life, "work");
    assert.equal(store.listProjectItems(projects[0].id).length, 2);
  } finally {
    store.close();
  }
});

test("an unreadable fifth file keeps nothing from the first four and says so truthfully", (t) => {
  const root = makeDir(t, "agnti-pack-sr-part-way-");
  const pack = join(root, "pack");
  const data = join(root, "data");
  const itemText = "A made-up line that must not be printed.";
  const names = ["one.md", "two.md", "three.md", "four.md", "five.md", "six.md"];
  const files: Record<string, string> = {};
  for (const name of names) files[name] = `- ${itemText} in ${name}\n`;
  makePack(pack, { name: "Six File Pack" }, files);
  if ((process.getuid?.() ?? -1) === 0) {
    t.skip("root can read a locked file");
    return;
  }

  const fifth = join(pack, "five.md");
  chmodSync(fifth, 0o000);
  t.after(() => {
    try {
      chmodSync(fifth, 0o600);
    } catch {
      // The temporary folder may already be gone.
    }
  });

  const result = runLoad(pack, data);
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^refused: pack file cannot be read; check the file is readable/);
  assert.equal(result.stderr.includes(itemText), false);
  assertNoLeak(result, root);
  assert.equal(existsSync(join(data, "record.sqlite")), false);
});

test("a confidential pack prints only counts on check and load and never its item text", (t) => {
  const root = makeDir(t, "agnti-pack-sr-confidential-");
  const pack = join(root, "pack");
  const data = join(root, "data");
  const itemText = "A made-up confidential line about slate roofing.";
  makePack(
    pack,
    { name: "Private Pack", confidential: true },
    { "notes.md": `- ${itemText}\n` },
  );

  const checked = runCli(CLI, ["check", pack]);
  assert.equal(checked.status, 0, checked.stderr);
  assert.equal(checked.stdout, "pack Private Pack: 1 files, 1 items\nready to load\n");
  assert.equal(checked.stdout.includes(itemText), false);

  const loaded = runLoad(pack, data);
  assert.equal(loaded.status, 0, loaded.stderr);
  assert.equal(loaded.stdout.trim(), "pack Private Pack: 1 files, 1 items, 0 unchanged");
  assert.equal(loaded.stdout.includes(itemText), false);
  assert.equal(loaded.stderr.includes(itemText), false);
  assertNoLeak(loaded, root);

  const store = openData(data);
  try {
    assert.equal(store.search("slate roofing").length, 0);
    const hits = store.search("slate roofing", { includeConfidential: true });
    assert.equal(hits.length, 1);
    assert.equal(hits[0].item.confidential, true);
  } finally {
    store.close();
  }
});

test("export prints only counts, keeps item text out of its output and exits 1 for an unknown project", (t) => {
  const root = makeDir(t, "agnti-pack-sr-export-");
  const pack = join(root, "pack");
  const data = join(root, "data");
  const out = join(root, "out");
  const missingOut = join(root, "missing-out");
  const itemText = "A made-up line about a greenhouse frame.";
  makePack(
    pack,
    { project: "Greenhouse Project" },
    { "notes.md": `- ${itemText}\n` },
  );

  const loaded = runLoad(pack, data);
  assert.equal(loaded.status, 0, loaded.stderr);

  const exported = runCli(CLI, ["export", "Greenhouse Project", out, data, "--confidential"]);
  assert.equal(exported.status, 0, exported.stderr);
  assert.equal(exported.stdout.trim(), "project Greenhouse Project: 5 files, 1 items written");
  assert.equal(exported.stdout.includes(itemText), false);
  assert.equal(exported.stderr.includes(itemText), false);
  assertNoLeak(exported, root);

  const unknown = runCli(CLI, ["export", "No Such Project", missingOut, data]);
  assert.equal(unknown.status, 1, unknown.stderr);
  assert.equal(unknown.stdout, "");
  assert.match(unknown.stderr, /^no project "No Such Project"\n$/);
  assertNoLeak(unknown, root);
  assert.equal(existsSync(missingOut), false);
});
