import { test } from "node:test";
import assert from "node:assert/strict";
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { RecordStore, startServer } from "../src/index.ts";
import { FeedbackStore } from "../src/record/feedback.ts";
import { ScheduleStore } from "../src/jobs/schedules.ts";
import { restoreRecord } from "../src/record/restore-cli.ts";
import { checkRecord } from "../src/record/integrity.ts";
import { runPackCli } from "../src/packs/cli.ts";
import { runCli } from "./run-cli.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const BACKUP_CLI = join(ROOT, "apps/server/src/record/backup-cli.ts");
const RESTORE_CLI = join(ROOT, "apps/server/src/record/restore-cli.ts");
const SAMPLE_PACK = join(ROOT, "packs/sample");

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2026-12-20T09:00:00.000Z";

function clock() {
  let t = Date.parse("2026-12-10T09:00:00.000Z");
  return () => new Date((t += 60_000)).toISOString();
}

const code = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code: code(data) }),
  });
  assert.equal(r.status, 200);
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

async function json(url: string, cookie: string): Promise<any> {
  const r = await fetch(url, { headers: { cookie } });
  assert.equal(r.status, 200, url);
  return r.json();
}

function recordIds(dataDir: string): number[] {
  const db = new DatabaseSync(join(dataDir, "record.sqlite"), { readOnly: true });
  try {
    const rows = db.prepare("SELECT id FROM records ORDER BY id").all() as { id: number }[];
    return rows.map((row) => Number(row.id));
  } finally {
    db.close();
  }
}

function seedRecord(dataDir: string, rulesFile: string): number[] {
  const rec = new RecordStore({ path: join(dataDir, "record.sqlite"), now: clock() });
  try {
    const garden = rec.addProject("Garden room", "personal");
    const website = rec.addProject("Website", "work");

    const chat = rec.addSource({
      kind: "conversation",
      title: "Chat with Robin, 1st December",
      locator: "thread/42#m7",
      content: "Robin: cedar cladding for the garden room and a simple landing page.",
      sourceDate: "2026-12-01",
    });
    const file = rec.addSource({
      kind: "file",
      title: "garden-notes.md",
      locator: "notes/garden-notes.md",
      content: "The garden room uses cedar cladding and the website lists suppliers.",
      sourceDate: "2026-12-02",
    });
    const web = rec.addSource({
      kind: "web",
      title: "Supplier page",
      locator: "https://example.invalid/suppliers",
      content: "Three suppliers of cedar cladding.",
      sourceDate: "2026-12-03",
    });
    const sources = [chat, file, web];
    const kinds = ["fact", "decision", "commitment", "note"] as const;
    const roomWords = ["cedar cladding", "garden room", "flat roof", "south windows"];

    for (let i = 0; i < 20; i++) {
      for (const kind of kinds) {
        const origin = i % 3 === 0 ? "checked" : i % 3 === 1 ? "said" : "inferred";
        rec.save({
          kind,
          text: `${kind} ${i + 1}: the ${roomWords[i % roomWords.length]} note for item ${i + 1}.`,
          origin,
          sourceId: sources[i % sources.length],
          passage: origin === "checked" ? `passage ${i + 1} from the source` : `passage ${i + 1}`,
          projectId: i % 2 === 0 ? garden : website,
          eventDate: `2026-12-${String((i % 20) + 1).padStart(2, "0")}`,
          validFrom: `2026-12-${String((i % 20) + 1).padStart(2, "0")}T09:00:00.000Z`,
          confidential: kind === "fact" && i === 19,
        });
      }
    }

    const oldCommitment = rec.save({
      kind: "commitment",
      text: "Order the cedar cladding by Friday.",
      origin: "said",
      sourceId: chat,
      passage: "cedar cladding",
      projectId: garden,
      eventDate: "2026-12-04",
      validFrom: "2026-12-04T09:00:00.000Z",
    });
    rec.supersede(oldCommitment.id, {
      kind: "commitment",
      text: "Order the cedar cladding by Monday.",
      origin: "said",
      sourceId: chat,
      passage: "cedar cladding",
      eventDate: "2026-12-05",
      validFrom: "2026-12-05T09:00:00.000Z",
    });

    const checked = rec.save({
      kind: "fact",
      text: "The website supplier page names three cedar suppliers.",
      origin: "checked",
      sourceId: web,
      passage: "Three suppliers of cedar cladding.",
      projectId: website,
      eventDate: "2026-12-06",
      validFrom: "2026-12-06T09:00:00.000Z",
    });
    rec.markChecked(checked.id);

    const feedback = new FeedbackStore(rec.db, clock());
    feedback.add({
      kind: "answer",
      about: "Search for cedar",
      note: "The first answer missed the Monday quote.",
    });

    const schedules = new ScheduleStore(rec.db, clock());
    schedules.add({
      title: "Research cedar suppliers",
      lane: "research",
      ask: "Find two more suppliers of cedar cladding.",
      budgetPence: 120,
      rule: "every 2h",
    });
  } finally {
    rec.close();
  }

  const packFolder = join(dataDir, "..", "sample-pack");
  cpSync(SAMPLE_PACK, packFolder, { recursive: true });
  const loaded = runPackCli(packFolder, dataDir);
  assert.match(loaded, /^pack Sample garden project with measurements, supplier quotes and joinery notes: 4 files, 30 items, 0 unchanged$/m);

  writeFileSync(rulesFile, "research jobs under £2 use local/model\nany jobs use fallback/model\n");

  return recordIds(dataDir);
}

