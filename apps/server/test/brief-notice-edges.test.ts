// T83-08: edges of the morning brief's notice and the machine's clock. Every time is set
// by the test; nothing here reads today's date or the time of day.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  BRIEF_NOTICE_HOUR,
  BRIEF_NOTICE_UNTIL_HOUR,
  briefNoticeDay,
  briefNoticeDue,
  briefNoticeStart,
  briefNoticeStep,
} from "../src/brief/brief-notice.ts";
import { startServer } from "../src/index.ts";

/** A wall-clock time on this machine's own clock, whatever its zone. */
const at = (year: number, month: number, day: number, hour: number, minute = 0, second = 0) =>
  new Date(year, month - 1, day, hour, minute, second);

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const ENV_KEYS = ["AGNTI_NOTICE_BRIEF", "AGNTI_NOTICE_QUIET_HOURS", "AGNTI_NOTICE_APPROVAL", "AGNTI_PUSH_URL"];

function withEnv(): () => void {
  const saved = new Map<string, string | undefined>();
  for (const key of ENV_KEYS) { saved.set(key, process.env[key]); delete process.env[key]; }
  return () => { for (const [key, value] of saved) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } };
}

type T = { after: (fn: () => void | Promise<void>) => void };

async function start(t: T, first: Date) {
  const restore = withEnv();
  const clock = { at: first };
  const sent: { what: string; open: string | undefined }[] = [];
  const line = { up: true };
  const root = mkdtempSync(join(tmpdir(), "agnti-brief-edges-"));
  const data = join(root, "data");
  const server = await startServer({
    dataDir: data,
    port: 0,
    now: () => clock.at.toISOString(),
    push: { send: (what: string, open?: string) => { sent.push({ what, open }); return Promise.resolve(line.up); } },
  });
  t.after(async () => { await server.close(); restore(); rmSync(root, { recursive: true, force: true }); });
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const response = await fetch(`${server.url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code }) });
  assert.equal(response.status, 200);
  await response.text();
  const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0];
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`${server.url}${path}`, {
      method,
      headers: { ...H, cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await r.text();
    let parsed: any = null;
    try { parsed = JSON.parse(text); } catch { parsed = null; }
    return { status: r.status, body: parsed };
  };
  /** Gives the brief one line: a job that waits for a yes. */
  const needYes = async () => {
    const r = await call("POST", "/api/jobs", {
      title: "Order the tiles", lane: "research", ask: "Find the price of the grey tiles.", budgetPence: 500,
    });
    assert.equal(r.status, 201);
    const brief = await call("GET", "/api/brief");
    assert.equal(brief.status, 200);
    assert.equal(JSON.stringify(brief.body).includes("Order the tiles"), true, "the brief has a line");
  };
  const briefs = () => sent.filter((notice) => notice.what === "brief");
  return { server, clock, sent, line, briefs, call, needYes };
}

test("one second before and at each edge of the morning", () => {
  assert.equal(BRIEF_NOTICE_HOUR, 7);
  assert.equal(BRIEF_NOTICE_UNTIL_HOUR, 12);
  const before = at(2027, 3, 4, 6, 59, 59);
  const from = at(2027, 3, 4, 7, 0, 0);
  const last = at(2027, 3, 4, 11, 59, 59);
  const until = at(2027, 3, 4, 12, 0, 0);
  for (const time of [before, from, last, until]) assert.equal(briefNoticeDay(time), "2027-03-04");
  assert.deepEqual([before, from, last, until].map((time) => briefNoticeDue(null, time)), [false, true, true, false]);
  const step = (time: Date) => briefNoticeStep({ sentDay: null, at: time, gate: "send", hasLines: true });
  assert.deepEqual([before, from, last, until].map(step), [
    { action: "none" },
    { action: "send", day: "2027-03-04" },
    { action: "send", day: "2027-03-04" },
    { action: "none" },
  ]);
});

test("a start before the hour, at the hour, late in the morning and after the last hour", () => {
  assert.equal(briefNoticeStart(at(2027, 3, 4, 6, 59, 59)), null);
  assert.equal(briefNoticeStart(at(2027, 3, 4, 7, 0, 0)), "2027-03-04");
  assert.equal(briefNoticeStart(at(2027, 3, 4, 11, 30, 0)), "2027-03-04");
  assert.equal(briefNoticeStart(at(2027, 3, 4, 12, 0, 0)), "2027-03-04");
  assert.equal(briefNoticeStart(at(2027, 3, 4, 23, 59, 59)), "2027-03-04");
});

test("a server started before the hour sends once, and ticks at the hour and the last minute", async (t) => {
  const { server, clock, briefs, needYes } = await start(t, at(2027, 3, 4, 6, 30));
  await needYes();
  assert.equal(server.briefTick(), false, "one second before seven");
  clock.at = at(2027, 3, 4, 6, 59, 59);
  assert.equal(server.briefTick(), false);
  clock.at = at(2027, 3, 4, 7, 0, 0);
  assert.equal(server.briefTick(), true);
  assert.equal(server.briefTick(), false, "the same day is not sent twice");
  clock.at = at(2027, 3, 4, 11, 59, 59);
  assert.equal(server.briefTick(), false);
  clock.at = at(2027, 3, 4, 12, 0, 0);
  assert.equal(server.briefTick(), false);
  assert.equal(briefs().length, 1);
});

test("a brief's notice that did not arrive is tried again at the next minute, until it does", async (t) => {
  const { server, clock, line, briefs, needYes } = await start(t, at(2027, 3, 4, 6, 30));
  await needYes();
  line.up = false;
  for (const minute of [0, 1]) {
    clock.at = at(2027, 3, 4, 7, minute);
    assert.equal(server.briefTick(), true);
    await new Promise((done) => setImmediate(done));
  }
  line.up = true;
  clock.at = at(2027, 3, 4, 7, 2);
  assert.equal(server.briefTick(), true);
  await new Promise((done) => setImmediate(done));
  clock.at = at(2027, 3, 4, 7, 3);
  assert.equal(server.briefTick(), false);
  assert.equal(briefs().length, 3);
});

test("a server started at seven, late in the morning or after noon never sends that day", async (t) => {
  for (const first of [at(2027, 3, 4, 7, 0), at(2027, 3, 4, 11, 30), at(2027, 3, 4, 12, 30)]) {
    const { server, clock, briefs, needYes } = await start(t, first);
    await needYes();
    for (const hour of [7, 8, 11, 12]) {
      clock.at = at(2027, 3, 4, hour, 30);
      assert.equal(server.briefTick(), false, `${first.toISOString()} start, ${hour}:30`);
    }
    assert.deepEqual(briefs(), []);
    clock.at = at(2027, 3, 5, 6, 59);
    await needYes();
    clock.at = at(2027, 3, 5, 7, 0);
    assert.equal(server.briefTick(), true, "the next morning it is sent");
    assert.equal(briefs().length, 1);
  }
});

test("the 31st of December into the 1st of January: a new day is a new day once", async (t) => {
  assert.equal(briefNoticeDay(at(2026, 12, 31, 7, 0)), "2026-12-31");
  assert.equal(briefNoticeDay(at(2027, 1, 1, 7, 0)), "2027-01-01");
  let sentDay: string | null = null;
  const steps = [at(2026, 12, 31, 7, 0), at(2026, 12, 31, 7, 1), at(2027, 1, 1, 7, 0), at(2027, 1, 1, 9, 0)].map((time) => {
    const step = briefNoticeStep({ sentDay, at: time, gate: "send", hasLines: true });
    if (step.action !== "none") sentDay = step.day;
    return step;
  });
  assert.deepEqual(steps, [
    { action: "send", day: "2026-12-31" },
    { action: "none" },
    { action: "send", day: "2027-01-01" },
    { action: "none" },
  ]);
  const { server, clock, briefs, needYes } = await start(t, at(2026, 12, 31, 6, 30));
  await needYes();
  clock.at = at(2026, 12, 31, 7, 0);
  assert.equal(server.briefTick(), true);
  assert.equal(server.briefTick(), false);
  clock.at = at(2027, 1, 1, 6, 59);
  await needYes();
  clock.at = at(2027, 1, 1, 7, 0);
  assert.equal(server.briefTick(), true);
  assert.equal(server.briefTick(), false);
  assert.equal(briefs().length, 2);
});

test("the 28th of February into the 1st of March 2027 and into the 29th in 2028", () => {
  const pairs = [
    [at(2027, 2, 28, 7, 0), "2027-02-28", at(2027, 3, 1, 7, 0), "2027-03-01"],
    [at(2028, 2, 28, 7, 0), "2028-02-28", at(2028, 2, 29, 7, 0), "2028-02-29"],
  ] as const;
  for (const [first, firstDay, next, nextDay] of pairs) {
    assert.equal(briefNoticeDay(first), firstDay);
    assert.equal(briefNoticeDay(next), nextDay);
    assert.deepEqual(briefNoticeStep({ sentDay: null, at: first, gate: "send", hasLines: true }), { action: "send", day: firstDay });
    assert.deepEqual(briefNoticeStep({ sentDay: firstDay, at: first, gate: "send", hasLines: true }), { action: "none" });
    assert.equal(briefNoticeDue(firstDay, next), true, "yesterday does not stop a new day");
    assert.deepEqual(briefNoticeStep({ sentDay: firstDay, at: next, gate: "send", hasLines: true }), { action: "send", day: nextDay });
    assert.deepEqual(briefNoticeStep({ sentDay: nextDay, at: next, gate: "send", hasLines: true }), { action: "none" });
  }
});

test("a clock that goes backwards a day after the notice was sent sends again for the earlier day", async (t) => {
  // The code remembers only the last day dealt with, so a backwards clock makes that day due again.
  const earlier = at(2027, 3, 4, 7, 30);
  assert.deepEqual(
    briefNoticeStep({ sentDay: "2027-03-05", at: earlier, gate: "send", hasLines: true }),
    { action: "send", day: "2027-03-04" },
  );
  assert.deepEqual(
    briefNoticeStep({ sentDay: "2027-03-04", at: earlier, gate: "send", hasLines: true }),
    { action: "none" },
  );
  const { server, clock, briefs, needYes } = await start(t, at(2027, 3, 5, 6, 30));
  await needYes();
  clock.at = at(2027, 3, 5, 7, 0);
  assert.equal(server.briefTick(), true);
  clock.at = earlier;
  assert.equal(server.briefTick(), true, "the earlier day is treated as new");
  assert.equal(server.briefTick(), false);
  assert.equal(briefs().length, 2);
});

test("the gate saying wait all morning sends nothing at 11:59 or at 12:00", () => {
  const step = (time: Date, gate: "wait" | "send") =>
    briefNoticeStep({ sentDay: null, at: time, gate, hasLines: true });
  for (let hour = 7; hour < 12; hour++) {
    for (const minute of [0, 30, 59]) {
      const time = at(2027, 3, 4, hour, minute, 59);
      assert.deepEqual(step(time, "wait"), { action: "none" }, time.toISOString());
    }
  }
  assert.deepEqual(step(at(2027, 3, 4, 11, 59, 59), "wait"), { action: "none" });
  assert.deepEqual(step(at(2027, 3, 4, 12, 0, 0), "wait"), { action: "none" });
  assert.deepEqual(step(at(2027, 3, 4, 11, 59, 59), "send"), { action: "send", day: "2027-03-04" });
  assert.deepEqual(step(at(2027, 3, 4, 12, 0, 0), "send"), { action: "none" });
});

test("a brief with no lines marks the day as dealt with; a line arriving later sends nothing", async (t) => {
  const empty = briefNoticeStep({ sentDay: null, at: at(2027, 3, 4, 7, 0), gate: "send", hasLines: false });
  assert.deepEqual(empty, { action: "skip", day: "2027-03-04" });
  assert.deepEqual(
    briefNoticeStep({ sentDay: "2027-03-04", at: at(2027, 3, 4, 7, 30), gate: "send", hasLines: true }),
    { action: "none" },
  );
  const { server, clock, briefs, needYes } = await start(t, at(2027, 3, 4, 6, 30));
  clock.at = at(2027, 3, 4, 7, 0);
  assert.equal(server.briefTick(), false, "nothing in the brief");
  await needYes();
  clock.at = at(2027, 3, 4, 7, 30);
  assert.equal(server.briefTick(), false);
  clock.at = at(2027, 3, 4, 11, 59);
  assert.equal(server.briefTick(), false);
  assert.deepEqual(briefs(), []);
  clock.at = at(2027, 3, 5, 6, 59);
  await needYes();
  clock.at = at(2027, 3, 5, 7, 0);
  assert.equal(server.briefTick(), true, "the next morning it is announced");
});

test("atHour 0 and 23, and an untilHour at or before atHour, never send twice or throw", () => {
  const settings = [[0, 12], [23, 12], [0, 0], [9, 9], [9, 8], [12, 7], [23, 0]] as const;
  for (const [atHour, untilHour] of settings) {
    const day = "2027-03-04";
    let sentDay: string | null = briefNoticeStart(at(2027, 3, 4, 0, 0), atHour);
    const startedDealtWith = sentDay === day;
    let sends = 0;
    for (let hour = 0; hour < 24; hour++) {
      for (const minute of [0, 30]) {
        const time = at(2027, 3, 4, hour, minute);
        const expectedDue = sentDay !== day && hour >= atHour && hour < untilHour;
        assert.equal(briefNoticeDue(sentDay, time, atHour, untilHour), expectedDue,
          `due at ${hour}:${minute} for ${atHour}-${untilHour}`);
        const step = briefNoticeStep({ sentDay, at: time, gate: "send", hasLines: true, atHour, untilHour });
        assert.deepEqual(step, expectedDue ? { action: "send", day } : { action: "none" });
        if (step.action === "send") { sends++; sentDay = step.day; }
      }
    }
    assert.equal(sends <= 1, true, `at most one notice for ${atHour}-${untilHour}`);
    assert.equal(sends, !startedDealtWith && atHour < untilHour ? 1 : 0, `notice count for ${atHour}-${untilHour}`);
  }
});

type ZoneResult = {
  day: string;
  before: boolean;
  from: boolean;
  last: boolean;
  after: boolean;
  start: string | null;
  step: { action: string; day?: string };
  oddHour: number;
  oddDay: string | null;
};

/** The child imports the source by its full file address, under its own zone. */
function zoneProbe(tz: string, specs: [number, number, number][]): ZoneResult[] {
  const mod = new URL("../src/brief/brief-notice.ts", import.meta.url).href;
  const code = `
    import { briefNoticeDay, briefNoticeDue, briefNoticeStart, briefNoticeStep } from ${JSON.stringify(mod)};
    const out = [];
    for (const [y, m, d] of ${JSON.stringify(specs)}) {
      const before = new Date(y, m - 1, d, 6, 59, 59);
      const from = new Date(y, m - 1, d, 7, 0, 0);
      const last = new Date(y, m - 1, d, 11, 59, 59);
      const after = new Date(y, m - 1, d, 12, 0, 0);
      const odd = new Date(y, m - 1, d, 1, 30, 0);
      out.push({
        day: briefNoticeDay(from),
        before: briefNoticeDue(null, before),
        from: briefNoticeDue(null, from),
        last: briefNoticeDue(null, last),
        after: briefNoticeDue(null, after),
        start: briefNoticeStart(from),
        step: briefNoticeStep({ sentDay: null, at: from, gate: "send", hasLines: true }),
        oddHour: odd.getHours(),
        oddDay: briefNoticeDay(odd),
      });
    }
    process.stdout.write(JSON.stringify(out) + "\\n");
  `;
  const stdout = execFileSync(process.execPath, ["--input-type=module", "-e", code], {
    encoding: "utf8",
    env: { ...process.env, TZ: tz },
  });
  const lines = stdout.trim().split("\n");
  assert.equal(lines.length, 1, "one line of JSON from the child");
  return JSON.parse(lines[0]) as ZoneResult[];
}

function holdsMorning(result: ZoneResult, day: string) {
  assert.equal(result.day, day);
  assert.equal(result.before, false);
  assert.equal(result.from, true);
  assert.equal(result.last, true);
  assert.equal(result.after, false);
  assert.equal(result.start, day);
  assert.deepEqual(result.step, { action: "send", day });
  assert.equal(result.oddDay, day);
}

test("the clock-change days in Europe/London hold the same morning once", () => {
  const [spring, autumn] = zoneProbe("Europe/London", [[2027, 3, 28], [2027, 10, 31]]);
  holdsMorning(spring, "2027-03-28");
  holdsMorning(autumn, "2027-10-31");
  assert.equal(spring.oddHour, 2, "1:30 does not exist as the clocks go forward");
  assert.equal(autumn.oddHour, 1, "the first 1:30 as the clocks go back");
});

test("a half-hour zone and a plus-fourteen zone hold the same morning once on an ordinary day", () => {
  holdsMorning(zoneProbe("America/St_Johns", [[2027, 6, 10]])[0], "2027-06-10");
  holdsMorning(zoneProbe("Pacific/Kiritimati", [[2027, 6, 10]])[0], "2027-06-10");
});
