// T81-01: the morning brief's phone notice: once a morning, only when the brief has something
// in it, and nothing from the record in it. Every time here is set by the test.
import { test } from "node:test";
import assert from "node:assert/strict";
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

/** A time on this machine's own clock, whatever its zone. */
const at = (day: number, hour: number, minute = 0) => new Date(2031, 2, day, hour, minute, 0);
const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const ENV_KEYS = ["AGNTI_NOTICE_BRIEF", "AGNTI_NOTICE_QUIET_HOURS", "AGNTI_NOTICE_APPROVAL", "AGNTI_PUSH_URL"];

test("the hours are seven and noon", () => {
  assert.equal(BRIEF_NOTICE_HOUR, 7);
  assert.equal(BRIEF_NOTICE_UNTIL_HOUR, 12);
});

test("the day is the machine's own calendar day", () => {
  assert.equal(briefNoticeDay(at(4, 7)), "2031-03-04");
  assert.equal(briefNoticeDay(at(4, 23, 59)), "2031-03-04");
  assert.equal(briefNoticeDay(at(5, 0, 1)), "2031-03-05");
  assert.equal(briefNoticeDay(new Date(Number.NaN)), null);
  assert.equal(briefNoticeDay("2031-03-04" as unknown as Date), null);
});

test("it is due from seven until noon, once a day", () => {
  assert.equal(briefNoticeDue(null, at(4, 6, 59)), false);
  assert.equal(briefNoticeDue(null, at(4, 7, 0)), true);
  assert.equal(briefNoticeDue(null, at(4, 11, 59)), true);
  assert.equal(briefNoticeDue(null, at(4, 12, 0)), false);
  assert.equal(briefNoticeDue(null, at(4, 23, 30)), false);
  assert.equal(briefNoticeDue("2031-03-04", at(4, 8)), false);
  assert.equal(briefNoticeDue("2031-03-03", at(4, 8)), true);
  assert.equal(briefNoticeDue(null, new Date(Number.NaN)), false);
});

test("another hour can be set, and an hour that is not an hour falls back to seven", () => {
  assert.equal(briefNoticeDue(null, at(4, 8, 30), 9), false);
  assert.equal(briefNoticeDue(null, at(4, 9, 0), 9), true);
  for (const bad of [-1, 24, 7.5, Number.NaN, "8" as unknown as number]) {
    assert.equal(briefNoticeDue(null, at(4, 6, 59), bad), false, String(bad));
    assert.equal(briefNoticeDue(null, at(4, 7, 0), bad), true, String(bad));
  }
});

test("a brief with something in it is announced once, and the day is remembered", () => {
  const step = briefNoticeStep({ sentDay: null, at: at(4, 7, 1), gate: "send", hasLines: true });
  assert.deepEqual(step, { action: "send", day: "2031-03-04" });
  assert.deepEqual(
    briefNoticeStep({ sentDay: "2031-03-04", at: at(4, 7, 2), gate: "send", hasLines: true }),
    { action: "none" },
  );
  assert.deepEqual(
    briefNoticeStep({ sentDay: "2031-03-04", at: at(5, 7, 0), gate: "send", hasLines: true }),
    { action: "send", day: "2031-03-05" },
  );
});

test("an empty brief is not announced, and is not looked at again that day", () => {
  assert.deepEqual(
    briefNoticeStep({ sentDay: null, at: at(4, 7, 1), gate: "send", hasLines: false }),
    { action: "skip", day: "2031-03-04" },
  );
});

test("in quiet hours it waits; switched off it is dropped for the day", () => {
  assert.deepEqual(briefNoticeStep({ sentDay: null, at: at(4, 7, 1), gate: "wait", hasLines: true }), { action: "none" });
  assert.deepEqual(
    briefNoticeStep({ sentDay: null, at: at(4, 7, 31), gate: "send", hasLines: true }),
    { action: "send", day: "2031-03-04" },
  );
  assert.deepEqual(
    briefNoticeStep({ sentDay: null, at: at(4, 7, 1), gate: "drop", hasLines: true }),
    { action: "skip", day: "2031-03-04" },
  );
  assert.deepEqual(briefNoticeStep({ sentDay: null, at: at(4, 12, 0), gate: "send", hasLines: true }), { action: "none" });
});

test("a start during the morning counts today as dealt with; a start before seven does not", () => {
  assert.equal(briefNoticeStart(at(4, 6, 59)), null);
  assert.equal(briefNoticeStart(at(4, 7, 0)), "2031-03-04");
  assert.equal(briefNoticeStart(at(4, 15, 0)), "2031-03-04");
  assert.equal(briefNoticeStart(new Date(Number.NaN)), null);
  assert.equal(briefNoticeStart(at(4, 8, 0), 9), null);
});

function withEnv(): () => void {
  const saved = new Map<string, string | undefined>();
  for (const key of ENV_KEYS) { saved.set(key, process.env[key]); delete process.env[key]; }
  return () => { for (const [key, value] of saved) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } };
}

type T = { after: (fn: () => void | Promise<void>) => void };

