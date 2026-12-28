import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { RecordStore } from "../src/index.ts";
import { exportAll, safeFileStem } from "../src/record/export-all.ts";

const CLI = fileURLToPath(new URL("../src/record/export-all-cli.ts", import.meta.url));

function clock() {
  let t = Date.parse("2026-12-15T09:00:00Z");
  return () => new Date((t += 60_000)).toISOString();
}

function tempRoot(t: { after: (fn: () => void) => void }): string {
  const root = mkdtempSync(join(tmpdir(), "agnti-export-all-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function makeStore(root: string, now = clock()): { data: string; store: RecordStore } {
  const data = join(root, "data");
  mkdirSync(data, { recursive: true });
  return { data, store: new RecordStore({ path: join(data, "record.sqlite"), now }) };
}

function runCli(
  args: string[],
  dataDir?: string,
): { status: number | null; stdout: string; stderr: string } {
  const env: NodeJS.ProcessEnv = { ...process.env };
  if (dataDir === undefined) delete env.AGNTI_DATA_DIR;
  else env.AGNTI_DATA_DIR = dataDir;
  const result = spawnSync(
    process.execPath,
    ["--no-warnings=ExperimentalWarning", CLI, ...args],
    { encoding: "utf8", env },
  );
  return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

function readJson(file: string): { format: number; schema: number; items: unknown[] } {
  return JSON.parse(readFileSync(file, "utf8")) as {
    format: number;
    schema: number;
    items: unknown[];
  };
}

test("an empty record exports a loose Markdown page and an empty record.json", (t) => {
  const root = tempRoot(t);
  const { data, store } = makeStore(root);
  const schema = store.schemaVersion();
  store.close();
  const out = join(root, "out");
  const db = new DatabaseSync(join(data, "record.sqlite"), { readOnly: true });
  try {
    const result = exportAll(db, out);
    assert.deepEqual(result.files, ["no-project.md", "record.json", "settings.json"]);
    assert.equal(result.items, 0);
    assert.equal(result.confidentialLeftOut, 0);
    assert.equal(result.format, 1);
    assert.equal(result.schema, schema);
  } finally {
    db.close();
  }
  assert.match(readFileSync(join(out, "no-project.md"), "utf8"), /^# No project/m);
  assert.deepEqual(readJson(join(out, "record.json")), { format: 1, schema, items: [] });
  assert.equal(statSync(join(out, "record.json")).mode & 0o777, 0o600);
});

test("three projects and loose items each go to their own Markdown file", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const garden = store.addProject("Garden Room", "personal");
    const website = store.addProject("Website");
    const shed = store.addProject("Shed");
    const chat = store.addSource({ kind: "conversation", title: "A chat" });
    store.save({ kind: "fact", text: "Garden fact one.", origin: "said", sourceId: chat, projectId: garden });
    store.save({ kind: "note", text: "Garden note two.", origin: "said", sourceId: chat, projectId: garden });
    store.save({ kind: "decision", text: "Website decision.", origin: "said", sourceId: chat, projectId: website });
    store.save({ kind: "commitment", text: "Shed promise.", origin: "said", sourceId: chat, projectId: shed });
    store.save({ kind: "note", text: "Loose note one.", origin: "said", sourceId: chat });
    store.save({ kind: "fact", text: "Loose fact two.", origin: "said", sourceId: chat });

    const out = join(root, "out");
    const result = exportAll(store, out);
    assert.equal(result.items, 6);
    assert.equal(result.files.length, 6);
    assert.equal(new Set(result.files).size, 6);

    const gardenText = readFileSync(join(out, "Garden Room.md"), "utf8");
    assert.match(gardenText, /Garden fact one\./);
    assert.match(gardenText, /Garden note two\./);
    assert.ok(!gardenText.includes("Website decision"));
    assert.ok(!gardenText.includes("Loose note"));

    const websiteText = readFileSync(join(out, "Website.md"), "utf8");
    assert.match(websiteText, /Website decision\./);
    assert.ok(!websiteText.includes("Garden fact"));

    const shedText = readFileSync(join(out, "Shed.md"), "utf8");
    assert.match(shedText, /Shed promise\./);

    const looseText = readFileSync(join(out, "no-project.md"), "utf8");
    assert.match(looseText, /Loose note one\./);
    assert.match(looseText, /Loose fact two\./);
    assert.ok(!looseText.includes("Shed promise"));

    assert.equal(readJson(join(out, "record.json")).items.length, 6);
  } finally {
    store.close();
  }
});

test("superseded and undone items show what replaced them or when they were undone", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const source = store.addSource({ kind: "conversation", title: "Kitchen conversation" });
    const first = store.save({
      kind: "commitment",
      text: "Send the quote by Friday.",
      origin: "said",
      sourceId: source,
    });
    const second = store.supersede(first.id, {
      kind: "commitment",
      text: "Send the quote by Monday.",
      origin: "said",
      sourceId: source,
    });
    const undone = store.save({
      kind: "note",
      text: "Paint the fence green.",
      origin: "said",
      sourceId: source,
    });
    assert.equal(store.retract(undone.id, 3600), true);

    const out = join(root, "out");
    exportAll(store, out);
    const markdown = readFileSync(join(out, "no-project.md"), "utf8");
    assert.match(markdown, /Send the quote by Friday\./);
    assert.match(markdown, /Send the quote by Monday\./);
    assert.match(markdown, /superseded/i);
    assert.ok(markdown.includes(`item ${second.id}`));
    assert.match(markdown, /undone/i);
    assert.match(markdown, /Paint the fence green\./);
    assert.match(markdown, /the \d+(?:st|nd|rd|th) of December 2026/);
    assert.ok(!markdown.includes("2026-12-15T"));

    const json = readJson(join(out, "record.json"));
    const items = json.items as {
      id: number;
      supersededBy: number | null;
      retractedAt: string | null;
    }[];
    const old = items.find((item) => item.id === first.id)!;
    assert.equal(old.supersededBy, second.id);
    const retracted = items.find((item) => item.id === undone.id)!;
    assert.ok(retracted.retractedAt);
  } finally {
    store.close();
  }
});

