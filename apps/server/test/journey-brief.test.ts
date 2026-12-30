// The morning brief as a journey: the record, the clock, a stand-in model and a stand-in
// push service, then the web app's own brief reader.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { briefDue } from "../src/brief/brief-due.ts";
import type { Brief } from "../src/brief/morning.ts";
import { newMorningBriefState, runMorningBrief } from "../src/http/stage4-routes.ts";
import type { MorningBriefState } from "../src/http/stage4-routes.ts";
import type { BriefNotice, BriefPush } from "../src/notify/brief-push.ts";
import { getBrief } from "../../web/src/today-api.ts";
import { briefSurface, briefView } from "../../web/src/brief-model.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const BRIEF_HOUR = "2026-12-24T07:00:00.000Z";
const BEFORE_HOUR = "2026-12-24T06:30:00.000Z";
const NEXT_MORNING = "2026-12-25T07:00:00.000Z";
const PRIVATE_WORDS = ["solicitor", "confidential"] as const;

const codeIn = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code: codeIn(data) }),
  });
  assert.equal(r.status, 200);
  await r.text();
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

type Context = {
  server: Running;
  cookie: string;
  at: (iso: string) => void;
  now: () => Date;
  nowIso: () => string;
};

async function withRecord(run: (ctx: Context) => Promise<void>): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), "agnti-journey-brief-"));
  let nowMs = Date.parse(BEFORE_HOUR);
  const at = (iso: string) => {
    nowMs = Date.parse(iso);
  };
  const now = () => new Date(nowMs);
  const nowIso = () => new Date(nowMs).toISOString();
  let server: Running | null = null;
  try {
    server = await startServer({
      dataDir: join(root, "data"),
      port: 0,
      now: nowIso,
    });
    const cookie = await signIn(server.url, join(root, "data"));
    await run({ server, cookie, at, now, nowIso });
  } finally {
    if (server) await server.close();
    rmSync(root, { recursive: true, force: true });
  }
}

function seedWeek(ctx: Context): void {
  const sourceId = ctx.server.store.addSource({
    kind: "conversation",
    title: "Planning the week",
  });
  ctx.at("2026-12-19T10:00:00.000Z");
  ctx.server.store.save({
    kind: "commitment",
    text: "Pay the venue deposit by the 22nd",
    origin: "said",
    sourceId,
  });
  ctx.at("2026-12-21T11:00:00.000Z");
  ctx.server.store.save({
    kind: "commitment",
    text: "Send the client invoice by the 24th",
    origin: "said",
    sourceId,
  });
  ctx.server.store.save({
    kind: "commitment",
    text: "Pay the solicitor by the 24th",
    origin: "said",
    sourceId,
    confidential: true,
  });
  ctx.at("2026-12-23T15:00:00.000Z");
  ctx.server.store.save({
    kind: "decision",
    text: "Move the launch to January",
    origin: "said",
    sourceId,
  });
  ctx.at(BEFORE_HOUR);
}

function standInModel() {
  const calls: { headline: string; sections: Brief["sections"]; now: string }[] = [];
  const model = (brief: Brief, context: { now: string }): string => {
    calls.push({
      headline: brief.headline,
      sections: brief.sections.map((section) => ({
        title: section.title,
        lines: [...section.lines],
      })),
      now: context.now,
    });
    return `Your morning at a glance: ${brief.headline}`;
  };
  return { calls, model };
}

function pushSink() {
  const notices: BriefNotice[] = [];
  const push: BriefPush = async (notice) => {
    notices.push({ ...notice });
  };
  return { notices, push };
}

function textOf(value: unknown): string {
  return JSON.stringify(value);
}

function assertNoPrivateWords(value: unknown): void {
  const text = textOf(value).toLowerCase();
  for (const word of PRIVATE_WORDS) {
    assert.equal(text.includes(word), false, `the brief or notice leaked ${word}`);
  }
}

test("the morning brief waits until the brief hour before making or sending anything", async () => {
  await withRecord(async (ctx) => {
    seedWeek(ctx);
    const { calls, model } = standInModel();
    const { notices, push } = pushSink();

    const early = await runMorningBrief({
      db: ctx.server.store.db,
      now: ctx.now,
      model,
      push,
    });
    assert.equal(early.due, false);
    assert.equal(early.sent, false);
    assert.equal(early.brief, null);
    assert.equal(calls.length, 0);
    assert.equal(notices.length, 0);

    ctx.at("2026-12-24T06:59:00.000Z");
    const justBefore = await runMorningBrief({
      db: ctx.server.store.db,
      now: ctx.now,
      model,
      push,
    });
    assert.equal(justBefore.sent, false);
    assert.equal(justBefore.brief, null);
    assert.equal(calls.length, 0);
    assert.equal(notices.length, 0);
  });
});

