// The first minute on an empty record: every screen's GET answers cleanly and the web app's
// own model for each screen shows its empty or off state, never an error or a loading state.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { todayLines, todaySurface } from "../../web/src/today-model.ts";
import { firstDayFinished, firstDayRows } from "../../web/src/first-day-model.ts";
import type { FirstDayFacts } from "../../web/src/first-day-model.ts";
import { briefSurface } from "../../web/src/brief-model.ts";
import type { Brief } from "../../web/src/brief-model.ts";
import { chatSurface } from "../../web/src/chat-status.ts";
import { workSurface } from "../../web/src/work-model.ts";
import type { Filter, JobRow } from "../../web/src/work-model.ts";
import type { Approval } from "../../web/src/work-api.ts";
import { projectsSurface } from "../../web/src/projects-model.ts";
import type { ProjectSummary } from "../../web/src/projects-model.ts";
import { searchSurface, searchView } from "../../web/src/search-model.ts";
import type { Hit } from "../../web/src/api.ts";
import { packsSurface } from "../../web/src/packs-model.ts";
import type { PackSummary } from "../../web/src/packs-model.ts";
import { scheduleSurface } from "../../web/src/schedule-model.ts";
import type { ScheduleRow } from "../../web/src/schedules-api.ts";
import { rulesSurface } from "../../web/src/rules-model.ts";
import type { ModelRules } from "../../web/src/rules-api.ts";
import { workersSurface } from "../../web/src/profiles-model.ts";
import { factorySurface } from "../../web/src/factory-model.ts";
import type { FactoryReply } from "../../web/src/factory-model.ts";
import { aboutLine, isAboutReply } from "../../web/src/about-model.ts";
import type { AboutReply } from "../../web/src/about-model.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-journey-first-run-${label}-`));
  return { data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

const codeIn = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code: codeIn(data) }),
  });
  assert.equal(response.status, 200);
  const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0];
  await response.text();
  return cookie;
}

async function withFreshRecord(
  label: string,
  run: (ctx: { server: Running; cookie: string }) => Promise<void>,
): Promise<void> {
  const dir = tmp(label);
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: dir.data, port: 0, now: () => "2026-12-26T08:00:00.000Z" });
    const cookie = await signIn(server.url, dir.data);
    await run({ server, cookie });
  } finally {
    if (server) await server.close();
    dir.done();
  }
}

async function getJson<T>(
  url: string,
  path: string,
  cookie?: string,
): Promise<{ status: number; body: T }> {
  const headers: Record<string, string> = {};
  if (cookie !== undefined) headers.cookie = cookie;
  const response = await fetch(`${url}${path}`, { headers });
  const body = (await response.json()) as T;
  return { status: response.status, body };
}

// Every GET the web app makes as each screen opens, once signed in.
const SCREEN_GETS: { screen: string; path: string }[] = [
  { screen: "Today", path: "/api/today" },
  { screen: "Today", path: "/api/brief" },
  { screen: "Today", path: "/api/approvals" },
  { screen: "Today", path: "/api/jobs?filter=running" },
  { screen: "Today", path: "/api/jobs?filter=needs-you" },
  { screen: "Today", path: "/api/jobs?filter=finished" },
  { screen: "Today", path: "/api/packs" },
  { screen: "Chat", path: "/api/chat" },
  { screen: "Work", path: "/api/schedules" },
  { screen: "Projects", path: "/api/projects" },
  { screen: "Projects", path: "/api/packs" },
  { screen: "Search", path: "/api/search?q=" },
  { screen: "Search", path: "/api/search?q=anything" },
  { screen: "Account", path: "/api/about" },
  { screen: "Account", path: "/api/factory" },
  { screen: "Account", path: "/api/rules" },
  { screen: "Account", path: "/api/workers" },
];

const LIST_KEYS: Record<string, string[]> = {
  "/api/today": ["approvals", "needsYou", "failed", "running", "stuck", "commitments"],
  "/api/brief": ["sections"],
  "/api/approvals": ["approvals"],
  "/api/jobs?filter=running": ["jobs"],
  "/api/jobs?filter=needs-you": ["jobs"],
  "/api/jobs?filter=finished": ["jobs"],
  "/api/packs": ["packs"],
  "/api/projects": ["projects"],
  "/api/search?q=": ["hits"],
  "/api/search?q=anything": ["hits"],
  "/api/schedules": ["schedules"],
  "/api/rules": ["rules", "errors"],
  "/api/workers": ["profiles", "errors"],
};