test("confidential items are left out by default and included when asked", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    store.save({ kind: "fact", text: "Ordinary fact.", origin: "said", sourceId: source });
    store.save({
      kind: "fact",
      text: "Private gate code fact.",
      origin: "said",
      sourceId: source,
      confidential: true,
    });

    const plain = join(root, "plain");
    const plainResult = exportAll(store, plain);
    assert.equal(plainResult.items, 1);
    assert.equal(plainResult.confidentialLeftOut, 1);
    assert.ok(!readFileSync(join(plain, "no-project.md"), "utf8").includes("Private gate code"));
    assert.ok(!readFileSync(join(plain, "record.json"), "utf8").includes("Private gate code"));
    assert.match(readFileSync(join(plain, "no-project.md"), "utf8"), /Ordinary fact\./);

    const all = join(root, "all");
    const allResult = exportAll(store, all, { includeConfidential: true });
    assert.equal(allResult.items, 2);
    assert.equal(allResult.confidentialLeftOut, 0);
    assert.match(readFileSync(join(all, "no-project.md"), "utf8"), /Private gate code fact\./);
    assert.equal(readJson(join(all, "record.json")).items.length, 2);
  } finally {
    store.close();
  }
});

test("names with slashes, dots, emoji and 200 characters become safe files", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const names = [
      "A/B",
      ".hidden project",
      "Garden 🌿 Room",
      "x".repeat(200),
      "...",
    ];
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    names.forEach((name, index) => {
      const id = store.addProject(name);
      store.save({
        kind: "note",
        text: `Item for name ${index}.`,
        origin: "said",
        sourceId: source,
        projectId: id,
      });
    });

    const out = join(root, "out");
    exportAll(store, out);
    const entries = readdirSync(out);
    assert.equal(entries.length, names.length + 3);
    for (const name of entries) {
      assert.ok(name.length > 0);
      assert.ok(!name.startsWith("."), name);
      assert.ok(!name.includes("/") && !name.includes("\\"), name);
      assert.ok(!name.includes("🌿"), name);
      assert.ok(Buffer.byteLength(name, "utf8") <= 255, name);
    }

    const markdown = entries
      .filter((name) => name.endsWith(".md") && name !== "no-project.md")
      .map((name) => readFileSync(join(out, name), "utf8"));
    for (const name of names) {
      assert.ok(markdown.some((text) => text.includes(`# ${name}`)), `missing ${name}`);
    }
    assert.equal(safeFileStem("...").length > 0, true);
  } finally {
    store.close();
  }
});