test("at the brief hour one brief is made with the model and one notice is sent naming today and overdue promises", async () => {
  await withRecord(async (ctx) => {
    seedWeek(ctx);
    ctx.at(BRIEF_HOUR);
    const { calls, model } = standInModel();
    const { notices, push } = pushSink();

    const run = await runMorningBrief({
      db: ctx.server.store.db,
      now: ctx.now,
      model,
      push,
    });

    assert.equal(run.due, true);
    assert.equal(run.sent, true);
    assert.equal(run.usedModel, true);
    assert.ok(run.brief);
    assert.equal(run.madeAt, BRIEF_HOUR);
    assert.equal(calls.length, 1);
    assert.equal(notices.length, 1);

    const sections = run.brief.sections;
    const due = sections.find((section) => section.title === "Due today");
    const overdue = sections.find((section) => section.title === "Overdue");
    assert.deepEqual(due?.lines, ["Send the client invoice by the 24th"]);
    assert.deepEqual(overdue?.lines, ["Pay the venue deposit by the 22nd"]);
    assert.equal(textOf(run.brief).includes("Move the launch to January"), false);
    assertNoPrivateWords(run.brief);
    assertNoPrivateWords(calls[0]);
    assertNoPrivateWords(notices[0]);

    assert.equal(notices[0].title, "Your morning brief");
    assert.equal(notices[0].body, "1 due today · 1 overdue");
  });
});

test("asking again the same morning gives the same brief and sends no second notice", async () => {
  await withRecord(async (ctx) => {
    seedWeek(ctx);
    ctx.at(BRIEF_HOUR);
    const { calls, model } = standInModel();
    const { notices, push } = pushSink();

    const first = await runMorningBrief({
      db: ctx.server.store.db,
      now: ctx.now,
      model,
      push,
    });
    assert.equal(first.sent, true);
    assert.equal(notices.length, 1);
    assert.equal(calls.length, 1);

    ctx.at("2026-12-24T09:30:00.000Z");
    const second = await runMorningBrief({
      db: ctx.server.store.db,
      now: ctx.now,
      model,
      push,
    });
    assert.equal(second.due, false);
    assert.equal(second.sent, false);
    assert.deepEqual(second.brief, first.brief);
    assert.equal(second.madeAt, first.madeAt);
    assert.equal(notices.length, 1);
    assert.equal(calls.length, 1);
  });
});

test("the next morning gives a new brief from the new record and one new notice", async () => {
  await withRecord(async (ctx) => {
    seedWeek(ctx);
    ctx.at(BRIEF_HOUR);
    const { calls, model } = standInModel();
    const { notices, push } = pushSink();

    const first = await runMorningBrief({
      db: ctx.server.store.db,
      now: ctx.now,
      model,
      push,
    });
    assert.equal(first.sent, true);
    assert.equal(notices.length, 1);

    ctx.at("2026-12-25T06:30:00.000Z");
    const saved = await fetch(`${ctx.server.url}/api/records`, {
      method: "POST",
      headers: { ...H, cookie: ctx.cookie },
      body: JSON.stringify({
        kind: "commitment",
        text: "Send the year-end invoice today",
      }),
    });
    assert.equal(saved.status, 201);
    await saved.text();

    ctx.at(NEXT_MORNING);
    const second = await runMorningBrief({
      db: ctx.server.store.db,
      now: ctx.now,
      model,
      push,
    });
    assert.equal(second.due, true);
    assert.equal(second.sent, true);
    assert.equal(notices.length, 2);
    assert.equal(calls.length, 2);
    assert.equal(second.madeAt, NEXT_MORNING);
    assert.notEqual(second.madeAt, first.madeAt);
    assert.notDeepEqual(second.brief, first.brief);
    const due = second.brief?.sections.find((section) => section.title === "Due today");
    assert.deepEqual(due?.lines, ["Send the year-end invoice today"]);
    assert.equal(notices[1].body, "1 due today · 2 overdue");
  });
});

test("with the model unreachable a brief still arrives built from the record and says so plainly", async () => {
  await withRecord(async (ctx) => {
    seedWeek(ctx);
    ctx.at(BRIEF_HOUR);
    const { notices, push } = pushSink();
    let attempts = 0;
    const unreachable = async (): Promise<string> => {
      attempts += 1;
      throw new Error("model is unreachable");
    };

    const run = await runMorningBrief({
      db: ctx.server.store.db,
      now: ctx.now,
      model: unreachable,
      push,
    });

    assert.equal(attempts, 1);
    assert.equal(run.due, true);
    assert.equal(run.sent, true);
    assert.equal(run.usedModel, false);
    assert.ok(run.brief);
    assert.match(run.brief.headline, /Written without the model\./);
    assert.match(run.brief.headline, /2 things need you this morning\./);
    assert.equal(run.brief.sections.some((s) => s.title === "Due today"), true);
    assert.equal(run.brief.sections.some((s) => s.title === "Overdue"), true);
    assertNoPrivateWords(run.brief);
    assert.equal(notices.length, 1);
    assert.equal(notices[0].body, "1 due today · 1 overdue");
  });
});

