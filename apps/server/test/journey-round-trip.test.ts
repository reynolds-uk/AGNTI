import { test } from "node:test";
import assert from "node:assert/strict";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exportAll, plainDate } from "../src/record/export-all.ts";
import { RecordStore } from "../src/record/record.ts";
import type { Item } from "../src/record/record.ts";
import { readPack } from "../src/packs/read-pack.ts";
import { importPack } from "../src/packs/import.ts";

type TestContext = { after: (fn: () => void) => void };

interface Fixture {
  root: string;
  dataDir: string;
  store: RecordStore;
  garden: number;
  shed: number;
  website: number;
  shedCurrent: number[];
  shedOld: number;
  shedUndone: number;
  confidentialId: number;
}

interface ExportJson {
  format: number;
  schema: number;
  items: Record<string, unknown>[];
}

function clock() {
  let tick = Date.parse("2026-12-15T09:00:00Z");
  return () => new Date((tick += 60_000)).toISOString();
}

function readJson(file: string): ExportJson {
  return JSON.parse(readFileSync(file, "utf8")) as ExportJson;
}

function allItems(store: RecordStore): Item[] {
  const rows = store.db
    .prepare("SELECT id FROM records ORDER BY id ASC")
    .all() as { id: number }[];
  const out: Item[] = [];
  for (const row of rows) {
    const item = store.get(Number(row.id));
    if (item) out.push(item);
  }
  return out;
}

function makeFixture(t: TestContext): Fixture {
  const root = mkdtempSync(join(tmpdir(), "agnti-journey-round-trip-"));
  const dataDir = join(root, "data");
  mkdirSync(dataDir);
  const store = new RecordStore({
    path: join(dataDir, "record.sqlite"),
    now: clock(),
  });
  t.after(() => {
    try {
      store.close();
    } catch {
      // The test may already have closed it.
    }
    rmSync(root, { recursive: true, force: true });
  });

  const garden = store.addProject("Garden Room", "personal");
  const website = store.addProject("Website", "work");
  const shed = store.addProject("Shed", "work");

  const talk = store.addSource({
    kind: "conversation",
    title: "Kitchen conversation",
    locator: "notes/day-1",
    content: "We talked about the garden and the website.",
  });
  const visit = store.addSource({
    kind: "conversation",
    title: "Site visit",
    locator: "visit/12",
    content: "We talked about the shed.",
    sourceDate: "2026-12-13T09:00:00.000Z",
  });
  const handbook = store.addSource({
    kind: "web",
    title: "Company handbook",
    locator: "handbook/pricing",
    content: "Handbook words.",
  });

  // Every kind in the Garden Room project, including a multiline note and a
  // superseded fact.
  store.save({
    kind: "fact",
    text: "The garden room faces south.",
    origin: "said",
    sourceId: talk,
    projectId: garden,
    passage: "faces south",
    eventDate: "2026-12-01T08:00:00.000Z",
  });
  store.save({
    kind: "decision",
    text: "Use cedar cladding for the walls.",
    origin: "said",
    sourceId: talk,
    projectId: garden,
    eventDate: "2026-12-02T08:00:00.000Z",
  });
  store.save({
    kind: "commitment",
    text: "Send the quote by Friday.",
    origin: "inferred",
    sourceId: talk,
    projectId: garden,
  });
  store.save({
    kind: "note",
    text: "First line about the gate.\nSecond line about the latch.",
    origin: "said",
    sourceId: talk,
    projectId: garden,
    eventDate: "2026-12-03T08:00:00.000Z",
  });
  const gardenOld = store.save({
    kind: "fact",
    text: "The old path was gravel.",
    origin: "said",
    sourceId: talk,
    projectId: garden,
    eventDate: "2026-12-04T08:00:00.000Z",
  });
  store.supersede(gardenOld.id, {
    kind: "fact",
    text: "The path is now brick.",
    origin: "checked",
    sourceId: talk,
    projectId: garden,
    passage: "path is brick",
    eventDate: "2026-12-11T08:00:00.000Z",
  });

  // Shed holds commitments only, so its exported page can come back as one
  // pack file of kind commitment: two current, one superseded and one undone.
  const shedOld = store.save({
    kind: "commitment",
    text: "Order the timber by Friday.",
    origin: "checked",
    sourceId: visit,
    projectId: shed,
    passage: "quote line",
    eventDate: "2026-12-09T10:00:00.000Z",
  });
  const shedNew = store.supersede(shedOld.id, {
    kind: "commitment",
    text: "Order the timber by Monday.",
    origin: "checked",
    sourceId: visit,
    projectId: shed,
    passage: "quote line",
    eventDate: "2026-12-14T09:15:00.000Z",
  });
  const shedSecond = store.save({
    kind: "commitment",
    text: "Fix the shed roof before the rains.",
    origin: "inferred",
    sourceId: visit,
    projectId: shed,
    eventDate: "2026-12-12T08:00:00.000Z",
  });
  const shedUndone = store.save({
    kind: "commitment",
    text: "Take back the extra shelf order.",
    origin: "said",
    sourceId: visit,
    projectId: shed,
  });
  assert.equal(store.retract(shedUndone.id, 3600), true);

  // Website has a current decision and note plus a confidential fact.
  store.save({
    kind: "decision",
    text: "Publish the pricing page.",
    origin: "said",
    sourceId: handbook,
    projectId: website,
    eventDate: "2026-12-06T12:00:00.000Z",
  });
  const confidential = store.save({
    kind: "fact",
    text: "The website gate code is rotated monthly.",
    origin: "checked",
    sourceId: handbook,
    projectId: website,
    passage: "gate code",
    confidential: true,
    eventDate: "2026-12-07T12:00:00.000Z",
  });
  store.save({
    kind: "note",
    text: "Check the contact form every Monday.",
    origin: "said",
    sourceId: handbook,
    projectId: website,
  });

  return {
    root,
    dataDir,
    store,
    garden,
    shed,
    website,
    shedCurrent: [shedNew.id, shedSecond.id],
    shedOld: shedOld.id,
    shedUndone: shedUndone.id,
    confidentialId: confidential.id,
  };
}

