import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import { activitySince, sinceOrDay } from "../src/attention/activity.ts";
import { ApprovalStore } from "../src/jobs/approvals.ts";
import { JobStore } from "../src/jobs/jobs.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2026-12-25T12:00:00.000Z";
const SINCE = "2026-12-23T12:00:00.000Z";
const OLD = "2026-12-24T00:00:00.000Z";

type Event = {
  at: string;
  kind: "added" | "imported" | "job-finished" | "job-stopped" | "approval-asked" | "backup";
  title: string;
  project: string | null;
  opens: string | null;
};

type Running = Awaited<ReturnType<typeof start>>;

function tmp() {
  const root = mkdtempSync(join(tmpdir(), "agnti-activity-route-"));
  return { data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

const code = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code: code(data) }) });
  assert.equal(r.status, 200);
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

async function start() {
  const t = tmp();
  let now = NOW;
  const server = await startServer({ dataDir: t.data, port: 0, now: () => now });
  return { ...t, server, clock: () => now, setNow: (value: string) => { now = value; } };
}

function populate(s: Running): void {
  const store = s.server.store;
  const jobs = new JobStore(store.db, s.clock);
  const approvals = new ApprovalStore(store.db, s.clock);
  const projectId = store.addProject("Quotes");

  s.setNow("2026-12-25T12:00:00.000Z");
  const conversation = store.addSource({ kind: "conversation", title: "Said in AGNTI", locator: "app" });
  s.setNow("2026-12-25T11:55:00.000Z");
  store.save({
    kind: "note", text: "Call the timber yard about Thursday", origin: "said",
    sourceId: conversation, projectId,
  });

  s.setNow("2026-12-25T11:50:00.000Z");
  const secretSource = store.addSource({ kind: "conversation", title: "Said in AGNTI", locator: "app" });
  store.save({
    kind: "note", text: "Private account number for the supplier", origin: "said",
    sourceId: secretSource, confidential: true, projectId,
  });

  s.setNow("2026-12-25T11:45:00.000Z");
  const pack = store.addSource({ kind: "pack", title: "Building quotes", locator: "pack" });
  s.setNow("2026-12-25T11:40:00.000Z");
  store.save({
    kind: "fact", text: "The tile shop holds orders for a day", origin: "checked",
    sourceId: pack, passage: "From the pack", projectId,
  });

  s.setNow("2026-12-25T11:35:00.000Z");
  const secretPack = store.addSource({ kind: "pack", title: "Private family papers", locator: "pack" });
  store.save({
    kind: "note", text: "Private family note", origin: "said",
    sourceId: secretPack, confidential: true,
  });

  s.setNow("2026-12-25T11:30:00.000Z");
  const finished = jobs.create({ id: "job-passed", title: "Price the oak flooring", lane: "research", budgetPence: 400, projectId });
  jobs.start(finished.id);
  jobs.finish(finished.id, "passed", "Three quotes compared");

  s.setNow("2026-12-25T11:20:00.000Z");
  const stopped = jobs.create({ id: "job-stopped", title: "Draft a reply to the window supplier", lane: "build", budgetPence: 300 });
  jobs.start(stopped.id);
  jobs.finish(stopped.id, "stopped", null);

  s.setNow("2026-12-25T11:10:00.000Z");
  const approvalJob = jobs.create({ id: "job-approval", title: "Order the bathroom tiles", lane: "build", budgetPence: 6400, projectId });
  approvals.create({
    id: "approval-tiles", jobId: approvalJob.id, amountPence: 6400,
    reason: "The deposit holds the order", expiresAt: "2026-12-26T12:00:00.000Z",
  });

  s.setNow(OLD);
  store.save({
    kind: "note", text: "Saved thirty-six hours ago", origin: "said",
    sourceId: conversation,
  });
  s.setNow(NOW);
}

test("activity needs a sign-in", async () => {
  const s = await start();
  try {
    const r = await fetch(`${s.server.url}/api/activity?since=${encodeURIComponent(SINCE)}`);
    assert.equal(r.status, 401);
  } finally {
    await s.server.close();
    s.done();
  }
});

test("activity reads each existing table, newest first, with its title, project and link", async () => {
  const s = await start();
  try {
    const cookie = await signIn(s.server.url, s.data);
    populate(s);
    const r = await fetch(`${s.server.url}/api/activity?since=${encodeURIComponent(SINCE)}`, { headers: { cookie } });
    assert.equal(r.status, 200);
    const body = (await r.json()) as { events: Event[] };
    assert.deepEqual(Object.keys(body), ["events"]);
    const events = body.events;

    assert.equal(events.length, 10);
    for (const event of events) {
      assert.deepEqual(Object.keys(event), ["at", "kind", "title", "project", "opens"]);
      assert.ok(Number.isFinite(Date.parse(event.at)));
      assert.ok(["added", "imported", "job-finished", "job-stopped", "approval-asked", "backup"].includes(event.kind));
    }
    const times = events.map((e) => Date.parse(e.at));
    assert.deepEqual(times, [...times].sort((a, b) => b - a));

    assert.deepEqual(
      events.map((e) => e.kind),
      ["added", "added", "imported", "imported", "imported", "added", "job-finished", "job-stopped", "approval-asked", "added"],
    );
    const byTitle = (title: string) => events.find((e) => e.title === title);
    assert.deepEqual(byTitle("Call the timber yard about Thursday"), {
      at: "2026-12-25T11:55:00.000Z", kind: "added",
      title: "Call the timber yard about Thursday", project: "Quotes", opens: "/projects",
    });
    assert.equal(byTitle("The tile shop holds orders for a day")?.kind, "imported");
    assert.equal(byTitle("Building quotes")?.kind, "imported");
    assert.deepEqual(byTitle("Price the oak flooring"), {
      at: "2026-12-25T11:30:00.000Z", kind: "job-finished",
      title: "Price the oak flooring", project: "Quotes", opens: "/work",
    });
    assert.equal(byTitle("Draft a reply to the window supplier")?.kind, "job-stopped");
    assert.deepEqual(byTitle("Order the bathroom tiles"), {
      at: "2026-12-25T11:10:00.000Z", kind: "approval-asked",
      title: "Order the bathroom tiles", project: "Quotes", opens: "/work?filter=needs-you",
    });
    assert.equal(byTitle("Saved thirty-six hours ago")?.at, OLD);

    // No new table: the existing schema is unchanged.
    const tables = (s.server.store.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[])
      .map((row) => row.name);
    assert.equal(tables.some((name) => name.includes("activity")), false);
    assert.equal(s.server.store.schemaVersion(), 19);
  } finally {
    await s.server.close();
    s.done();
  }
});

