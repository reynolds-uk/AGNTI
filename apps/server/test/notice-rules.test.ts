import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { SettingsStore } from "../src/settings/store.ts";
import {
  gateNotice,
  inQuietHours,
  noticeDecision,
  noticeSettingEnabled,
  parseQuietHours,
  quietHoursEnd,
  quietHoursSetting,
} from "../src/notify/notice-rules.ts";
import type { NoticeKind } from "../src/notify/notice-rules.ts";
import { pushNotice } from "../src/notify/push.ts";
import { sendBriefPush } from "../src/notify/brief-push.ts";

const PUSH_URL = "https://push.example/Abc_123-xyz";
const PUSH_BODY = "Open AGNTI to see it.";

function noticeDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE settings (name TEXT PRIMARY KEY, value TEXT NOT NULL, changed_at TEXT NOT NULL);
    CREATE TABLE jobs (id TEXT PRIMARY KEY, status TEXT NOT NULL);
    CREATE TABLE approvals (id TEXT PRIMARY KEY, state TEXT NOT NULL, expires_at TEXT NOT NULL, job_id TEXT);
  `);
  return db;
}

function standInPush() {
  const calls: Array<{ url: string; title: string | null; body: string; method: string }> = [];
  const fetchFn: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const headers = new Headers(init?.headers);
    calls.push({
      url,
      title: headers.get("title"),
      body: typeof init?.body === "string" ? init.body : "",
      method: init?.method ?? "GET",
    });
    return new Response("", { status: 200 });
  };
  return { calls, fetchFn };
}

const quietInput = (value: string) => ({
  db: undefined,
  env: { AGNTI_NOTICE_QUIET_HOURS: value },
});

test("quiet hours cover both overnight choices across midnight and end on the hour", () => {
  assert.equal(parseQuietHours("none"), null);
  assert.equal(parseQuietHours(""), null);
  assert.equal(parseQuietHours("22:00 to 07:00")?.startMinutes, 22 * 60);

  const late = parseQuietHours("22:00-07:00");
  assert.ok(late);
  assert.equal(inQuietHours(late, new Date(2026, 11, 24, 21, 59)), false);
  assert.equal(inQuietHours(late, new Date(2026, 11, 24, 22, 0)), true);
  assert.equal(inQuietHours(late, new Date(2026, 11, 24, 23, 59)), true);
  assert.equal(inQuietHours(late, new Date(2026, 11, 25, 0, 0)), true);
  assert.equal(inQuietHours(late, new Date(2026, 11, 25, 6, 59)), true);
  assert.equal(inQuietHours(late, new Date(2026, 11, 25, 7, 0)), false);

  const early = parseQuietHours("20:00-08:00");
  assert.ok(early);
  assert.equal(inQuietHours(early, new Date(2026, 11, 24, 19, 59)), false);
  assert.equal(inQuietHours(early, new Date(2026, 11, 24, 20, 0)), true);
  assert.equal(inQuietHours(early, new Date(2026, 11, 25, 0, 0)), true);
  assert.equal(inQuietHours(early, new Date(2026, 11, 25, 7, 59)), true);
  assert.equal(inQuietHours(early, new Date(2026, 11, 25, 8, 0)), false);

  const beforeMidnight = quietHoursEnd(late, new Date(2026, 11, 24, 23, 30));
  assert.equal(beforeMidnight.getDate(), 25);
  assert.equal(beforeMidnight.getHours(), 7);
  assert.equal(beforeMidnight.getMinutes(), 0);
  const afterMidnight = quietHoursEnd(late, new Date(2026, 11, 25, 1, 15));
  assert.equal(afterMidnight.getDate(), 25);
  assert.equal(afterMidnight.getHours(), 7);

  assert.equal(noticeDecision("brief", new Date(2026, 11, 24, 23, 30), quietInput("22:00-07:00")).action, "skip");
  assert.equal(noticeDecision("brief", new Date(2026, 11, 25, 7, 0), quietInput("22:00-07:00")).action, "send");
});

test("each notice switch is on by default and turns off only its own kinds", () => {
  const db = noticeDb();
  try {
    const settings = new SettingsStore(db, () => "2026-12-25T12:00:00.000Z");
    for (const kind of ["approval", "job-finished", "job-failed", "brief", "factory-idle", "factory-needs-you"] as NoticeKind[]) {
      assert.equal(noticeSettingEnabled(kind, { db, env: {} }), true, kind);
    }
    assert.equal(quietHoursSetting({ db, env: {} }), null);

    settings.set("AGNTI_NOTICE_APPROVAL", "false");
    assert.equal(noticeSettingEnabled("approval", { db, env: {} }), false);
    assert.equal(noticeSettingEnabled("job-finished", { db, env: {} }), true);
    assert.equal(noticeDecision("approval", new Date(2026, 11, 25, 12, 0), { db, env: {} }).action, "skip");

    settings.set("AGNTI_NOTICE_JOB_FINISHED", "false");
    assert.equal(noticeSettingEnabled("job-finished", { db, env: {} }), false);
    assert.equal(noticeSettingEnabled("job-failed", { db, env: {} }), false);
    assert.equal(noticeSettingEnabled("brief", { db, env: {} }), true);

    settings.set("AGNTI_NOTICE_BRIEF", "0");
    assert.equal(noticeSettingEnabled("brief", { db, env: {} }), false);
    assert.equal(noticeSettingEnabled("approval", { db, env: {} }), false);

    settings.set("AGNTI_NOTICE_QUIET_HOURS", "20:00-08:00");
    const quiet = quietHoursSetting({ db, env: {} });
    assert.ok(quiet);
    assert.equal(quiet.startMinutes, 20 * 60);
    assert.equal(quiet.endMinutes, 8 * 60);
  } finally {
    db.close();
  }
});

test("a switched-off notice is not sent and logs one line with its kind, never its words", async () => {
  const cases = [
    ["approval", "AGNTI_NOTICE_APPROVAL"],
    ["job-finished", "AGNTI_NOTICE_JOB_FINISHED"],
    ["job-failed", "AGNTI_NOTICE_JOB_FINISHED"],
    ["brief", "AGNTI_NOTICE_BRIEF"],
    ["factory-idle", "AGNTI_NOTICE_FACTORY"],
    ["factory-needs-you", "AGNTI_NOTICE_FACTORY"],
  ] as const;
  for (const [kind, setting] of cases) {
    const db = noticeDb();
    try {
      new SettingsStore(db).set(setting, "false");
      const logs: string[] = [];
      const push = standInPush();
      const sent = await pushNotice(
        { url: PUSH_URL },
        kind,
        push.fetchFn,
        {
          db,
          env: {},
          now: new Date(2026, 11, 25, 12, 0),
          log: (line) => logs.push(line),
        },
      );
      assert.equal(sent, false, kind);
      assert.equal(push.calls.length, 0, kind);
      assert.equal(logs.length, 1, kind);
      assert.match(logs[0], new RegExp(kind));
      assert.equal(logs[0].includes("A spend needs your yes"), false);
      assert.equal(logs[0].includes("A job finished"), false);
      assert.equal(logs[0].includes("Your morning brief"), false);
      assert.equal(logs[0].includes(PUSH_BODY), false);
    } finally {
      db.close();
    }
  }

  const db = noticeDb();
  try {
    new SettingsStore(db).set("AGNTI_NOTICE_APPROVAL", "false");
    const push = standInPush();
    const logs: string[] = [];
    const sent = await pushNotice({ url: PUSH_URL }, "job-finished", push.fetchFn, {
      db,
      env: {},
      now: new Date(2026, 11, 25, 12, 0),
      log: (line) => logs.push(line),
    });
    assert.equal(sent, true);
    assert.equal(push.calls.length, 1);
    assert.equal(push.calls[0].title, "A job finished");
    assert.deepEqual(logs, []);
  } finally {
    db.close();
  }
});

test("quiet hours across midnight skip job notices and send a held approval when they end", async () => {
  const db = noticeDb();
  try {
    new SettingsStore(db).set("AGNTI_NOTICE_QUIET_HOURS", "22:00-07:00");
    db.prepare("INSERT INTO approvals (id, state, expires_at) VALUES (?, ?, ?)")
      .run("approval-waiting", "waiting", new Date(2026, 11, 26, 12, 0).toISOString());
    let clock = new Date(2026, 11, 24, 23, 30, 0);
    const now = () => new Date(clock.getTime());

    const logs: string[] = [];
    const push = standInPush();
    const jobSent = await pushNotice({ url: PUSH_URL }, "job-finished", push.fetchFn, {
      db,
      env: {},
      now,
      log: (line) => logs.push(line),
    });
    assert.equal(jobSent, false);
    assert.equal(push.calls.length, 0);
    assert.equal(logs.length, 1);
    assert.match(logs[0], /job-finished/);
    assert.equal(logs[0].includes("A job finished"), false);

    const briefLogs: string[] = [];
    let briefPushes = 0;
    const briefSent = await sendBriefPush(
      () => { briefPushes += 1; },
      { headline: "Good morning", sections: [{ title: "Due today", lines: ["Private garden note"] }] },
      { db, env: {}, now, log: (line) => briefLogs.push(line) },
    );
    assert.equal(briefSent, false);
    assert.equal(briefPushes, 0);
    assert.equal(briefLogs.length, 1);
    assert.match(briefLogs[0], /brief/);
    assert.equal(briefLogs[0].includes("Private garden note"), false);
    assert.equal(briefLogs[0].includes("Your morning brief"), false);

    const approvalLogs: string[] = [];
    const approvalCalls = standInPush();
    const scheduled: Array<{ run: () => void | Promise<void>; delayMs: number; at: Date }> = [];
    const held = await pushNotice({ url: PUSH_URL }, "approval", approvalCalls.fetchFn, {
      db,
      env: {},
      now,
      log: (line) => approvalLogs.push(line),
      schedule: (run, delayMs, at) => {
        scheduled.push({ run, delayMs, at });
      },
    });
    assert.equal(held, false);
    assert.equal(approvalCalls.calls.length, 0);
    assert.equal(approvalLogs.length, 1);
    assert.match(approvalLogs[0], /approval/);
    assert.equal(approvalLogs[0].includes("A spend needs your yes"), false);
    assert.equal(scheduled.length, 1);
    assert.equal(scheduled[0].delayMs, (7 * 60 + 30) * 60_000);
    assert.equal(scheduled[0].at.getDate(), 25);
    assert.equal(scheduled[0].at.getHours(), 7);

    clock = new Date(2026, 11, 25, 7, 0, 0);
    await scheduled[0].run();
    assert.equal(approvalCalls.calls.length, 1);
    assert.equal(approvalCalls.calls[0].title, "A spend needs your yes");
    assert.equal(approvalCalls.calls[0].body, PUSH_BODY);
    assert.equal(approvalLogs.length, 1);
  } finally {
    db.close();
  }
});

test("an approval answered during quiet hours gets no notice when quiet hours end", async () => {
  const db = noticeDb();
  try {
    new SettingsStore(db).set("AGNTI_NOTICE_QUIET_HOURS", "20:00-08:00");
    const expires = new Date(2026, 11, 26, 12, 0).toISOString();
    db.prepare("INSERT INTO approvals (id, state, expires_at) VALUES (?, ?, ?)")
      .run("approval-answered", "waiting", expires);
    let clock = new Date(2026, 11, 24, 23, 0, 0);
    const logs: string[] = [];
    const push = standInPush();
    const scheduled: Array<() => void | Promise<void>> = [];
    const held = await pushNotice({ url: PUSH_URL }, "approval", push.fetchFn, {
      db,
      env: {},
      now: () => new Date(clock.getTime()),
      log: (line) => logs.push(line),
      schedule: (run) => { scheduled.push(run); },
    });
    assert.equal(held, false);
    assert.equal(scheduled.length, 1);
    db.prepare("UPDATE approvals SET state = 'approved' WHERE id = ?").run("approval-answered");

    clock = new Date(2026, 11, 25, 8, 0, 0);
    await scheduled[0]();
    assert.equal(push.calls.length, 0);
    assert.equal(logs.length, 1);
    for (const line of logs) {
      assert.match(line, /approval/);
      assert.equal(line.includes("A spend needs your yes"), false);
      assert.equal(line.includes(PUSH_BODY), false);
    }
  } finally {
    db.close();
  }
});

test("the brief sender asks its switch and quiet hours first, then sends when allowed", async () => {
  const db = noticeDb();
  try {
    const settings = new SettingsStore(db);
    const brief = {
      headline: "Good morning",
      sections: [{ title: "Due today", lines: ["Private garden note"] }],
    };
    let sent = 0;
    let last = { title: "", body: "" };
    const push = (notice: { title: string; body: string }) => {
      sent += 1;
      last = notice;
    };
    const logs: string[] = [];
    settings.set("AGNTI_NOTICE_BRIEF", "false");
    let clock = new Date(2026, 11, 25, 12, 0, 0);
    assert.equal(await sendBriefPush(push, brief, {
      db,
      env: {},
      now: () => new Date(clock.getTime()),
      log: (line) => logs.push(line),
    }), false);
    assert.equal(sent, 0);
    assert.equal(logs.length, 1);
    assert.match(logs[0], /brief/);

    settings.set("AGNTI_NOTICE_BRIEF", "true");
    settings.set("AGNTI_NOTICE_QUIET_HOURS", "20:00-08:00");
    clock = new Date(2026, 11, 24, 20, 0, 0);
    assert.equal(await sendBriefPush(push, brief, {
      db,
      env: {},
      now: () => new Date(clock.getTime()),
      log: (line) => logs.push(line),
    }), false);
    assert.equal(sent, 0);

    clock = new Date(2026, 11, 25, 8, 0, 0);
    assert.equal(await sendBriefPush(push, brief, {
      db,
      env: {},
      now: () => new Date(clock.getTime()),
      log: (line) => logs.push(line),
    }), true);
    assert.equal(sent, 1);
    assert.equal(last.title, "Your morning brief");
    assert.equal(last.body, "1 due today");
    assert.equal(JSON.stringify(last).includes("Private garden note"), false);
  } finally {
    db.close();
  }
});

test("gateNotice sends at once when allowed and returns the sender's answer", async () => {
  const db = noticeDb();
  try {
    let calls = 0;
    const result = await gateNotice("brief", {
      db,
      env: {},
      now: new Date(2026, 11, 25, 12, 0),
      log: () => { throw new Error("no log on a sent notice"); },
    }, async () => {
      calls += 1;
      return false;
    });
    assert.equal(result, false);
    assert.equal(calls, 1);
  } finally {
    db.close();
  }
});