async function snapshot(url: string, cookie: string, ids: number[]) {
  const health = await json(`${url}/api/health`, cookie);
  assert.equal(health.record, "ok");
  const projects = await json(`${url}/api/projects`, cookie);
  const items = [];
  for (const id of ids) items.push((await json(`${url}/api/records/${id}`, cookie)).item);
  const queries = ["cedar cladding", "garden room", "supplier", "fact 1", "order cedar"];
  const searches = [];
  for (const query of queries) {
    searches.push(await json(`${url}/api/search?q=${encodeURIComponent(query)}`, cookie));
  }
  const byProject = [];
  for (const project of projects.projects as { id: number }[]) {
    byProject.push(
      await json(`${url}/api/search?q=${encodeURIComponent("cedar")}&project=${project.id}`, cookie),
    );
  }
  const context = await json(`${url}/api/context?q=${encodeURIComponent("cedar cladding")}`, cookie);
  const packs = await json(`${url}/api/packs`, cookie);
  const feedback = await json(`${url}/api/feedback`, cookie);
  const schedules = await json(`${url}/api/schedules`, cookie);
  const rules = await json(`${url}/api/rules`, cookie);
  return { health, projects, items, searches, byProject, context, packs, feedback, schedules, rules };
}

test("a record backed up and restored into an empty folder is found whole", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "agnti-journey-restore-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const sourceData = join(root, "data");
  const backupFolder = join(root, "backups");
  const restoredData = join(root, "restored");
  const rulesFile = join(root, "rules.txt");
  mkdirSync(sourceData);
  mkdirSync(backupFolder);
  mkdirSync(restoredData);

  const ids = seedRecord(sourceData, rulesFile);

  const source = await startServer({ dataDir: sourceData, port: 0, now: () => NOW, rulesFile });
  let sourceOpen = true;
  let restored: Awaited<ReturnType<typeof startServer>> | null = null;
  try {
    const sourceCookie = await signIn(source.url, sourceData);
    const before = await snapshot(source.url, sourceCookie, ids);

    assert.ok(before.items.length >= 80 + 2 + 5, "the record holds every seeded item");
    const kindCounts = new Map<string, number>();
    for (const item of before.items) {
      kindCounts.set(item.kind, (kindCounts.get(item.kind) ?? 0) + 1);
    }
    for (const kind of ["fact", "decision", "commitment", "note"]) {
      assert.ok((kindCounts.get(kind) ?? 0) >= 20, `at least 20 ${kind} items`);
    }
    assert.ok(before.items.some((item) => item.supersededBy !== null && item.validUntil !== null), "one item is superseded");
    assert.ok(before.items.some((item) => item.lastChecked !== null), "one item was checked");
    assert.ok(before.packs.packs.some((pack: { name: string }) => pack.name === "Sample garden project with measurements, supplier quotes and joinery notes"));
    assert.equal(before.feedback.open.length, 1);
    assert.equal(before.schedules.schedules.length, 1);
    assert.equal(before.schedules.schedules[0].rule, "every 2h");
    assert.equal(before.rules.rules.length, 2);
    assert.ok(before.searches[0].hits.length > 0, "search finds seeded items");
    assert.ok(before.context.sources.length > 0, "context finds seeded items");

    const backupRun = runCli(BACKUP_CLI, [sourceData, backupFolder]);
    assert.equal(backupRun.status, 0, backupRun.stderr);
    const backedUp = /^backed up: (record-\d{8}-\d{4}\.sqlite), \d+ KB, check ok$/m.exec(
      backupRun.stdout,
    );
    assert.ok(backedUp, backupRun.stdout);
    const backupFile = join(backupFolder, backedUp[1]);

    await source.close();
    sourceOpen = false;

    const restoreRun = runCli(RESTORE_CLI, [backupFile, restoredData]);
    assert.equal(restoreRun.status, 0, restoreRun.stderr);
    assert.equal(restoreRun.stdout.trim(), "restored, check ok");
    assert.equal(statSync(join(restoredData, "record.sqlite")).mode & 0o777, 0o600);

    const checkDb = new DatabaseSync(join(restoredData, "record.sqlite"), { readOnly: true });
    try {
      assert.deepEqual(checkRecord(checkDb), { ok: true, problems: [] });
    } finally {
      checkDb.close();
    }

    restored = await startServer({ dataDir: restoredData, port: 0, now: () => NOW, rulesFile });
    const restoredCookie = await signIn(restored.url, restoredData);
    const after = await snapshot(restored.url, restoredCookie, ids);
    assert.deepEqual(after, before);

    for (const item of after.items) {
      assert.ok(item.source && item.source.title, "every item keeps its source");
      assert.ok(item.kind && item.importedAt && item.validFrom, "every item keeps its kind and dates");
    }
  } finally {
    if (sourceOpen) await source.close();
    if (restored) await restored.close();
  }
});