test("two projects whose safe names would collide get distinct files", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    const names = ["A/B", "A-B", "a/b"];
    names.forEach((name, index) => {
      const id = store.addProject(name);
      store.save({
        kind: "note",
        text: `Collision marker ${index}.`,
        origin: "said",
        sourceId: source,
        projectId: id,
      });
    });

    const out = join(root, "out");
    exportAll(store, out);
    const projectFiles = readdirSync(out)
      .filter((name) => name.endsWith(".md") && name !== "no-project.md");
    assert.equal(projectFiles.length, 3);
    assert.equal(new Set(projectFiles.map((name) => name.toLowerCase())).size, 3);
    for (let index = 0; index < 3; index++) {
      const marker = `Collision marker ${index}.`;
      const holders = projectFiles.filter((name) =>
        readFileSync(join(out, name), "utf8").includes(marker)
      );
      assert.equal(holders.length, 1, marker);
    }
  } finally {
    store.close();
  }
});

test("a target that exists and is not empty is refused and nothing is written", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    store.save({ kind: "note", text: "Do not overwrite this.", origin: "said", sourceId: source });
    const out = join(root, "out");
    mkdirSync(out);
    writeFileSync(join(out, "keep.txt"), "keep me", "utf8");

    assert.throws(() => exportAll(store, out), /not empty/i);
    assert.deepEqual(readdirSync(out), ["keep.txt"]);
    assert.equal(readFileSync(join(out, "keep.txt"), "utf8"), "keep me");
  } finally {
    store.close();
  }
});

test("a target that cannot be written is refused with a plain message", (t) => {
  const root = tempRoot(t);
  const { store } = makeStore(root);
  try {
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    store.save({ kind: "note", text: "Needs a folder.", origin: "said", sourceId: source });

    const blocker = join(root, "blocker");
    writeFileSync(blocker, "not a folder", "utf8");
    assert.throws(() => exportAll(store, join(blocker, "out")), /cannot be written/i);
    assert.equal(existsSync(join(blocker, "out")), false);

    const fileTarget = join(root, "already-a-file");
    writeFileSync(fileTarget, "plain file", "utf8");
    assert.throws(() => exportAll(store, fileTarget), /not a folder/i);
    assert.equal(readFileSync(fileTarget, "utf8"), "plain file");
  } finally {
    store.close();
  }
});