function makeShedPack(fx: Fixture) {
  const out = join(fx.root, "exported");
  exportAll(fx.store, out, { includeConfidential: true });
  const packDir = join(fx.root, "pack");
  mkdirSync(packDir);
  copyFileSync(join(out, "Shed.md"), join(packDir, "Shed.md"));
  writeFileSync(
    join(packDir, "pack.json"),
    `${JSON.stringify({
      packVersion: 1,
      name: "Shed",
      project: "Shed",
      life: "work",
      confidential: false,
      files: [{ path: "Shed.md", kind: "commitment" }],
    }, null, 2)}\n`,
  );
  return { out, packDir, pack: readPack(packDir) };
}

function openSecond(fx: Fixture): RecordStore {
  const secondDir = join(fx.root, "second");
  mkdirSync(secondDir);
  return new RecordStore({
    path: join(secondDir, "record.sqlite"),
    now: () => "2027-01-05T10:00:00.000Z",
  });
}

test("record.json keeps every current item with its kind, text, date, project and source", (t) => {
  const fx = makeFixture(t);
  const out = join(fx.root, "out");
  const result = exportAll(fx.store, out, { includeConfidential: true });

  const all = allItems(fx.store);
  const current = all.filter((item) => item.retractedAt === null && item.supersededBy === null);
  const json = readJson(join(out, "record.json"));

  assert.equal(result.format, 1);
  assert.equal(result.items, all.length);
  assert.equal(json.format, 1);
  assert.equal(json.schema, fx.store.schemaVersion());
  assert.equal(json.items.length, all.length);
  assert.deepEqual(
    [...new Set(current.map((item) => item.kind))].sort(),
    ["commitment", "decision", "fact", "note"],
  );
  assert.ok(current.some((item) => item.projectId === fx.garden));
  assert.ok(current.some((item) => item.projectId === fx.shed));
  assert.ok(current.some((item) => item.projectId === fx.website));

  const projects = new Map(fx.store.listProjects().map((project) => [project.id, project.name]));
  for (const original of current) {
    const exported = json.items.find((item) => item.id === original.id);
    assert.ok(exported, `missing current item ${original.id}`);
    assert.equal(exported.kind, original.kind);
    assert.equal(exported.text, original.text);
    assert.equal(exported.projectId, original.projectId);
    assert.equal(exported.eventDate, original.eventDate);
    assert.equal(exported.validFrom, original.validFrom);
    assert.equal(exported.retractedAt, null);
    assert.equal(exported.supersededBy, null);
    assert.deepEqual(exported.source, {
      id: original.source.id,
      kind: original.source.kind,
      title: original.source.title,
      locator: original.source.locator,
      contentHash: original.source.contentHash,
      sourceDate: original.source.sourceDate,
      importedAt: original.source.importedAt,
    });

    const projectName = projects.get(original.projectId!)!;
    const page = readFileSync(join(out, `${projectName}.md`), "utf8");
    const said = plainDate(original.eventDate ?? original.validFrom);
    assert.ok(
      page.includes(`## ${original.kind} — said ${said}`),
      `missing heading for item ${original.id}`,
    );
    assert.ok(page.includes(`Source: ${original.source.title}`), `missing source for item ${original.id}`);
    assert.ok(page.includes(original.text.split("\n")[0]), `missing text for item ${original.id}`);
  }
});