test("restore refuses a folder that already holds a record and refuses a changed backup", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agnti-journey-restore-refuse-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const sourceData = join(root, "data");
  const backupFolder = join(root, "backups");
  const rulesFile = join(root, "rules.txt");
  mkdirSync(sourceData);
  mkdirSync(backupFolder);
  const ids = seedRecord(sourceData, rulesFile);
  assert.ok(ids.length > 0);

  const backupRun = runCli(BACKUP_CLI, [sourceData, backupFolder]);
  assert.equal(backupRun.status, 0, backupRun.stderr);
  const backedUp = /^backed up: (record-\d{8}-\d{4}\.sqlite), \d+ KB, check ok$/m.exec(
    backupRun.stdout,
  );
  assert.ok(backedUp, backupRun.stdout);
  const backupFile = join(backupFolder, backedUp[1]);

  // A folder holding a record for that same kept name is refused and left unchanged.
  const kept = "record-before-restore-20261215-0900.sqlite";
  const target = join(root, "target");
  mkdirSync(target);
  copyFileSync(backupFile, join(target, "record.sqlite"));
  writeFileSync(join(target, kept), "already kept");
  assert.throws(
    () => restoreRecord(backupFile, target, new Date("2026-12-15T09:00:00Z")),
    /already exists\. Move it before restoring/,
  );
  assert.equal(readFileSync(join(target, kept), "utf8"), "already kept");

  // The command refuses a folder whose record is still open, by whatever program.
  const openTarget = join(root, "open-target");
  mkdirSync(openTarget);
  const held = new DatabaseSync(join(openTarget, "record.sqlite"));
  held.exec("PRAGMA journal_mode = WAL; CREATE TABLE a (x)");
  const openRun = runCli(RESTORE_CLI, [backupFile, openTarget]);
  assert.equal(openRun.status, 1, openRun.stdout);
  assert.match(openRun.stderr, /Stop the server first\./);
  assert.deepEqual(readdirSync(openTarget).sort(), ["record.sqlite", "record.sqlite-shm", "record.sqlite-wal"]);
  held.close();

  // A backup with one byte changed is refused with a plain reason and the folder stays empty.
  const changedFile = join(root, "changed.sqlite");
  copyFileSync(backupFile, changedFile);
  const bytes = readFileSync(changedFile);
  bytes[0] = bytes[0] ^ 0x01;
  writeFileSync(changedFile, bytes);
  const emptyTarget = join(root, "empty-target");
  mkdirSync(emptyTarget);
  const changedRun = runCli(RESTORE_CLI, [changedFile, emptyTarget]);
  assert.equal(changedRun.status, 1, changedRun.stdout);
  const said = `${changedRun.stdout}\n${changedRun.stderr}`;
  assert.match(said, /check FAILED: 1 problem\(s\)|not a database|malformed/i, said);
  assert.doesNotMatch(said, /\n\s+at /, said);
  assert.deepEqual(readdirSync(emptyTarget), []);
});