test("a failed notice is retried the same morning with the same brief and no second model call", async () => {
  await withRecord(async (ctx) => {
    seedWeek(ctx);
    ctx.at(BRIEF_HOUR);
    const { calls, model } = standInModel();
    const notices: BriefNotice[] = [];
    let pushes = 0;
    const flaky: BriefPush = async (notice) => {
      pushes += 1;
      if (pushes === 1) throw new Error("push service is down");
      notices.push({ ...notice });
    };

    const first = await runMorningBrief({
      db: ctx.server.store.db,
      now: ctx.now,
      model,
      push: flaky,
    });
    assert.equal(first.due, true);
    assert.equal(first.sent, false);
    assert.equal(pushes, 1);
    assert.equal(notices.length, 0);
    assert.equal(calls.length, 1);

    ctx.at("2026-12-24T07:30:00.000Z");
    const retry = await runMorningBrief({
      db: ctx.server.store.db,
      now: ctx.now,
      model,
      push: flaky,
    });
    assert.equal(retry.due, true);
    assert.equal(retry.sent, true);
    assert.deepEqual(retry.brief, first.brief);
    assert.equal(retry.madeAt, first.madeAt);
    assert.equal(pushes, 2);
    assert.equal(notices.length, 1);
    assert.equal(calls.length, 1);
  });
});

test("the brief route answers the web app's own reader with a brief the screen shows as a real state", async () => {
  await withRecord(async (ctx) => {
    seedWeek(ctx);
    ctx.at(BRIEF_HOUR);
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      assert.equal(raw, "/api/brief");
      const headers = new Headers(init?.headers ?? undefined);
      headers.set("cookie", ctx.cookie);
      return realFetch(new URL(raw, ctx.server.url), { ...init, headers });
    }) as typeof fetch;
    try {
      const brief = await getBrief();
      assert.deepEqual(Object.keys(brief).sort(), ["headline", "madeAt", "sections"]);
      assert.equal(brief.madeAt, BRIEF_HOUR);
      assert.ok(Array.isArray(brief.sections));
      assert.equal(brief.sections.some((s) => s.title === "Due today"), true);
      assert.equal(brief.sections.some((s) => s.title === "Overdue"), true);
      assertNoPrivateWords(brief);

      const view = briefView(brief, ctx.now());
      assert.equal(view.stale, false);
      assert.ok(view.sections.length > 0);

      const state = briefSurface({
        online: true,
        brief,
        now: ctx.now(),
        loading: false,
        error: null,
      });
      assert.equal(state.kind, "many");
      assert.notEqual(state.kind, "error");
      assert.notEqual(state.kind, "empty");
      if (state.kind === "one" || state.kind === "many") {
        assert.equal(state.view.stale, false);
        assert.ok(state.view.sections.some((s) => s.title === "Due today"));
      }
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

// Fault: briefDue("", now) threw RangeError because an empty last-sent value became an invalid Date.
test("briefDue treats an empty or unreadable last-sent value as never sent", () => {
  const morning = new Date("2026-12-24T07:00:00.000Z");
  const early = new Date("2026-12-24T06:59:00.000Z");
  assert.equal(briefDue("", morning), true);
  assert.equal(briefDue("   ", morning), true);
  assert.equal(briefDue("not a date", morning), true);
  assert.equal(briefDue("", early), false);
  assert.equal(briefDue(null, new Date("not a date")), false);
  assert.equal(briefDue("2026-12-23T07:00:00.000Z", morning), true);
  assert.equal(briefDue("2026-12-24T07:00:00.000Z", morning), false);
});

test("a model reply is trimmed to one plain line before it becomes the headline", async () => {
  await withRecord(async (ctx) => {
    seedWeek(ctx);
    ctx.at(BRIEF_HOUR);
    const state: MorningBriefState = newMorningBriefState();
    const { notices, push } = pushSink();
    const noisy = async (): Promise<string> => "  <b>Two things</b> need **you**\n  this morning  ";
    const run = await runMorningBrief({
      db: ctx.server.store.db,
      now: ctx.now,
      model: noisy,
      push,
      state,
    });
    assert.ok(run.brief);
    assert.equal(run.usedModel, true);
    assert.equal(run.brief.headline, "Two things need you this morning");
    assertNoPrivateWords(run.brief);
    assertNoPrivateWords(notices[0]);
    assert.equal(notices.length, 1);
  });
});