test("record.json reads back exactly the items in the record with every field", (t) => {
  const root = tempRoot(t);
  const { data, store } = makeStore(root);
  const expected: unknown[] = [];
  let schema = 0;
  try {
    schema = store.schemaVersion();
    const project = store.addProject("Garden Room", "personal");
    const chat = store.addSource({
      kind: "conversation",
      title: "Kitchen conversation",
      locator: "thread/42#m7",
      content: "Use cedar.",
      sourceDate: "2026-12-14T09:00:00.000Z",
    });
    const plain = store.save({
      kind: "decision",
      text: "Use cedar cladding.",
      origin: "said",
      sourceId: chat,
      passage: "use cedar",
      eventDate: "2026-12-14T10:00:00.000Z",
      projectId: project,
      confidential: false,
    });
    const privateItem = store.save({
      kind: "fact",
      text: "The gate code changes monthly.",
      origin: "inferred",
      sourceId: chat,
      projectId: project,
      confidential: true,
    });
    const later = store.supersede(plain.id, {
      kind: "decision",
      text: "Use larch cladding.",
      origin: "checked",
      sourceId: chat,
      passage: "use larch",
      eventDate: "2026-12-15T10:00:00.000Z",
      projectId: project,
    });
    store.markChecked(later.id);
    const retracted = store.save({
      kind: "note",
      text: "A taken-back note.",
      origin: "said",
      sourceId: chat,
    });
    store.retract(retracted.id, 3600);

    const ids = (store.db.prepare("SELECT id FROM records ORDER BY id").all() as { id: number }[])
      .map((row) => row.id);
    for (const id of ids) expected.push(store.get(id));

    const out = join(root, "out");
    const db = new DatabaseSync(join(data, "record.sqlite"), { readOnly: true });
    try {
      exportAll(db, out, { includeConfidential: true });
    } finally {
      db.close();
    }
    const json = readJson(join(out, "record.json"));
    assert.equal(json.format, 1);
    assert.equal(json.schema, schema);
    assert.deepEqual(json.items, expected);

    const itemKeys = [
      "confidential", "eventDate", "id", "importedAt", "kind", "lastChecked",
      "origin", "passage", "projectId", "retractedAt", "source", "supersededBy",
      "text", "validFrom", "validUntil",
    ];
    const sourceKeys = [
      "contentHash", "id", "importedAt", "kind", "locator", "sourceDate", "title",
    ];
    for (const item of json.items as Record<string, unknown>[]) {
      assert.deepEqual(Object.keys(item).sort(), itemKeys);
      assert.deepEqual(Object.keys(item.source as Record<string, unknown>).sort(), sourceKeys);
    }
    assert.ok(privateItem.id > 0 && later.id > 0);
  } finally {
    store.close();
  }
});

test("the export never changes the record file", (t) => {
  const root = tempRoot(t);
  const { data, store } = makeStore(root);
  const source = store.addSource({ kind: "conversation", title: "A talk" });
  store.save({ kind: "note", text: "Leave this record exactly as it is.", origin: "said", sourceId: source });
  store.close();

  const recordFile = join(data, "record.sqlite");
  const checksum = () => createHash("sha256").update(readFileSync(recordFile)).digest("hex");
  const before = checksum();
  const out = join(root, "out");
  const result = runCli(["--to", out], data);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(checksum(), before);
  assert.equal(existsSync(join(out, "record.json")), true);
});

test("the command prints one line per file and a totals line with the confidential count", (t) => {
  const root = tempRoot(t);
  const { data, store } = makeStore(root);
  try {
    const project = store.addProject("Garden Room");
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    store.save({ kind: "note", text: "Visible item.", origin: "said", sourceId: source, projectId: project });
    store.save({
      kind: "note",
      text: "Hidden confidential item.",
      origin: "said",
      sourceId: source,
      confidential: true,
    });

    const out = join(root, "out");
    const result = runCli(["--to", out], data);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "");
    const lines = result.stdout.trim().split("\n");
    assert.equal(lines.length, 5);
    assert.match(lines[0], /^wrote .+\.md$/);
    assert.match(lines[1], /^wrote no-project\.md$/);
    assert.equal(lines[2], "wrote record.json");
    assert.equal(lines[3], "wrote settings.json");
    assert.equal(lines[4], "exported 4 files, 1 items, 1 confidential left out");
    assert.ok(!result.stdout.includes("Visible item"));
    assert.ok(!result.stderr.includes("Hidden confidential item"));
    assert.ok(!result.stdout.includes(root));
    assert.ok(!result.stderr.includes(root));
  } finally {
    store.close();
  }
});

test("the command includes confidential items when --include-confidential is given", (t) => {
  const root = tempRoot(t);
  const { data, store } = makeStore(root);
  try {
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    store.save({
      kind: "note",
      text: "A confidential line included on request.",
      origin: "said",
      sourceId: source,
      confidential: true,
    });

    const out = join(root, "out");
    const result = runCli(["--to", out, "--include-confidential"], data);
    assert.equal(result.status, 0, result.stderr);
    assert.match(readFileSync(join(out, "no-project.md"), "utf8"), /A confidential line included on request\./);
    assert.match(readFileSync(join(out, "record.json"), "utf8"), /A confidential line included on request\./);
    assert.match(result.stdout.trim().split("\n").at(-1) ?? "", /^exported 3 files, 1 items$/);
    assert.ok(!result.stdout.includes("left out"));
  } finally {
    store.close();
  }
});