type TodayBody = {
  approvals: { id: string; jobTitle: string; amountPence: number; expiresAt: string }[];
  needsYou: { id: string; title: string }[];
  failed: { id: string; title: string; endedAt: string }[];
  running: { id: string; title: string }[];
  stuck: { id: string; title: string; minutes: number }[];
  commitments: { id: number; text: string; due: string | null }[];
};

test("a brand-new record answers every screen GET with 200 and a well-formed body, never a 500 or a null list", async () => {
  await withFreshRecord("all", async ({ server, cookie }) => {
    const session = await getJson<{ signedIn: boolean }>(server.url, "/api/session", cookie);
    assert.equal(session.status, 200);
    assert.deepEqual(session.body, { signedIn: true, passkey: false });

    for (const route of SCREEN_GETS) {
      const { status, body } = await getJson<unknown>(server.url, route.path, cookie);
      assert.equal(status, 200, `${route.path} answers 200 on a new record`);
      assert.notEqual(status, 500, `${route.path} never answers 500`);
      assert.equal(typeof body, "object", `${route.path} answers with JSON`);
      assert.notEqual(body, null, `${route.path} is not null`);
      assert.equal(Array.isArray(body), false, `${route.path} is an object`);
      for (const key of LIST_KEYS[route.path] ?? []) {
        const list = (body as Record<string, unknown>)[key];
        assert.ok(Array.isArray(list), `${route.path} has a list at ${key}`);
      }
    }
  });
});

test("Today opens empty: today, brief, approvals, jobs and packs all pass through the Today models as empty", async () => {
  await withFreshRecord("today", async ({ server, cookie }) => {
    const today = await getJson<TodayBody>(server.url, "/api/today", cookie);
    assert.equal(today.status, 200);
    assert.deepEqual(today.body, {
      approvals: [],
      needsYou: [],
      failed: [],
      running: [],
      stuck: [],
      commitments: [],
      zone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
    });

    const brief = await getJson<Brief>(server.url, "/api/brief", cookie);
    assert.equal(brief.status, 200);
    assert.equal(typeof brief.body.headline, "string");
    assert.deepEqual(brief.body.sections, []);

    const approvals = await getJson<{ approvals: Approval[] }>(server.url, "/api/approvals", cookie);
    assert.equal(approvals.status, 200);
    assert.deepEqual(approvals.body, { approvals: [] });

    const jobs: JobRow[] = [];
    for (const filter of ["running", "needs-you", "finished"] as const) {
      const reply = await getJson<{ jobs: JobRow[] }>(
        server.url,
        `/api/jobs?filter=${encodeURIComponent(filter)}`,
        cookie,
      );
      assert.equal(reply.status, 200);
      assert.deepEqual(reply.body, { jobs: [] });
      jobs.push(...reply.body.jobs);
    }

    const packs = await getJson<{ packs: PackSummary[] }>(server.url, "/api/packs", cookie);
    assert.equal(packs.status, 200);
    assert.deepEqual(packs.body, { packs: [] });

    const facts = await getJson<FirstDayFacts>(server.url, "/api/first-day", cookie);
    assert.equal(facts.status, 200);
    const startHere = firstDayRows(facts.body, { canAsk: false });
    assert.deepEqual(startHere.map((row) => row.title), [
      "Bring in notes you already have",
      "Keep a note",
      "Look around with the sample",
      "Ask a question",
    ]);
    assert.equal(startHere[0]?.go, "bring-in");
    assert.deepEqual(startHere.map((row) => row.done), [false, false, false, false]);
    assert.equal(startHere[3]?.go, "system");
    assert.equal(firstDayFinished(facts.body), false);

    const now = new Date();
    const lines = todayLines({
      approvals: today.body.approvals,
      jobs,
      stuck: today.body.stuck,
      commitments: today.body.commitments,
    }, now);
    assert.deepEqual(lines, []);

    const surface = todaySurface({
      online: true,
      loading: false,
      error: null,
      lines,
      startHereRows: startHere,
      brief: brief.body,
      briefLoading: false,
      briefError: null,
    });
    assert.equal(surface.kind, "empty");
    assert.notEqual(surface.kind, "error");
    assert.notEqual(surface.kind, "loading");

    const briefState = briefSurface({
      online: true,
      brief: brief.body,
      now,
      loading: false,
      error: null,
    });
    assert.equal(briefState.kind, "empty");
    assert.notEqual(briefState.kind, "error");
    assert.notEqual(briefState.kind, "loading");
  });
});

