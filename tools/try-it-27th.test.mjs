// The 27th of December additions in the try-it demo's made-up record.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { startTryIt, thingsToTry } from "./try-it.mjs";
import { demoData } from "./try-it-demo.mjs";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

async function signIn(url, code) {
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code }),
  });
  assert.equal(response.status, 200);
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

test("the demo holds a second personal project, two open marked-wrong notes, one confidential item and a moved item with three versions", async () => {
  let running = null;
  let db = null;
  try {
    running = await startTryIt();
    const cookie = await signIn(running.url, running.code);
    const demo = demoData();
    const get = async (path) => {
      const response = await fetch(`${running.url}${path}`, { headers: { cookie } });
      assert.equal(response.status, 200, path);
      return response.json();
    };

    const { projects } = await get("/api/projects");
    const byName = new Map(projects.map((project) => [project.name, project]));
    const family = byName.get("Family's week");
    const holiday = byName.get("Holiday plans");
    const building = byName.get("Building firm's week");
    assert.ok(family && holiday && building);
    assert.equal(family.life, "personal");
    assert.equal(holiday.life, "personal");
    assert.equal(holiday.total, 5, "four own items and the moved decision");

    const holidayItems = await get(`/api/projects/${holiday.id}/items`);
    const own = demo.projects.find((project) => project.name === "Holiday plans").items;
    assert.equal(own.length, 4);
    assert.deepEqual(
      own.map((item) => item.kind).sort(),
      ["decision", "fact", "fact", "note"],
    );
    for (const item of own) {
      assert.equal(holidayItems.items.filter((entry) => entry.text === item.text).length, 1);
    }
    assert.ok(holidayItems.items.length > own.length, "a made-up item was moved here");

    const { open } = await get("/api/feedback");
    assert.equal(open.length, 2);
    assert.ok(open.every((note) => note.closedAt === null), "neither note is settled");
    assert.deepEqual(open.map((note) => note.kind).sort(), ["answer", "screen"]);
    for (const expected of demo.feedback) {
      const found = open.find((note) => note.note === expected.note);
      assert.ok(found, `marked-wrong note about ${expected.kind}`);
      assert.equal(found.kind, expected.kind);
      assert.ok(found.about.length > 0);
      assert.match(found.note, /\.$/);
    }

    db = new DatabaseSync(join(running.dataDir, "record.sqlite"), { readOnly: true });
    const confidentialItems = db
      .prepare("SELECT text, kind, project_id FROM records WHERE confidential = 1")
      .all();
    assert.equal(confidentialItems.length, 1);
    const secretNote = demo.projects
      .find((project) => project.name === "Building firm's week")
      .items.find((item) => item.confidential === true);
    assert.ok(secretNote);
    assert.equal(secretNote.kind, "note");
    assert.equal(confidentialItems[0].text, secretNote.text);
    assert.equal(confidentialItems[0].kind, "note");
    assert.equal(confidentialItems[0].project_id, building.id);
    const buildingItems = await get(`/api/projects/${building.id}/items`);
    assert.equal(buildingItems.items.some((item) => item.text === secretNote.text), false);
    const searchSecret = await get("/api/search?q=eighteen%20thousand");
    assert.deepEqual(searchSecret.hits, []);
    const printed = thingsToTry().join("\n");
    assert.equal(printed.includes("eighteen"), false);
    assert.equal(printed.includes("price"), false);

    const chain = demo.supersedes.find((entry) => Array.isArray(entry.steps)).steps;
    assert.equal(chain.length, 3);
    const rows = db
      .prepare("SELECT id, text, project_id, superseded_by FROM records WHERE text IN (?, ?, ?)")
      .all(...chain.map((step) => step.text));
    assert.equal(rows.length, 3);
    const byText = new Map(rows.map((row) => [row.text, row]));
    const [first, second, third] = chain.map((step) => byText.get(step.text));
    assert.ok(first && second && third);
    assert.equal(first.project_id, family.id, "first version in Family's week");
    assert.equal(second.project_id, family.id, "correction still in Family's week");
    assert.equal(third.project_id, holiday.id, "last version moved to Holiday plans");
    assert.equal(first.superseded_by, second.id);
    assert.equal(second.superseded_by, third.id);
    assert.equal(third.superseded_by, null);

    const oldSearch = await get("/api/search?q=ferry%20terminal%20at%20ten");
    assert.equal(oldSearch.hits.some((hit) => hit.item.text === chain[0].text), false, "the first version is superseded");
    assert.equal(oldSearch.hits.some((hit) => hit.item.text === chain[1].text), false, "the correction is superseded");
    const movedSearch = await get("/api/search?q=first%20day%20of%20the%20holiday");
    const movedHit = movedSearch.hits.find((hit) => hit.item.text === chain[2].text);
    assert.ok(movedHit);
    assert.equal(movedHit.item.projectId, holiday.id);
  } finally {
    if (db) db.close();
    if (running) await running.stop();
  }
});