test("nothing superseded or undone is presented as current in the exported pages", (t) => {
  const fx = makeFixture(t);
  const out = join(fx.root, "out");
  exportAll(fx.store, out, { includeConfidential: true });

  const shedPage = readFileSync(join(out, "Shed.md"), "utf8");
  const blocks = shedPage.split(/\n(?=## )/);
  const blockFor = (text: string) => {
    const block = blocks.find((entry) => entry.includes(text));
    assert.ok(block, `missing block for ${text}`);
    return block;
  };

  const undone = blockFor("> Take back the extra shelf order.");
  assert.match(undone, /^## commitment .* — undone$/m);
  assert.ok(undone.includes("Status: undone"));
  assert.ok(!undone.includes("Status: current"));

  const old = blockFor("> Order the timber by Friday.");
  assert.match(old, /^## commitment .* — superseded by item \d+$/m);
  assert.ok(old.includes("Status: superseded"));
  assert.ok(old.includes(`Superseded by: item ${fx.shedCurrent[0]}`));
  assert.ok(!old.includes("Status: current"));

  const current = blockFor("- Order the timber by Monday.");
  assert.match(current, /^## commitment .* — current$/m);
  assert.ok(current.includes("Status: current"));
  assert.ok(!current.includes("Status: superseded"));
  assert.ok(!current.includes("Status: undone"));

  const gardenPage = readFileSync(join(out, "Garden Room.md"), "utf8");
  assert.ok(gardenPage.includes("The old path was gravel."));
  assert.match(gardenPage, /^## fact — said .* — superseded by item \d+$/m);
  const gardenBlock = gardenPage
    .split(/\n(?=## )/)
    .find((entry) => entry.includes("> The old path was gravel."));
  assert.ok(gardenBlock);
  assert.ok(gardenBlock.includes("Status: superseded"));
  assert.ok(!gardenBlock.includes("Status: current"));

  const json = readJson(join(out, "record.json"));
  const undoneJson = json.items.find((item) => item.id === fx.shedUndone);
  assert.ok(undoneJson);
  assert.ok(typeof undoneJson.retractedAt === "string" && undoneJson.retractedAt.length > 0);
  assert.equal(undoneJson.supersededBy, null);
  const oldJson = json.items.find((item) => item.id === fx.shedOld);
  assert.ok(oldJson);
  assert.equal(oldJson.supersededBy, fx.shedCurrent[0]);
});

// Fault: project Markdown wrote its labels as "- " list items and the item text as plain prose, so reading an exported page as a pack loaded the labels as items and lost every real item.
test("an exported project's Markdown page reads back through readPack as its current items", (t) => {
  const fx = makeFixture(t);
  const { pack } = makeShedPack(fx);
  const expected = fx.shedCurrent.map((id) => fx.store.get(id)!);

  assert.equal(pack.name, "Shed");
  assert.equal(pack.project, "Shed");
  assert.equal(pack.life, "work");
  assert.equal(pack.confidential, false);
  assert.equal(pack.files.length, 1);
  assert.equal(pack.files[0].path, "Shed.md");

  const items = pack.files[0].items;
  assert.deepEqual(items.map((item) => item.text), expected.map((item) => item.text));
  assert.ok(items.every((item) => item.kind === "commitment"));
  assert.ok(items.every((item) => !item.text.startsWith("Kind:")));
});

test("a pack made from an exported project page imports its current items with the same text and kind", (t) => {
  const fx = makeFixture(t);
  const { pack } = makeShedPack(fx);
  const expected = fx.shedCurrent.map((id) => fx.store.get(id)!);
  const second = openSecond(fx);
  try {
    const result = importPack(second, pack);
    assert.deepEqual(result, { files: 1, items: expected.length, skipped: 0 });

    const projects = second.listProjects();
    assert.equal(projects.length, 1);
    assert.equal(projects[0].name, "Shed");
    assert.equal(projects[0].life, "work");

    const arrived = allItems(second);
    assert.deepEqual(arrived.map((item) => item.text), expected.map((item) => item.text));
    assert.ok(arrived.every((item) => item.kind === "commitment"));
    for (const item of arrived) {
      assert.equal(item.projectId, projects[0].id);
      assert.equal(item.origin, "said");
      assert.equal(item.confidential, false);
      assert.equal(item.retractedAt, null);
      assert.equal(item.supersededBy, null);
      assert.equal(item.source.kind, "pack");
      assert.equal(item.source.title, "Shed/Shed.md");
      assert.ok(item.passage?.startsWith("Shed.md:"));
    }

    const texts = arrived.map((item) => item.text);
    assert.ok(!texts.includes(fx.store.get(fx.shedOld)!.text));
    assert.ok(!texts.includes(fx.store.get(fx.shedUndone)!.text));
  } finally {
    second.close();
  }
});

test("what does not come back: the pack loses the date it was said, its origin and its named source", (t) => {
  const fx = makeFixture(t);
  const original = fx.store.get(fx.shedCurrent[0])!;
  const { pack } = makeShedPack(fx);
  const second = openSecond(fx);
  try {
    importPack(second, pack);
    const arrived = allItems(second).find((item) => item.text === original.text);
    assert.ok(arrived, "the item came back by its text");

    assert.equal(arrived.text, original.text);
    assert.equal(arrived.kind, original.kind);

    assert.ok(original.eventDate !== null);
    assert.equal(arrived.eventDate, null);
    assert.notEqual(arrived.validFrom, original.validFrom);
    assert.equal(original.origin, "checked");
    assert.equal(arrived.origin, "said");
    assert.equal(original.source.kind, "conversation");
    assert.equal(arrived.source.kind, "pack");
    assert.equal(original.source.title, "Site visit");
    assert.equal(arrived.source.title, "Shed/Shed.md");
    assert.equal(original.source.locator, "visit/12");
    assert.equal(arrived.source.locator, null);
  } finally {
    second.close();
  }
});

test("confidential items are left out by default and included with their count when asked", (t) => {
  const fx = makeFixture(t);
  const total = allItems(fx.store).length;
  const privateText = fx.store.get(fx.confidentialId)!.text;

  const plainOut = join(fx.root, "plain");
  const plain = exportAll(fx.store, plainOut);
  assert.equal(plain.confidentialLeftOut, 1);
  assert.equal(plain.items, total - 1);

  const plainJson = readJson(join(plainOut, "record.json"));
  assert.equal(plainJson.items.length, total - 1);
  assert.ok(!plainJson.items.some((item) => item.id === fx.confidentialId));
  assert.ok(!readFileSync(join(plainOut, "record.json"), "utf8").includes(privateText));
  for (const name of ["Garden Room.md", "Shed.md", "Website.md", "no-project.md"]) {
    assert.ok(!readFileSync(join(plainOut, name), "utf8").includes(privateText), name);
  }

  const fullOut = join(fx.root, "full");
  const full = exportAll(fx.store, fullOut, { includeConfidential: true });
  assert.equal(full.confidentialLeftOut, 0);
  assert.equal(full.items, total);
  assert.ok(readFileSync(join(fullOut, "Website.md"), "utf8").includes(privateText));
  assert.ok(readJson(join(fullOut, "record.json")).items.some((item) => item.id === fx.confidentialId));
});

test("a pack made from an exported project page creates its project and skips the same page on a second load", (t) => {
  const fx = makeFixture(t);
  const { pack } = makeShedPack(fx);
  const second = openSecond(fx);
  try {
    const first = importPack(second, pack);
    assert.equal(first.files, 1);
    assert.equal(first.items, fx.shedCurrent.length);
    const projectCount = second.listProjects().length;
    const recordCount = allItems(second).length;

    const again = importPack(second, pack);
    assert.deepEqual(again, { files: 0, items: 0, skipped: 1 });
    assert.equal(second.listProjects().length, projectCount);
    assert.equal(allItems(second).length, recordCount);
  } finally {
    second.close();
  }
});