test("Chat opens empty on a new record", async () => {
  await withFreshRecord("chat", async ({ server, cookie }) => {
    const chat = await getJson<{ on: boolean; reason?: string }>(server.url, "/api/chat", cookie);
    assert.equal(chat.status, 200);
    assert.equal(chat.body.on, false);
    assert.equal(typeof chat.body.reason, "string");
    assert.ok((chat.body.reason ?? "").length > 0);

    const surface = chatSurface({
      online: true,
      status: { on: false, reason: String(chat.body.reason) },
      said: [],
    });
    assert.equal(surface.kind, "empty");
    assert.notEqual(surface.kind, "error");
    assert.notEqual(surface.kind, "loading");
  });
});

test("Work opens empty on every filter, with no jobs and no approvals", async () => {
  await withFreshRecord("work", async ({ server, cookie }) => {
    const approvals = await getJson<{ approvals: Approval[] }>(server.url, "/api/approvals", cookie);
    assert.equal(approvals.status, 200);
    assert.deepEqual(approvals.body, { approvals: [] });

    for (const filter of ["running", "needs-you", "finished"] as Filter[]) {
      const jobs = await getJson<{ jobs: JobRow[] }>(
        server.url,
        `/api/jobs?filter=${encodeURIComponent(filter)}`,
        cookie,
      );
      assert.equal(jobs.status, 200);
      assert.deepEqual(jobs.body, { jobs: [] });

      const surface = workSurface({
        online: true,
        loading: false,
        error: null,
        jobs: jobs.body.jobs,
        approvals: approvals.body.approvals,
        filter,
      });
      assert.equal(surface.kind, "empty");
      assert.notEqual(surface.kind, "error");
      assert.notEqual(surface.kind, "loading");
    }
  });
});

test("Schedules open empty under Work", async () => {
  await withFreshRecord("schedules", async ({ server, cookie }) => {
    const schedules = await getJson<{ schedules: ScheduleRow[] }>(
      server.url,
      "/api/schedules",
      cookie,
    );
    assert.equal(schedules.status, 200);
    assert.deepEqual(schedules.body, { schedules: [] });

    const surface = scheduleSurface({
      online: true,
      loading: false,
      error: null,
      schedules: schedules.body.schedules,
      now: new Date(),
    });
    assert.equal(surface.kind, "empty");
    assert.notEqual(surface.kind, "error");
    assert.notEqual(surface.kind, "loading");
  });
});

test("Projects open empty on a new record", async () => {
  await withFreshRecord("projects", async ({ server, cookie }) => {
    const projects = await getJson<{ projects: ProjectSummary[] }>(
      server.url,
      "/api/projects",
      cookie,
    );
    assert.equal(projects.status, 200);
    assert.deepEqual(projects.body, { projects: [] });

    const surface = projectsSurface({
      online: true,
      loading: false,
      error: null,
      projects: projects.body.projects,
    });
    assert.equal(surface.kind, "empty");
    assert.notEqual(surface.kind, "error");
    assert.notEqual(surface.kind, "loading");
  });
});

test("Packs open empty on a new record", async () => {
  await withFreshRecord("packs", async ({ server, cookie }) => {
    const packs = await getJson<{ packs: PackSummary[] }>(server.url, "/api/packs", cookie);
    assert.equal(packs.status, 200);
    assert.deepEqual(packs.body, { packs: [] });

    const surface = packsSurface({
      online: true,
      loading: false,
      error: null,
      packs: packs.body.packs,
      now: new Date(),
    });
    assert.equal(surface.kind, "empty");
    assert.notEqual(surface.kind, "error");
    assert.notEqual(surface.kind, "loading");
  });
});