async function start(t: T, first: Date, withPush = true) {
  const restore = withEnv();
  const clock = { at: first };
  const sent: { what: string; open: string | undefined }[] = [];
  const root = mkdtempSync(join(tmpdir(), "agnti-brief-notice-"));
  const data = join(root, "data");
  const server = await startServer({
    dataDir: data,
    port: 0,
    now: () => clock.at.toISOString(),
    ...(withPush ? { push: { send: (what: string, open?: string) => { sent.push({ what, open }); } } } : {}),
  });
  t.after(async () => { await server.close(); restore(); rmSync(root, { recursive: true, force: true }); });
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const response = await fetch(`${server.url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code }) });
  assert.equal(response.status, 200);
  await response.text();
  const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0];
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`${server.url}${path}`, { method, headers: { ...H, cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    let parsed: any = null;
    try { parsed = JSON.parse(text); } catch { parsed = null; }
    return { status: r.status, body: parsed };
  };
  /** Gives the brief one line: a job that waits for a yes. */
  const needYes = async () => {
    const r = await call("POST", "/api/jobs", { title: "Order the tiles", lane: "research", ask: "Find the price of the grey tiles.", budgetPence: 500 });
    assert.equal(r.status, 201);
    const brief = await call("GET", "/api/brief");
    assert.equal(brief.status, 200);
    assert.equal(JSON.stringify(brief.body).includes("Order the tiles"), true, "the brief has a line");
  };
  const briefs = () => sent.filter((notice) => notice.what === "brief");
  return { server, clock, sent, briefs, call, needYes };
}

test("the server sends the notice once at seven when the brief has something, and again the next morning", async (t) => {
  const { server, clock, briefs, needYes } = await start(t, at(4, 6, 30));
  await needYes();
  assert.equal(server.briefTick(), false, "before seven");
  clock.at = at(4, 7, 1);
  assert.equal(server.briefTick(), true);
  assert.equal(server.briefTick(), false);
  clock.at = at(4, 9, 0);
  assert.equal(server.briefTick(), false);
  clock.at = at(5, 6, 59);
  assert.equal(server.briefTick(), false);
  // Yesterday's ask has run out of time by now; a new one gives this morning's brief its line.
  await needYes();
  clock.at = at(5, 7, 0);
  assert.equal(server.briefTick(), true);
  assert.deepEqual(briefs(), [{ what: "brief", open: undefined }, { what: "brief", open: undefined }]);
});

test("the notice is a kind and nothing else: no title of a job, no count, no address", async (t) => {
  const { server, clock, briefs, needYes } = await start(t, at(4, 6, 30));
  await needYes();
  clock.at = at(4, 7, 5);
  assert.equal(server.briefTick(), true);
  assert.equal(JSON.stringify(briefs()), JSON.stringify([{ what: "brief" }]));
  assert.doesNotMatch(JSON.stringify(briefs()), /tiles|Order|\d/);
});

test("a promise that was done or moved away sends no notice, and one that was moved to this day does", async (t) => {
  const { server, clock, briefs, call } = await start(t, at(4, 6, 30));
  const promise = async (text: string): Promise<number> => (await call("POST", "/api/records", { kind: "commitment", text })).body.item.id;
  const done = await promise("Send the quote today"), moved = await promise("Ring the joiner today");
  assert.equal((await call("POST", `/api/records/${done}/done`)).status, 201);
  assert.equal((await call("POST", `/api/records/${moved}/due`, { when: "tomorrow" })).status, 201);
  clock.at = at(4, 7, 1);
  assert.equal(server.briefTick(), false);
  assert.deepEqual(briefs(), []);
  clock.at = at(5, 7, 1);
  assert.equal(server.briefTick(), true);
});

test("with nothing in the brief no notice is sent, and a line added later that morning does not send one", async (t) => {
  const { server, clock, briefs, needYes } = await start(t, at(4, 6, 30));
  clock.at = at(4, 7, 1);
  assert.equal(server.briefTick(), false);
  await needYes();
  clock.at = at(4, 7, 30);
  assert.equal(server.briefTick(), false);
  assert.deepEqual(briefs(), []);
  clock.at = at(5, 7, 0);
  assert.equal(server.briefTick(), true, "the next morning it is announced");
});

test("a server started during the morning does not send that day", async (t) => {
  const { server, clock, briefs, needYes } = await start(t, at(4, 8, 0));
  await needYes();
  assert.equal(server.briefTick(), false);
  clock.at = at(4, 11, 0);
  assert.equal(server.briefTick(), false);
  clock.at = at(5, 7, 2);
  assert.equal(server.briefTick(), true);
  assert.equal(briefs().length, 1);
});

test("in quiet hours it waits and goes out when they end; after noon it is not sent", async (t) => {
  const { server, clock, briefs, needYes, call } = await start(t, at(4, 6, 30));
  await needYes();
  const quiet = await call("PUT", "/api/system/settings/AGNTI_NOTICE_QUIET_HOURS", { value: "20:00-08:00" });
  assert.equal(quiet.status, 200);
  clock.at = at(4, 7, 5);
  assert.equal(server.briefTick(), false);
  clock.at = at(4, 7, 59);
  assert.equal(server.briefTick(), false);
  clock.at = at(4, 8, 1);
  assert.equal(server.briefTick(), true);
  assert.equal(briefs().length, 1);

  // The next day nothing looks until after noon: by then it is no longer morning.
  clock.at = at(5, 6, 59);
  await needYes();
  clock.at = at(5, 12, 5);
  assert.equal(server.briefTick(), false);
  clock.at = at(5, 18, 0);
  assert.equal(server.briefTick(), false);
  assert.equal(briefs().length, 1);
});

test("switched off in Settings, or with no phone notices set up, nothing is sent", async (t) => {
  const off = await start(t, at(4, 6, 30));
  await off.needYes();
  const put = await off.call("PUT", "/api/system/settings/AGNTI_NOTICE_BRIEF", { value: "false" });
  assert.equal(put.status, 200);
  off.clock.at = at(4, 7, 5);
  assert.equal(off.server.briefTick(), false);
  assert.deepEqual(off.briefs(), []);

  const none = await start(t, at(4, 6, 30), false);
  await none.needYes();
  none.clock.at = at(4, 7, 5);
  assert.equal(none.server.briefTick(), false);
  assert.deepEqual(none.sent, []);
});
