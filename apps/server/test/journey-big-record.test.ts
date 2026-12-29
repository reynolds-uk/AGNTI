import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/http/server.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2026-12-24T12:00:00.000Z";
const PROJECT_COUNT = 40;
const PER_KIND = 20_000;
const SMALL_PER_KIND = 2_000;
const SMALL_FOCUS = 800;
const OPEN_PROMISES = 300;
const LIMITS = {
  today: 50,
  brief: 50,
  projects: 200,
  projectItems: 200,
  search: 20,
  context: 40,
} as const;
const MAX_CHARS = {
  today: 8_000,
  projects: 10_000,
  projectItems: 150_000,
  searchCommon: 20_000,
  searchRare: 2_000,
  context: 20_000,
  brief: 8_000,
} as const;

interface Reply<T> {
  status: number;
  body: T;
  text: string;
}

type Call = <T>(path: string) => Promise<Reply<T>>;

interface Fixture {
  server: Running;
  projects: number[];
  rareId: number;
  call: Call;
}

interface QueryPlan {
  sql: string;
  details: string[];
}

interface SearchHit {
  item: { id: number; text: string; projectId: number | null };
  match: "exact" | "words";
}

let root = "";
let big: Fixture;
let small: Fixture;
const openServers: Running[] = [];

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