test("Search opens empty and an empty record finds nothing", async () => {
  await withFreshRecord("search", async ({ server, cookie }) => {
    for (const path of ["/api/search?q=", "/api/search?q=anything"]) {
      const search = await getJson<{ hits: Hit[] }>(server.url, path, cookie);
      assert.equal(search.status, 200);
      assert.deepEqual(search.body, { hits: [] });

      const state = { query: "anything", hits: search.body.hits, loading: false, error: null };
      const view = searchView(state, new Date());
      assert.equal(view.kind, "empty");
      assert.notEqual(view.kind, "error");
      assert.notEqual(view.kind, "loading");

      const surface = searchSurface({ online: true, state, now: new Date() });
      assert.equal(surface.kind, "empty");
      assert.notEqual(surface.kind, "error");
      assert.notEqual(surface.kind, "loading");
    }
  });
});

test("the account sheet reads about on a new record without an error", async () => {
  await withFreshRecord("about", async ({ server, cookie }) => {
    const about = await getJson<AboutReply>(server.url, "/api/about", cookie);
    assert.equal(about.status, 200);
    assert.equal(about.body.release, null);
    assert.equal(typeof about.body.schema, "number");
    assert.ok(Number.isSafeInteger(about.body.schema) && about.body.schema >= 0);
    assert.equal(isAboutReply(about.body), true);
    const line = aboutLine(about.body);
    assert.equal(typeof line, "string");
    assert.equal(line, `Version not set, record schema ${about.body.schema}`);
  });
});

test("the account sheet reads the factory as off, not an error or loading", async () => {
  await withFreshRecord("factory", async ({ server, cookie }) => {
    const factory = await getJson<FactoryReply>(server.url, "/api/factory", cookie);
    assert.equal(factory.status, 200);
    assert.deepEqual(factory.body, { on: false });

    const surface = factorySurface({
      online: true,
      loading: false,
      error: null,
      reply: factory.body,
      now: new Date(),
    });
    assert.equal(surface.kind, "off");
    assert.notEqual(surface.kind, "error");
    assert.notEqual(surface.kind, "loading");
  });
});

test("the account sheet reads model rules as empty on a new record", async () => {
  await withFreshRecord("rules", async ({ server, cookie }) => {
    const rules = await getJson<ModelRules>(server.url, "/api/rules", cookie);
    assert.equal(rules.status, 200);
    assert.deepEqual(rules.body, { set: false, rules: [], errors: [] });

    const surface = rulesSurface({
      online: true,
      loading: false,
      error: null,
      rules: rules.body,
    });
    assert.equal(surface.kind, "empty");
    assert.notEqual(surface.kind, "error");
    assert.notEqual(surface.kind, "loading");
  });
});

test("the account sheet reads workers as empty on a new record", async () => {
  await withFreshRecord("workers", async ({ server, cookie }) => {
    const workers = await getJson<{ set: boolean; profiles: unknown[]; errors: string[] }>(
      server.url,
      "/api/workers",
      cookie,
    );
    assert.equal(workers.status, 200);
    assert.deepEqual(workers.body, { set: false, profiles: [], errors: [] });

    const surface = workersSurface({
      online: true,
      loading: false,
      error: null,
      reply: { profiles: workers.body.profiles as never[], errors: workers.body.errors },
    });
    assert.equal(surface.kind, "empty");
    assert.notEqual(surface.kind, "error");
    assert.notEqual(surface.kind, "loading");
  });
});

test("signed out, every screen GET answers 401 with the plain reason sign in first", async () => {
  await withFreshRecord("signed-out-get", async ({ server }) => {
    for (const route of SCREEN_GETS) {
      const reply = await getJson<{ error?: unknown }>(server.url, route.path);
      assert.equal(reply.status, 401, `${route.path} refuses a caller with no session`);
      assert.deepEqual(reply.body, { error: "sign in first" }, `${route.path} gives a plain reason`);
    }
  });
});

test("signed out, the session call says not signed in so the sign-in screen opens", async () => {
  await withFreshRecord("signed-out-session", async ({ server }) => {
    const session = await getJson<{ signedIn: boolean }>(server.url, "/api/session");
    assert.equal(session.status, 200);
    assert.deepEqual(session.body, { signedIn: false, passkey: false });
  });
});