test("confidential titles are replaced and reveal neither text nor a link", async () => {
  const s = await start();
  try {
    const cookie = await signIn(s.server.url, s.data);
    populate(s);
    const r = await fetch(`${s.server.url}/api/activity?since=${encodeURIComponent(SINCE)}`, { headers: { cookie } });
    const body = (await r.json()) as { events: Event[] };
    const hidden = body.events.filter((e) => e.title === "A confidential item");
    assert.equal(hidden.length, 3);
    for (const event of hidden) {
      assert.equal(event.project, null);
      assert.equal(event.opens, null);
    }
    assert.equal(body.events.some((e) => e.title.includes("Private")), false);
    assert.equal(body.events.some((e) => e.title.includes("account number")), false);
  } finally {
    await s.server.close();
    s.done();
  }
});

test("a bad or missing since looks back 24 hours", async () => {
  const s = await start();
  try {
    const cookie = await signIn(s.server.url, s.data);
    populate(s);
    const read = async (query: string) => {
      const r = await fetch(`${s.server.url}/api/activity${query}`, { headers: { cookie } });
      assert.equal(r.status, 200);
      return ((await r.json()) as { events: Event[] }).events;
    };
    const fallback = await read("");
    assert.deepEqual(await read("?since=not-a-date"), fallback);
    assert.deepEqual(await read("?since=12345"), fallback);
    assert.deepEqual(await read("?since="), fallback);
    assert.equal(fallback.some((e) => e.at === OLD), false);
    assert.equal(fallback.some((e) => e.title === "Call the timber yard about Thursday"), true);
    assert.equal(sinceOrDay(null, NOW), "2026-12-24T12:00:00.000Z");
    assert.equal(sinceOrDay("bad", NOW), "2026-12-24T12:00:00.000Z");
    assert.equal(sinceOrDay(SINCE, NOW), SINCE);
  } finally {
    await s.server.close();
    s.done();
  }
});

test("activity answers at most 30 events, newest first", async () => {
  const s = await start();
  try {
    const cookie = await signIn(s.server.url, s.data);
    s.setNow("2026-12-25T12:00:00.000Z");
    const sourceId = s.server.store.addSource({ kind: "conversation", title: "Said in AGNTI", locator: "app" });
    for (let i = 0; i < 35; i++) {
      s.setNow(new Date(Date.parse(NOW) - i * 60_000).toISOString());
      s.server.store.save({
        kind: "note", text: `Note ${i}`, origin: "said", sourceId,
      });
    }
    s.setNow(NOW);
    const r = await fetch(`${s.server.url}/api/activity?since=${encodeURIComponent(SINCE)}`, { headers: { cookie } });
    const body = (await r.json()) as { events: Event[] };
    assert.equal(body.events.length, 30);
    assert.equal(body.events[0]?.title, "Note 0");
    assert.equal(body.events[29]?.title, "Note 29");
  } finally {
    await s.server.close();
    s.done();
  }
});

test("a backup is reported only when its time is known", async () => {
  const s = await start();
  try {
    const cookie = await signIn(s.server.url, s.data);
    populate(s);
    const r = await fetch(`${s.server.url}/api/activity?since=${encodeURIComponent(SINCE)}`, { headers: { cookie } });
    const fromRoute = (await r.json()) as { events: Event[] };
    assert.equal(fromRoute.events.some((e) => e.kind === "backup"), false);

    const withBackup = activitySince(s.server.store.db, SINCE, NOW, "2026-12-25T11:52:00.000Z");
    assert.deepEqual(withBackup.find((e) => e.kind === "backup"), {
      at: "2026-12-25T11:52:00.000Z", kind: "backup",
      title: "A backup was made", project: null, opens: "/system",
    });
    assert.equal(activitySince(s.server.store.db, SINCE, NOW, null).some((e) => e.kind === "backup"), false);
    assert.equal(activitySince(s.server.store.db, SINCE, NOW, "2026-12-20T12:00:00.000Z").some((e) => e.kind === "backup"), false);
  } finally {
    await s.server.close();
    s.done();
  }
});

test("a file that was brought in is told once, and not again for each of its lines", async () => {
  const s = await start();
  try {
    const { store } = s.server;
    const file = store.addSource({ kind: "file", title: "plan.md" }), projectId = store.addProject("Harbour Cafe");
    for (const text of ["The glass comes late.", "The council visits first."]) store.save({ kind: "note", text, origin: "said", sourceId: file, projectId });
    store.save({ kind: "note", text: "Kept by hand.", origin: "said", sourceId: store.addSource({ kind: "conversation", title: "Said in AGNTI" }), projectId });
    assert.deepEqual(activitySince(store.db, SINCE, NOW).map((e) => [e.kind, e.title]).sort(), [["added", "Kept by hand."], ["imported", "plan.md"]]);
  } finally { await s.server.close(); s.done(); }
});