test("--help prints usage and exits 0", (t) => {
  void t;
  const result = runCli(["--help"]);
  assert.equal(result.status, 0);
  assert.equal(result.stderr, "");
  assert.match(result.stdout, /^usage: node apps\/server\/src\/record\/export-all-cli\.ts --to <folder>/);
  assert.match(result.stdout, /--include-confidential/);
});

test("bad usage prints the usage line and exits 2", (t) => {
  const root = tempRoot(t);
  const out = join(root, "out");
  for (const args of [
    [],
    ["--to"],
    ["--to="],
    ["--to", out, "--unknown"],
    ["--to", out, "--to", join(root, "other")],
  ]) {
    const result = runCli(args);
    assert.equal(result.status, 2, args.join(" "));
    assert.match(result.stderr, /^usage:/);
    assert.equal(result.stdout, "");
  }
  assert.equal(existsSync(out), false);
});

test("missing AGNTI_DATA_DIR is refused without a path or stack trace", (t) => {
  const root = tempRoot(t);
  const out = join(root, "out");
  const result = runCli(["--to", out]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /AGNTI_DATA_DIR/);
  assert.ok(!result.stderr.includes(root));
  assert.ok(!/\n\s+at /.test(result.stderr));
  assert.equal(result.stdout, "");
  assert.equal(existsSync(out), false);
});

test("a missing data folder or a folder with no record is refused with a reason", (t) => {
  const root = tempRoot(t);
  const missing = join(root, "missing");
  const out = join(root, "out");
  const missingResult = runCli(["--to", out], missing);
  assert.equal(missingResult.status, 1);
  assert.match(missingResult.stderr, /data folder does not exist/i);
  assert.ok(!missingResult.stderr.includes(root));

  const empty = join(root, "empty");
  mkdirSync(empty);
  const emptyResult = runCli(["--to", out], empty);
  assert.equal(emptyResult.status, 1);
  assert.match(emptyResult.stderr, /no record in that folder/i);
  assert.ok(!emptyResult.stderr.includes(root));
  assert.equal(existsSync(out), false);
});

test("the command refuses a target that is not empty and leaves it untouched", (t) => {
  const root = tempRoot(t);
  const { data, store } = makeStore(root);
  try {
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    store.save({ kind: "note", text: "An item.", origin: "said", sourceId: source });
    const out = join(root, "out");
    mkdirSync(out);
    writeFileSync(join(out, "keep.txt"), "keep", "utf8");

    const result = runCli(["--to", out], data);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /not empty/i);
    assert.ok(!result.stderr.includes(root));
    assert.equal(result.stdout, "");
    assert.deepEqual(readdirSync(out), ["keep.txt"]);
  } finally {
    store.close();
  }
});

test("the command writes into a new folder and into an existing empty folder", (t) => {
  const root = tempRoot(t);
  const { data, store } = makeStore(root);
  try {
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    store.save({ kind: "note", text: "Write me out.", origin: "said", sourceId: source });

    const fresh = join(root, "fresh", "nested");
    const freshRun = runCli([`--to=${fresh}`], data);
    assert.equal(freshRun.status, 0, freshRun.stderr);
    assert.equal(existsSync(join(fresh, "record.json")), true);
    assert.equal(existsSync(join(fresh, "no-project.md")), true);

    const empty = join(root, "empty");
    mkdirSync(empty);
    const emptyRun = runCli(["--include-confidential", "--to", empty], data);
    assert.equal(emptyRun.status, 0, emptyRun.stderr);
    assert.equal(existsSync(join(empty, "record.json")), true);
    assert.equal(statSync(join(empty, "no-project.md")).mode & 0o777, 0o600);
  } finally {
    store.close();
  }
});
