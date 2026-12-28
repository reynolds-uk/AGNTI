import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/http/server.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2026-12-24T12:00:00.000Z";
const PROJECT_COUNT = 40;
const PER_KIND = 20_000;
const OPEN_PROMISES = 300;
const LIMITS = {
  today: 10,
  brief: 10,
  projects: 200,
  projectItems: 200,
  search: 20,
  context: 40,
} as const;

type Call = <T>(path: string) => Promise<{ status: number; body: T }>;

interface SearchHit {
  item: { id: number; text: string; projectId: number | null };
  match: "exact" | "words";
}

let root = "";
let running: Running;
let cookie = "";
let call: Call;
let projects: number[] = [];
let rareId = 0;

async function signIn(url: string, dataDir: string): Promise<string> {
  const code = readFileSync(join(dataDir, "sign-in-code.txt"), "utf8").trim();
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code }),
  });
  assert.equal(response.status, 200);
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

function seedBigRecord(store: Running["store"], projectIds: number[], sourceId: number): number {
  const db = store.db;
  let tick = Date.parse("2026-12-24T08:00:00.000Z");
  const nextAt = () => new Date((tick += 20)).toISOString();
  const insert = db.prepare(`
    INSERT INTO records
      (project_id, kind, text, origin, source_id, passage, event_date,
       valid_from, valid_until, last_checked, imported_at, superseded_by,
       confidential, retracted_at)
    VALUES (?, ?, ?, 'said', ?, NULL, NULL, ?, ?, NULL, ?, ?, ?, ?)
  `);
  let rare = 0;
  db.exec("BEGIN IMMEDIATE");
  try {
    // The 300 open promises are first, so they are known while the rest close.
    let openId = 0;
    for (let i = 0; i < PER_KIND; i++) {
      const at = nextAt();
      const projectId = projectIds[i % projectIds.length];
      const text = i < OPEN_PROMISES
        ? `Promise ${i} commonword call the builder today`
        : `Closed promise ${i} commonword call the builder`;
      let supersededBy: number | null = null;
      let confidential = 0;
      let retractedAt: string | null = null;
      let validUntil: string | null = null;
      if (i >= OPEN_PROMISES) {
        const bucket = i % 3;
        if (bucket === 0) {
          supersededBy = openId;
          validUntil = at;
        } else if (bucket === 1) {
          retractedAt = at;
        } else {
          confidential = 1;
        }
      }
      const saved = insert.run(
        projectId, "commitment", text, sourceId, at, validUntil, at,
        supersededBy, confidential, retractedAt,
      );
      if (i === 0) openId = Number(saved.lastInsertRowid);
    }
    for (const kind of ["fact", "decision", "note"] as const) {
      for (let i = 0; i < PER_KIND; i++) {
        const at = nextAt();
        const projectId = projectIds[i % projectIds.length];
        const unique = kind === "note" && i === PER_KIND - 1;
        const text = unique
          ? `note item ${i} commonword rareonly rare${i}`
          : `${kind} item ${i} commonword project ${i % projectIds.length}`;
        let supersededBy: number | null = null;
        let confidential = 0;
        let retractedAt: string | null = null;
        let validUntil: string | null = null;
        if (i > 0 && i % 1000 === 0) confidential = 1;
        else if (i > 0 && i % 1000 === 1) retractedAt = at;
        else if (i > 0 && i % 1000 === 2) {
          supersededBy = openId;
          validUntil = at;
        }
        const saved = insert.run(
          projectId, kind, text, sourceId, at, validUntil, at,
          supersededBy, confidential, retractedAt,
        );
        if (unique) rare = Number(saved.lastInsertRowid);
      }
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return rare;
}

before(async () => {
  root = mkdtempSync(join(tmpdir(), "agnti-journey-big-record-"));
  const dataDir = join(root, "data");
  running = await startServer({ dataDir, port: 0, now: () => NOW });
  projects = [];
  for (let p = 0; p < PROJECT_COUNT; p++) {
    projects.push(running.store.addProject(`Project ${String(p).padStart(2, "0")}`, p % 2 ? "work" : "personal"));
  }
  const sourceId = running.store.addSource({
    kind: "conversation",
    title: "Said in AGNTI",
    locator: "app",
  });
  rareId = seedBigRecord(running.store, projects, sourceId);
  cookie = await signIn(running.url, dataDir);
  call = async <T>(path: string): Promise<{ status: number; body: T }> => {
    const response = await fetch(`${running.url}${path}`, {
      headers: { ...H, Origin: running.url, cookie },
    });
    return { status: response.status, body: (await response.json()) as T };
  };
});

after(async () => {
  if (running) await running.close();
  if (root) rmSync(root, { recursive: true, force: true });
});

async function secondCall<T>(path: string): Promise<{ body: T; ms: number }> {
  const first = await call<T>(path);
  assert.equal(first.status, 200, path);
  const started = performance.now();
  const second = await call<T>(path);
  const ms = performance.now() - started;
  assert.equal(second.status, 200, path);
  return { body: second.body, ms };
}

function assertFast(label: string, ms: number): void {
  assert.ok(ms < 300, `${label} took ${ms.toFixed(1)} ms on the second call`);
}

test("the big record holds twenty thousand of every kind across forty projects with 300 open promises", () => {
  const count = (sql: string) =>
    Number((running.store.db.prepare(sql).get() as { n: number }).n);
  for (const kind of ["fact", "decision", "commitment", "note"]) {
    assert.equal(
      count(`SELECT COUNT(*) AS n FROM records WHERE kind = '${kind}'`),
      PER_KIND,
      kind,
    );
  }
  assert.equal(count("SELECT COUNT(*) AS n FROM projects"), PROJECT_COUNT);
  assert.equal(
    count(`
      SELECT COUNT(*) AS n FROM records
      WHERE kind = 'commitment' AND superseded_by IS NULL
        AND retracted_at IS NULL AND confidential = 0
    `),
    OPEN_PROMISES,
  );
  assert.ok(count("SELECT COUNT(*) AS n FROM records WHERE superseded_by IS NOT NULL") > 0);
  assert.ok(count("SELECT COUNT(*) AS n FROM records WHERE retracted_at IS NOT NULL") > 0);
  assert.ok(count("SELECT COUNT(*) AS n FROM records WHERE confidential = 1") > 0);
  assert.ok(rareId > 0);
});

// Fault: Today loaded every current promise before keeping ten; the query now returns only the ten newest.
test("Today answers fast on the second call and returns only ten promises", async () => {
  const { body, ms } = await secondCall<{
    approvals: unknown[];
    needsYou: unknown[];
    failed: unknown[];
    running: unknown[];
    stuck: unknown[];
    commitments: unknown[];
  }>("/api/today");
  assertFast("Today", ms);
  assert.equal(body.commitments.length, LIMITS.today);
  assert.ok(body.commitments.length <= LIMITS.today);
  assert.ok(body.commitments.length < OPEN_PROMISES);
});

// Fault: the projects list joined and counted every record row on each call; it now makes one pass over current records and caps the list.
test("the projects list answers fast on the second call and never sends items", async () => {
  const { body, ms } = await secondCall<{
    projects: { id: number; name: string; total: number }[];
  }>("/api/projects");
  assertFast("projects list", ms);
  assert.equal(body.projects.length, PROJECT_COUNT);
  assert.ok(body.projects.length <= LIMITS.projects);
  assert.ok(body.projects.every((project) => project.total > 0));
  assert.equal(body.projects.some((project) => "items" in project), false);
});

// Fault: one project's items route returned the whole project; it now pins the panel to 200 items.
test("one project's items answer fast on the second call and stop at the pinned limit", async () => {
  const { body, ms } = await secondCall<{
    project: { id: number; total: number };
    items: { id: number; projectId: number | null }[];
  }>(`/api/projects/${projects[0]}/items`);
  assertFast("project items", ms);
  assert.equal(body.project.id, projects[0]);
  assert.ok(body.project.total > LIMITS.projectItems);
  assert.equal(body.items.length, LIMITS.projectItems);
  assert.ok(body.items.every((item) => item.projectId === projects[0]));
});

// Fault: search joined and sorted the whole record before limiting; it now selects ids first and ranks a bounded pool.
test("search for a common word answers fast on the second call and returns the pinned limit", async () => {
  const { body, ms } = await secondCall<{ hits: SearchHit[] }>("/api/search?q=commonword");
  assertFast("search common word", ms);
  assert.equal(body.hits.length, LIMITS.search);
  assert.ok(body.hits.every((hit) => hit.item.text.includes("commonword")));
});

// Fault: a rare word still paid for a full record scan and join; the exact pass now selects ids before loading items.
test("search for a rare word answers fast on the second call and returns just that item", async () => {
  const { body, ms } = await secondCall<{ hits: SearchHit[] }>("/api/search?q=rareonly");
  assertFast("search rare word", ms);
  assert.equal(body.hits.length, 1);
  assert.equal(body.hits[0].item.id, rareId);
  assert.equal(body.hits[0].match, "exact");
});

// Fault: context ranking joined and scored every full-text match for each question word; the bounded search now answers well under 300 ms.
test("the context for a question answers fast on the second call and stays within its limits", async () => {
  const question = encodeURIComponent("What did we decide about commonword?");
  const { body, ms } = await secondCall<{
    text: string;
    sources: { id: number; text: string }[];
    words: number;
    budget: number;
  }>(`/api/context?q=${question}`);
  assertFast("context", ms);
  assert.equal(body.sources.length, LIMITS.context);
  assert.ok(body.sources.length <= LIMITS.context);
  assert.ok(body.words <= body.budget);
  assert.ok(body.sources.every((source) => source.text.includes("commonword")));
});

// Fault: the morning brief's promise list came from the unbounded Today query; it now reads only the ten newest promises.
test("the morning brief's data answers fast on the second call and keeps ten promises", async () => {
  const { body, ms } = await secondCall<{
    headline: string;
    sections: { title: string; lines: string[] }[];
    madeAt: string;
  }>("/api/brief");
  assertFast("morning brief", ms);
  assert.equal(body.madeAt, NOW);
  const lines = body.sections.flatMap((section) => section.lines);
  assert.equal(lines.length, LIMITS.brief);
  assert.ok(lines.length <= LIMITS.brief);
  assert.ok(lines.length < OPEN_PROMISES);
  assert.ok(lines.every((line) => line.includes("commonword")));
});