function seedRecord(
  store: Running["store"],
  projectIds: number[],
  sourceId: number,
  perKind: number,
  focusFirst: boolean,
): number {
  const db = store.db;
  let tick = Date.parse("2026-12-24T08:00:00.000Z");
  const nextAt = () => new Date((tick += 20)).toISOString();
  const projectFor = (i: number): number => {
    if (!focusFirst) return projectIds[i % projectIds.length];
    if (i < SMALL_FOCUS) return projectIds[0];
    return projectIds[1 + ((i - SMALL_FOCUS) % (projectIds.length - 1))];
  };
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
    for (let i = 0; i < perKind; i++) {
      const at = nextAt();
      const projectId = projectFor(i);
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
      for (let i = 0; i < perKind; i++) {
        const at = nextAt();
        const projectId = projectFor(i);
        const unique = kind === "note" && i === perKind - 1;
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

async function makeFixture(name: string, perKind: number, focusFirst: boolean): Promise<Fixture> {
  const dataDir = join(root, name);
  const server = await startServer({ dataDir, port: 0, now: () => NOW });
  openServers.push(server);
  const projects: number[] = [];
  for (let p = 0; p < PROJECT_COUNT; p++) {
    projects.push(server.store.addProject(`Project ${String(p).padStart(2, "0")}`, p % 2 ? "work" : "personal"));
  }
  const sourceId = server.store.addSource({
    kind: "conversation",
    title: "Said in AGNTI",
    locator: "app",
  });
  const rareId = seedRecord(server.store, projects, sourceId, perKind, focusFirst);
  const cookie = await signIn(server.url, dataDir);
  const call: Call = async <T>(path: string): Promise<Reply<T>> => {
    const response = await fetch(`${server.url}${path}`, {
      headers: { ...H, Origin: server.url, cookie },
    });
    const text = await response.text();
    return { status: response.status, body: JSON.parse(text) as T, text };
  };
  return { server, projects, rareId, call };
}

before(async () => {
  root = mkdtempSync(join(tmpdir(), "agnti-journey-big-record-"));
  big = await makeFixture("big", PER_KIND, false);
  small = await makeFixture("small", SMALL_PER_KIND, true);
});

after(async () => {
  for (const server of openServers.reverse()) await server.close();
  if (root) rmSync(root, { recursive: true, force: true });
});

async function answer<T>(fixture: Fixture, path: string): Promise<{ body: T; chars: number }> {
  const reply = await fixture.call<T>(path);
  assert.equal(reply.status, 200, path);
  return { body: reply.body, chars: reply.text.length };
}

async function answerWithPlans<T>(
  fixture: Fixture,
  path: string,
): Promise<{ body: T; chars: number; plans: QueryPlan[] }> {
  const db = fixture.server.store.db;
  const originalPrepare = db.prepare;
  const prepared: string[] = [];
  db.prepare = ((sql: string) => {
    prepared.push(sql);
    return originalPrepare.call(db, sql);
  }) as typeof db.prepare;
  let reply: Reply<T>;
  try {
    reply = await fixture.call<T>(path);
  } finally {
    db.prepare = originalPrepare;
  }
  assert.equal(reply.status, 200, path);
  const plans = [...new Set(prepared)].map((sql) => ({
    sql,
    details: (originalPrepare.call(db, `EXPLAIN QUERY PLAN ${sql}`).all() as { detail?: unknown }[])
      .map((row) => String(row.detail ?? "")),
  }));
  return { body: reply.body, chars: reply.text.length, plans };
}

function assertRecordQueriesUseIndex(label: string, plans: QueryPlan[]): void {
  const recordQueries = plans.filter((query) =>
    /\b(?:FROM|JOIN)\s+(?:records|records_fts)\b/i.test(query.sql),
  );
  assert.ok(recordQueries.length > 0, `${label}: no record query was prepared`);
  for (const query of recordQueries) {
    const plan = query.details.join("\n");
    assert.match(
      plan,
      /USING (?:COVERING )?INDEX|VIRTUAL TABLE/,
      `${label}: record query did not use an index or the full-text table:\n${plan}`,
    );
    assert.doesNotMatch(
      plan,
      /\bSCAN\s+(?:records|r)(?:\s|$)/,
      `${label}: record query scanned the records table:\n${plan}`,
    );
  }
}

function count(server: Running, sql: string): number {
  return Number((server.store.db.prepare(sql).get() as { n: number }).n);
}

test("the big record holds twenty thousand of every kind across forty projects with 300 open promises", () => {
  for (const kind of ["fact", "decision", "commitment", "note"]) {
    assert.equal(
      count(big.server, `SELECT COUNT(*) AS n FROM records WHERE kind = '${kind}'`),
      PER_KIND,
      kind,
    );
    assert.equal(
      count(small.server, `SELECT COUNT(*) AS n FROM records WHERE kind = '${kind}'`),
      SMALL_PER_KIND,
      `small ${kind}`,
    );
  }
  for (const server of [big.server, small.server]) {
    assert.equal(count(server, "SELECT COUNT(*) AS n FROM projects"), PROJECT_COUNT);
    assert.equal(
      count(server, `
        SELECT COUNT(*) AS n FROM records
        WHERE kind = 'commitment' AND superseded_by IS NULL
          AND retracted_at IS NULL AND confidential = 0
      `),
      OPEN_PROMISES,
    );
    assert.ok(count(server, "SELECT COUNT(*) AS n FROM records WHERE superseded_by IS NOT NULL") > 0);
    assert.ok(count(server, "SELECT COUNT(*) AS n FROM records WHERE retracted_at IS NOT NULL") > 0);
    assert.ok(count(server, "SELECT COUNT(*) AS n FROM records WHERE confidential = 1") > 0);
  }
  assert.ok(big.rareId > 0);
  assert.ok(small.rareId > 0);
  assert.notEqual(big.rareId, small.rareId);
});

// Fault: Today loaded every current promise before keeping ten. It now keeps the fifty that fall due first, so that one that is due is never pushed out by newer ones.
test("Today returns only fifty promises on the 2,000 and 20,000 records", async () => {
  const counts: number[] = [];
  for (const fixture of [small, big]) {
    const { body, chars } = await answer<{
      approvals: unknown[];
      needsYou: unknown[];
      failed: unknown[];
      running: unknown[];
      stuck: unknown[];
      commitments: unknown[];
    }>(fixture, "/api/today");
    assert.equal(body.commitments.length, LIMITS.today);
    assert.ok(body.commitments.length <= LIMITS.today);
    assert.ok(body.commitments.length < OPEN_PROMISES);
    assert.ok(chars < MAX_CHARS.today, `Today body was ${chars} characters`);
    counts.push(body.commitments.length);
  }
  assert.equal(counts[0], counts[1]);
});

// Fault: the projects list joined and counted every record row on each call; it now makes one pass over current records and caps the list.
test("the projects list never sends items on the 2,000 and 20,000 records", async () => {
  for (const fixture of [small, big]) {
    const { body, chars } = await answer<{
      projects: { id: number; name: string; total: number }[];
    }>(fixture, "/api/projects");
    assert.equal(body.projects.length, PROJECT_COUNT);
    assert.ok(body.projects.length <= LIMITS.projects);
    assert.ok(body.projects.every((project) => project.total > 0));
    assert.equal(body.projects.some((project) => "items" in project), false);
    assert.ok(chars < MAX_CHARS.projects, `projects list body was ${chars} characters`);
  }
});

// Fault: one project's items route returned the whole project; it now pins the panel to 200 items.
test("one project's items stop at the pinned limit on the 2,000 and 20,000 records", async () => {
  for (const fixture of [small, big]) {
    const { body, chars, plans } = await answerWithPlans<{
      project: { id: number; total: number };
      items: { id: number; projectId: number | null }[];
    }>(fixture, `/api/projects/${fixture.projects[0]}/items`);
    assert.equal(body.project.id, fixture.projects[0]);
    assert.ok(body.project.total > LIMITS.projectItems);
    assert.equal(body.items.length, LIMITS.projectItems);
    assert.ok(body.items.every((item) => item.projectId === fixture.projects[0]));
    assert.ok(chars < MAX_CHARS.projectItems, `project items body was ${chars} characters`);
    assertRecordQueriesUseIndex("project items", plans);
  }
});

// Fault: search joined and sorted the whole record before limiting; it now selects ids first and ranks a bounded pool.
test("search for a common word returns the pinned limit on the 2,000 and 20,000 records", async () => {
  for (const fixture of [small, big]) {
    const { body, chars } = await answer<{ hits: SearchHit[] }>(fixture, "/api/search?q=commonword");
    assert.equal(body.hits.length, LIMITS.search);
    assert.ok(body.hits.every((hit) => hit.item.text.includes("commonword")));
    assert.ok(chars < MAX_CHARS.searchCommon, `common search body was ${chars} characters`);
  }
});

// Fault: a rare word still paid for a full record scan and join; the exact pass now selects ids before loading items.
test("search for a rare word returns just that item on the 2,000 and 20,000 records", async () => {
  for (const fixture of [small, big]) {
    const { body, chars } = await answer<{ hits: SearchHit[] }>(fixture, "/api/search?q=rareonly");
    assert.equal(body.hits.length, 1);
    assert.equal(body.hits[0].item.id, fixture.rareId);
    assert.equal(body.hits[0].match, "exact");
    assert.ok(chars < MAX_CHARS.searchRare, `rare search body was ${chars} characters`);
  }
});

// Fault: context ranking joined and scored every full-text match for each question word; the bounded search now limits the pool it ranks.
test("the context for a question stays within its limits on the 2,000 and 20,000 records", async () => {
  const question = encodeURIComponent("What did we decide about commonword?");
  for (const fixture of [small, big]) {
    const { body, chars } = await answer<{
      text: string;
      sources: { id: number; text: string }[];
      words: number;
      budget: number;
    }>(fixture, `/api/context?q=${question}`);
    assert.equal(body.sources.length, LIMITS.context);
    assert.ok(body.sources.length <= LIMITS.context);
    assert.ok(body.words <= body.budget);
    assert.ok(body.sources.every((source) => source.text.includes("commonword")));
    assert.ok(chars < MAX_CHARS.context, `context body was ${chars} characters`);
  }
});

// Fault: the morning brief's promise list came from the unbounded Today query; it now has the fifty that fall due first.
test("the morning brief's data keeps fifty promises on the 2,000 and 20,000 records", async () => {
  for (const fixture of [small, big]) {
    const { body, chars } = await answer<{
      headline: string;
      sections: { title: string; lines: string[] }[];
      madeAt: string;
    }>(fixture, "/api/brief");
    assert.equal(body.madeAt, NOW);
    const lines = body.sections.flatMap((section) => section.lines);
    assert.equal(lines.length, LIMITS.brief);
    assert.ok(lines.length <= LIMITS.brief);
    assert.ok(lines.length < OPEN_PROMISES);
    assert.ok(lines.every((line) => line.includes("commonword")));
    assert.ok(chars < MAX_CHARS.brief, `morning brief body was ${chars} characters`);
  }
});
