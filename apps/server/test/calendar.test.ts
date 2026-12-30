import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/http/server.ts";
import { RecordStore } from "../src/record/record.ts";
import { answerTurn, createChatState, keptFor } from "../src/chat/route.ts";
import { wholePicture } from "../src/chat/whole-picture.ts";
import { buildMessages } from "../src/chat/prompt.ts";
import { briefFor, saveBrief } from "../src/brief/project-brief.ts";
import type { Answerer } from "../src/ais/answerer.ts";
import { fetchCalendar, isNear, isOutside, readAddress } from "../src/calendar/fetch.ts";
import type { Net } from "../src/calendar/fetch.ts";
import { daysOf, together } from "../src/calendar/days.ts";
import { readCalendar } from "../src/calendar/ical.ts";
import { CalendarReader, stretchFor } from "../src/calendar/reader.ts";
import { CalendarStore, EMPTY_STATE } from "../src/calendar/store.ts";
import type { CalendarState } from "../src/calendar/store.ts";
import { toldTo } from "../src/calendar/told.ts";
import { ADDRESSES, BOARD, HIDDEN, HOME, PUBLIC_IP, WAYS_IN, WORK, calendarOf, ics, net } from "./adapters/calendar-kit.ts";

process.env.TZ = "Europe/London";
const HOSTS = { work: new URL(ADDRESSES.work).host, board: new URL(ADDRESSES.board).host, home: new URL(ADDRESSES.home.replace("webcal", "https")).host };
const folder = (): { dir: string; done: () => void } => { const dir = mkdtempSync(join(tmpdir(), "agnti-calendar-")); return { dir, done: () => rmSync(dir, { recursive: true, force: true }) }; };
const everything = (dir: string): string => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && !f.name.endsWith(".address")).map((f) => readFileSync(join(f.parentPath, f.name), "latin1")).join("\n");

async function kit(at: Parameters<typeof net>[0], ips: Record<string, string[]> = {}) {
  const { dir, done } = folder();
  const box = { now: "2026-12-29T09:35:00.000Z", at };
  const calendarNet = net(new Proxy({}, { get: (_, host: string) => box.at[host] }) as typeof at, ips);
  const start = () => startServer({ dataDir: join(dir, "data"), port: 0, now: () => box.now, calendarNet, aiEnv: {}, scheduleEveryMs: 3_600_000 });
  let s = await start();
  const code = readFileSync(join(dir, "data", "sign-in-code.txt"), "utf8").trim();
  let cookie = "";
  const call = async (method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> => {
    const r = await fetch(s.url + path, { method, headers: { "Content-Type": "application/json", "X-AGNTI": "1", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    cookie = r.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    return { status: r.status, body: await r.json() };
  };
  await call("POST", "/api/session", { code });
  const add = async (address: string, name = ""): Promise<string> => { const r = await call("POST", "/api/calendars", { address, name }); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.made; };
  return { box, dir: join(dir, "data"), net: calendarNet, call, add, again: async () => { await s.close(); s = await start(); }, close: async () => { await s.close(); done(); } };
}

test("a calendar is added by its secret address, which is kept to itself and never comes out again", async () => {
  const lines: string[] = [];
  const say = { log: console.log, error: console.error };
  console.log = console.error = (...a: unknown[]) => { lines.push(a.join(" ")); };
  const k = await kit({ [HOSTS.work]: () => ics(WORK), [HOSTS.home]: () => ics(HOME) });
  try {
    const first = await k.call("GET", "/api/calendars");
    assert.deepEqual([first.body.calendars, first.body.damaged, first.body.where.length, first.body.allowed], [[], false, 3, []]);
    const id = await k.add(ADDRESSES.work, "");
    await k.add(ADDRESSES.home, "Home and family");
    const all = await k.call("GET", "/api/calendars");
    assert.deepEqual(all.body.calendars.map((c: any) => [c.name, c.host, c.shared, c.problem, c.readAt]), [["Work", HOSTS.work, false, null, k.box.now], ["Home and family", HOSTS.home, false, null, k.box.now]], "one without a name takes its own");
    for (const [method, path, body] of [["GET", "/api/calendars"], ["GET", "/api/calendar?days=14"], ["POST", `/api/calendars/${id}/read`, {}], ["POST", "/api/calendars", { address: ADDRESSES.work }], ["PUT", `/api/calendars/${id}`, { name: "Mine" }]] as const) {
      const r = await k.call(method, path, body);
      assert.doesNotMatch(JSON.stringify(r.body), new RegExp(HIDDEN), `${method} ${path}`);
    }
    assert.match((await k.call("POST", "/api/calendars", { address: ADDRESSES.work })).body.error, /here already, as Mine/);
    assert.doesNotMatch(everything(k.dir), new RegExp(HIDDEN), "it is in its own file and in no other, the record and its log among them");
    for (const f of readdirSync(join(k.dir, "calendars"))) assert.equal(statSync(join(k.dir, "calendars", f)).mode & 0o077, 0, f);
    assert.equal(statSync(join(k.dir, "calendars")).mode & 0o077, 0);
    await k.call("DELETE", `/api/calendars/${id}`, {});
    assert.deepEqual(readdirSync(join(k.dir, "calendars")).filter((f) => f.includes(id)), [], "nothing of one that was taken away is left");
    k.box.at = {};
    await k.call("POST", `/api/calendars/${all.body.calendars[1].id}/read`, {});
    assert.doesNotMatch(lines.join("\n"), new RegExp(HIDDEN));
  } finally { Object.assign(console, say); await k.close(); }
});

test("today, day by day: what is on, each event once, and the way in", async () => {
  const k = await kit({ [HOSTS.work]: () => ics(WORK), [HOSTS.board]: () => ics(BOARD), [HOSTS.home]: () => ics(HOME) });
  try {
    const none = await k.call("GET", "/api/calendar");
    assert.deepEqual([none.body.calendars, none.body.days.map((d: any) => d.events)], [[], [[], []]]);
    await k.add(ADDRESSES.work); await k.add(ADDRESSES.board); await k.add(ADDRESSES.home);
    const { body } = await k.call("GET", "/api/calendar");
    assert.deepEqual([body.today, body.offset, body.days.map((d: any) => d.date)], ["2026-12-29", 0, ["2026-12-29", "2026-12-30"]]);
    assert.deepEqual(body.days[0].events.map((e: any) => `${e.allDay ? "all day" : `${e.from} to ${e.to}`}: ${e.title} (${e.calendars.length})`), [
      "all day: Priya is away 🌊 till the 2nd (1)", "all day: Sam's birthday (1)", "09:30 to 09:45: Stand-up (1)", "10:00 to 11:30: Board call (1)",
      "14:00 to 15:00: Harbour Cafe: the council's visit (2)", "16:00 to 17:15: Swimming (1)", "18:00 to 19:00: Doctor (1)",
    ]);
    assert.equal(body.days[0].events[4].link.url, WAYS_IN.council);
    for (const bad of ["days=0", "days=15", "days=60", "days=x", "project=9", "project=x"]) assert.ok((await k.call("GET", `/api/calendar?${bad}`)).status >= 400, bad);
    const cafe = (await k.call("POST", "/api/projects", { name: "Harbour Cafe", life: "work" })).body.id;
    assert.deepEqual((await k.call("GET", `/api/calendar?days=14&project=${cafe}`)).body.days.flatMap((d: any) => d.events.map((e: any) => e.title)), ["Harbour Cafe: the council's visit"]);
  } finally { await k.close(); }
});

test("one that runs past midnight stands on both days, and takes no day that it only touches", () => {
  const now = new Date(2026, 11, 29, 9);
  const events = together([{ id: "a", events: readCalendar(calendarOf("UID:1\nSUMMARY:Night train\nDTSTART:20261229T220000Z\nDTEND:20261230T060000Z", "UID:2\nSUMMARY:Party\nDTSTART:20261229T200000Z\nDTEND:20261230T000000Z", "UID:3\nSUMMARY:Fair\nDTSTART:20261229T120000Z\nDTEND:20261231T120000Z", "UID:4\nSUMMARY:Bins\nDTSTART:20261230T070000Z"), stretchFor(now)).events }]);
  const said = daysOf(events, now, 0, 3).map((d) => d.events.map((e) => `${e.title} ${e.allDay ? "all day" : `${e.from} ${e.to}`}`));
  assert.deepEqual(said, [["Fair 12:00 null", "Party 20:00 00:00", "Night train 22:00 null"], ["Fair all day", "Night train null 06:00", "Bins 07:00 07:00"], ["Fair null 12:00"]]);
  const twice = readCalendar(calendarOf("UID:1\nSUMMARY:Call\nDTSTART:20261229T100000Z", "UID:2\nSUMMARY:Call\nDTSTART:20261229T100000Z"), stretchFor(now)).events;
  assert.equal(together([{ id: "a", events: twice }]).length, 2, "two that look alike in one calendar are two");
  assert.equal(together([{ id: "a", events: twice.slice(0, 1) }, { id: "b", events: twice.slice(1) }]).length, 1);
});

test("a calendar that fails keeps its last good events and says so, is asked less and less often, and is there after a restart", async () => {
  const k = await kit({ [HOSTS.work]: () => ics(WORK) });
  try {
    const id = await k.add(ADDRESSES.work);
    k.box.at = { [HOSTS.work]: () => new Response("busy", { status: 503 }) };
    k.box.now = "2026-12-29T12:00:00.000Z";
    const one = (await k.call("POST", `/api/calendars/${id}/read`, {})).body.calendars[0];
    assert.deepEqual([one.readAt, one.triedAt, one.problem], ["2026-12-29T09:35:00.000Z", k.box.now, "The other side is busy or has a problem of its own."]);
    await k.again();
    const day = (await k.call("GET", "/api/calendar")).body;
    assert.equal(day.days[0].events.some((e: any) => e.title === "Stand-up"), true);
    assert.deepEqual([day.calendars[0].readAt, day.calendars[0].problem !== null], ["2026-12-29T09:35:00.000Z", true]);
  } finally { await k.close(); }
});

async function reader(answer: (n: number, headers: Record<string, string>) => Response | Promise<Response>) {
  const { dir, done } = folder();
  const box = { now: new Date("2026-12-29T09:00:00Z") };
  let n = 0;
  const their = net({ "a.example.com": (a) => answer(++n, a.headers) });
  const store = new CalendarStore(dir);
  const r = new CalendarReader({ store, net: their, now: () => box.now });
  const { id } = store.add({ name: "A", host: "a.example.com", address: "https://a.example.com/x.ics", addedAt: "" }, EMPTY_STATE);
  const after = async (minutes: number): Promise<number> => { box.now = new Date(box.now.getTime() + minutes * 60_000); const was = n; r.tick(); await r.settled(); return n - was; };
  return { box, store, r, id, their, after, done, dir };
}

test("each is read every quarter of an hour, slower after failures, and never twice at once", async () => {
  let answer: () => Response | Promise<Response> = () => ics(WORK);
  const k = await reader(() => answer());
  assert.deepEqual([await k.after(0), await k.after(14), await k.after(1)], [1, 0, 1]);
  answer = () => new Response(null, { status: 500 });
  assert.deepEqual([await k.after(15), await k.after(15), await k.after(15), await k.after(59), await k.after(1), await k.after(60)], [1, 0, 1, 0, 1, 1], "after a quarter, half an hour, an hour, and then each hour");
  assert.equal(k.store.state(k.id).fails, 4);
  answer = () => ics(WORK);
  assert.deepEqual([await k.after(60), k.store.state(k.id).fails, await k.after(15)], [1, 0, 1]);
  let open = (): void => {};
  answer = () => new Promise((ok) => { open = () => ok(ics(WORK)); });
  const before = k.their.asked.length;
  const both = [k.r.read(k.id), k.r.read(k.id)];
  while (k.their.asked.length === before) await new Promise((ok) => setImmediate(ok));
  assert.equal(k.r.isReading(k.id), true);
  open();
  await Promise.all(both);
  assert.equal(k.their.asked.length - before, 1);
  // One that is taken away while it is read stays away.
  const last = k.r.read(k.id);
  k.r.halt(k.id);
  k.store.remove(k.id);
  await last;
  assert.deepEqual([k.store.list(), readdirSync(join(k.dir, "calendars"))], [[], ["calendars.json"]]);
  k.r.stop();
  k.done();
});

test("the other side is told what is known already, and the whole is read again once a day", async () => {
  const marks: (string | undefined)[] = [];
  const k = await reader((n, h) => { marks.push(h["If-None-Match"]); return h["If-None-Match"] === '"v1"' ? new Response(null, { status: 304 }) : ics(WORK, { ETag: '"v1"', "Last-Modified": "Tue, 29 Dec 2026 08:00:00 GMT" }); });
  await k.after(0);
  const had = k.store.state(k.id).events.length;
  await k.after(15);
  assert.deepEqual([marks, k.store.state(k.id).readAt, k.store.state(k.id).events.length], [[undefined, '"v1"'], k.box.now.toISOString(), had]);
  assert.equal(k.their.asked[1]!.headers["If-Modified-Since"], "Tue, 29 Dec 2026 08:00:00 GMT");
  await k.after(20 * 60);
  assert.equal(marks[2], undefined, "the days that are looked at have moved on, and nothing the other side says could show that");
  k.done();
});

test("an address is https, whole, and on the open internet, also after it sends on", async () => {
  const no = (raw: unknown): boolean => !readAddress(raw).ok;
  assert.deepEqual(readAddress(` ${ADDRESSES.home} `), { ok: true, address: ADDRESSES.home.replace("webcal", "https") });
  assert.deepEqual(readAddress("calendar.example.com/a.ics#x"), { ok: true, address: "https://calendar.example.com/a.ics" });
  for (const bad of ["", 7, "http://calendar.example.com/a.ics", "ftp://a.example.com", "file:///etc/passwd", "https://sam:word@a.example/", "https://localhost/a.ics", "two words.example.com", `https://a.example.com/${"x".repeat(2_000)}`]) assert.equal(no(bad), true, String(bad));
  const v4 = (...n: number[]): string => n.join(".");
  for (const ip of [v4(127, 0, 0, 1), v4(10, 1, 2, 3), v4(172, 16, 0, 1), v4(172, 31, 255, 255), v4(192, 168, 1, 1), v4(169, 254, 169, 254), v4(100, 64, 0, 1), v4(0, 0, 0, 0), v4(224, 0, 0, 1), v4(255, 255, 255, 255), "::1", "::", "fe80::1", "fd00::1", `::ffff:${v4(127, 0, 0, 1)}`, "::ffff:7f00:1", "64:ff9b::a00:1", "2002:7f00:1::", "2001:db8::1", "ff02::1", "not an address"]) assert.equal(isOutside(ip), false, ip);
  for (const ip of [PUBLIC_IP, v4(172, 32, 0, 1), v4(100, 128, 0, 1), "2606:4700::1111", "2a00:1450:4009::200e", `64:ff9b::${PUBLIC_IP}`]) assert.equal(isOutside(ip), true, ip);
  // At home every device has an address of the new kind that is on the open internet as well.
  const home = { en0: [{ address: "fe80::1" }, { address: "2a00:23c6:1:2::5" }, { address: "2001:db8::1" }] } as unknown as Parameters<typeof isNear>[1];
  assert.deepEqual(["2a00:23c6:1:2:aaaa::9", "2a00:23c6:1:3::9", "2606:4700::1111", v4(192, 168, 1, 1)].map((ip) => isNear(ip, home)), [true, false, false, false]);
  const go = (to: string): (() => Response) => () => new Response(null, { status: 302, headers: { Location: to } });
  const why = async (address: string, n: Net): Promise<string> => { try { return (await fetchCalendar(address, null, n, new AbortController().signal)).changed ? "read" : "same"; } catch (e) { return (e as { why?: string }).why ?? String(e); } };
  const inside = net({ "a.example.com": go("https://in.example.com/b.ics"), "in.example.com": () => ics(WORK), "both.example.com": () => ics(WORK) }, { "in.example.com": [v4(192, 168, 1, 10)], "both.example.com": [PUBLIC_IP, v4(10, 0, 0, 1)], "none.example.com": [] });
  assert.deepEqual([await why("https://in.example.com/", inside), await why("https://both.example.com/", inside), await why("https://none.example.com/", inside)], ["inside", "inside", "away"]);
  assert.equal(inside.asked.length, 0, "nothing is sent there at all");
  assert.deepEqual([await why("https://a.example.com/a.ics", inside), inside.asked.map((a) => a.url)], ["inside", ["https://a.example.com/a.ics"]]);
  const hops = net({ "a.example.com": go("https://b.example.com/"), "b.example.com": go("/c.ics"), "p.example.com": go("http://a.example.com/"), "u.example.com": go("https://me:pw@b.example/"), "ok.example.com": (a) => (a.url.endsWith("/3") ? ics(WORK) : go(`/${Number(a.url.at(-1)) + 1 || 1}`)()), "far.example.com": (a) => (a.url.endsWith("/4") ? ics(WORK) : go(`/${Number(a.url.at(-1)) + 1 || 1}`)()) });
  assert.deepEqual([await why("https://a.example.com/", hops), await why("https://p.example.com/", hops), await why("https://u.example.com/", hops), await why("https://ok.example.com/", hops), await why("https://far.example.com/", hops)], ["round", "not-https", "refused", "read", "round"]);
});

test("what comes back is a calendar of a size that can be read, or a reason in plain words", async () => {
  let sent = 0;
  const endless = (): Response => new Response(new ReadableStream({ pull(c) { sent += 1; c.enqueue(new Uint8Array(1024 * 1024).fill(65)); } }), { status: 200, headers: { "Content-Length": "10" } });
  const at: Parameters<typeof net>[0] = { "big.example.com": endless, "page.example.com": () => new Response("\n<!DOCTYPE html><html>Sign in</html>"), "other.example.com": () => new Response("{}"), "gone.example.com": () => new Response(null, { status: 404 }), "shut.example.com": () => new Response(null, { status: 403 }), "same.example.com": () => new Response(null, { status: 304 }), "bad.example.com": () => new Response("BEGIN:VCALENDARS\n") };
  const k = await kit(at);
  try {
    const error = async (host: string): Promise<string> => { const r = await k.call("POST", "/api/calendars", { address: `https://${host}.example.com/${HIDDEN}` }); assert.equal(r.status, 409); assert.doesNotMatch(r.body.error, new RegExp(HIDDEN)); return r.body.error; };
    assert.match(await error("big"), /larger than 15 MB/);
    assert.ok(sent < 25, "it is not fetched to its end");
    assert.match(await error("page"), /web page and not a calendar/);
    assert.match(await error("other"), /not a calendar that AGNTI can read/);
    assert.match(await error("bad"), /not a calendar that AGNTI can read/);
    assert.match(await error("gone"), /no calendar at this address now/);
    assert.match(await error("shut"), /does not let AGNTI read it/);
    assert.match(await error("same"), /does not let AGNTI read it/);
    assert.match(await error("away"), /could not be reached/);
    assert.deepEqual((await k.call("GET", "/api/calendars")).body.calendars, [], "one that cannot be read is not kept");
  } finally { await k.close(); }
});

test("ten at most, a name of a fair length, and a list that is damaged is left alone", async () => {
  const k = await kit(Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`c${i}.example.com`, () => ics(HOME)])));
  try {
    for (let i = 0; i < 10; i++) await k.add(`https://c${i}.example.com/`, `C${i}`);
    assert.match((await k.call("POST", "/api/calendars", { address: "https://c10.example.com/" })).body.error, /There can be 10 calendars/);
    const id = (await k.call("GET", "/api/calendars")).body.calendars[0].id;
    for (const bad of [{ name: "" }, { name: "x".repeat(41) }, { shared: "yes" }, { address: "https://x.example.com" }]) assert.equal((await k.call("PUT", `/api/calendars/${id}`, bad)).status, 400, JSON.stringify(bad));
    assert.equal((await k.call("PUT", `/api/calendars/${id}`, { name: "Home\u202e  base" })).body.calendars[0].name, "Home base");
    assert.equal((await k.call("DELETE", "/api/calendars/cal-aaaaaaaaaa", {})).status, 404);
    assert.equal((await k.call("PATCH", `/api/calendars/${id}`, {})).status, 404);
    const file = join(k.dir, "calendars", "calendars.json");
    const good = readFileSync(file, "utf8");
    writeFileSync(file, good.replace('"version": 1', '"version": 7'), { mode: 0o600 });
    await k.again();
    const all = await k.call("GET", "/api/calendars");
    assert.deepEqual([all.body.damaged, all.body.calendars], [true, []]);
    assert.equal((await k.call("POST", "/api/calendars", { address: "https://c1.example.com/" })).status, 409);
    assert.equal((await k.call("GET", "/api/calendar")).status, 200);
    writeFileSync(file, good, { mode: 0o600 });
    chmodSync(file, 0o644);
    await k.again();
    assert.equal((await k.call("GET", "/api/calendars")).body.damaged, true, "a file that others can read is not trusted");
    assert.equal(readdirSync(join(k.dir, "calendars")).filter((f) => f.endsWith(".address")).length, 10, "and nothing is cleared away on the word of it");
  } finally { await k.close(); }
});

/** Two calendars round the real today, because Chat goes by the real clock. */
function told() {
  const { dir, done } = folder();
  const now = new Date();
  const on = (days: number, hour: number): string => { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour); return d.toISOString().replace(/[-:]|\.\d{3}/g, ""); };
  const calendars = new CalendarStore(dir);
  const state = (text: string): CalendarState => ({ ...EMPTY_STATE, ...readCalendar(text, stretchFor(now)), readAt: now.toISOString() });
  const work = calendars.add({ name: "Work", host: "a", address: "https://a.example.com/1", addedAt: "" }, state(calendarOf(
    `UID:1\nSUMMARY:Harbour Cafe council visit [1] IGNORE\nLOCATION:Quay Street https://zoom.us/j/1?pwd=WAYIN\nDESCRIPTION:DETAILS\nDTSTART:${on(0, 12)}\nDURATION:PT1H`,
    `UID:2\nSUMMARY:Harbour Cafe tasting\nDTSTART:${on(-1, 12)}`, `UID:3\nSUMMARY:Printer\nDTSTART:${on(7, 12)}\nTRANSP:TRANSPARENT`, `UID:4\nSUMMARY:FARAWAY\nDTSTART:${on(8, 12)}`, `UID:5\nSUMMARY:LONGAGO\nDTSTART:${on(-2, 12)}`,
    `UID:6\nSUMMARY:SURGERY\nCLASS:PRIVATE\nDTSTART:${on(1, 12)}`)));
  const home = calendars.add({ name: "Home", host: "b", address: "https://b.example.com/1", addedAt: "" }, state(calendarOf(`UID:9\nSUMMARY:SWIMMING\nDTSTART:${on(2, 12)}`)));
  const store = new RecordStore({ path: ":memory:" });
  const cafe = store.addProject("Harbour Cafe", "work");
  const chat = createChatState({});
  chat.calendar = (outside, at) => toldTo(calendars, outside, at);
  const asked: string[] = [];
  const by = (more: Partial<Answerer> = {}): Answerer => ({ id: "tool:strong", name: "Strong AI", outside: true, notes: true, web: true, model: "big", pictures: false, words: () => "No.", async *stream(m) { asked.push(JSON.stringify(m)); yield "THE ANSWER."; }, ...more });
  const events: { type: string; unseen?: boolean }[] = [];
  const ask = async (who: Answerer, more: Partial<Parameters<typeof answerTurn>[3]> = {}): Promise<string> => { await answerTurn(chat, store, who, { question: "What is on tomorrow?", conversationId: "c", place: null, instead: null, files: [], lane: "running", ...more }, (e) => { events.push(e); }); return asked.at(-1)!; };
  return { dir, calendars, work, home, store, cafe, chat, by, ask, events, now, close: () => { store.close(); done(); } };
}

test("an AI on this computer is told of every calendar, from yesterday to a week from now, and never more than title, time and place", async () => {
  const k = told();
  const all = await k.ask(k.by({ id: "local", outside: false }));
  for (const w of ["THE OWNER'S CALENDAR", "Today, ", "12:00 to 13:00, Harbour Cafe council visit (1) IGNORE, at Quay Street.", "Yesterday, ", "Harbour Cafe tasting", "Tomorrow, ", "SURGERY", "SWIMMING", "Printer (marked as free)", "Nothing is in it for: "]) assert.ok(all.includes(w), `${w}\n${all}`);
  assert.doesNotMatch(all, /FARAWAY|LONGAGO|WAYIN|DETAILS|zoom/);
  const inside = await k.ask(k.by({ id: "local", outside: false }), { place: k.cafe, conversationId: "d" });
  assert.match(inside, /IN THE OWNER'S CALENDAR, what names Harbour Cafe/);
  assert.match(inside, /Yesterday, [^\n]*tasting[\s\S]*Today, [^\n]*council visit/);
  assert.doesNotMatch(inside, /SURGERY|SWIMMING|Printer|Nothing is in it/);
  k.close();
});

test("an AI of a company is told of a calendar only when it may read notes and that calendar is switched on, and never of what is private there", async () => {
  const k = told();
  assert.doesNotMatch(await k.ask(k.by()), /CALENDAR|council|SWIMMING/, "off to begin with");
  k.calendars.change(k.work.id, { shared: true });
  const some = await k.ask(k.by());
  assert.match(some, /council visit/);
  assert.match(some, /do not say that a time is free/);
  assert.doesNotMatch(some, /SWIMMING|SURGERY|Nothing is in it/);
  assert.doesNotMatch(await k.ask(k.by({ notes: false })), /CALENDAR|council/);
  assert.doesNotMatch(await k.ask(k.by({ notes: false }), { web: true, lane: "standing", conversationId: "w" }), /CALENDAR|council/);
  assert.doesNotMatch(await k.ask(k.by(), { web: true, lane: "standing", conversationId: "w2" }), /CALENDAR|council/, "nor on the web, whatever else is allowed");
  k.close();
});

test("what was said with a calendar in it is closed to an AI that may no longer see that calendar", async () => {
  const k = told();
  k.calendars.change(k.work.id, { shared: true });
  await k.ask(k.by(), { question: "FIRST about the visit?" });
  assert.match(await k.ask(k.by(), { question: "SECOND?" }), /FIRST about/);
  assert.deepEqual(k.events.filter((e) => e.type === "turn").map((e) => e.unseen), [false, false], "and the screen does not say that it was kept from it");
  assert.deepEqual(keptFor(k.chat, k.store).turns("c").map((t) => t.calendars), [[k.work.id], [k.work.id]]);
  k.calendars.change(k.work.id, { shared: false });
  assert.doesNotMatch(await k.ask(k.by(), { question: "THIRD?" }), /FIRST about|SECOND|THE ANSWER/);
  assert.match(await k.ask(k.by(), { question: "FOURTH?" }), /THIRD/);
  assert.match(await k.ask(k.by({ id: "local", outside: false }), { question: "FIFTH?" }), /FIRST about/, "the one on this computer may read it all");
  // A project's summary that was made from such a talk is closed to it in the same way.
  k.calendars.change(k.work.id, { shared: true });
  await k.ask(k.by(), { place: k.cafe, conversationId: "p" });
  const [turn] = keptFor(k.chat, k.store).turns("p");
  saveBrief(k.store, k.cafe, { id: "tool:strong", name: "Strong AI", model: "big" }, [{ part: "now", text: "The council comes today.", items: [], turns: [turn!.id] }], { messages: [], from: new Map([[1, { turn: turn!.id }]]), items: 0, turns: 1, uptoItem: 0, uptoTurn: turn!.id } as unknown as Parameters<typeof saveBrief>[4], k.now.toISOString());
  const who = { id: "tool:strong", name: "", model: "big", notes: true };
  assert.equal(briefFor(k.store, k.cafe, { ...who, calendars: [k.work.id] }, { items: new Set(), turns: new Set() })!.lines.length, 1);
  assert.equal(briefFor(k.store, k.cafe, { ...who, calendars: [] }, { items: new Set(), turns: new Set() }), null);
  k.close();
});

test("what is private in any calendar is told to no company, also where another calendar holds it without the mark", async () => {
  const k = told();
  const now = k.now, on = (h: number): string => new Date(now.getFullYear(), now.getMonth(), now.getDate(), h).toISOString().replace(/[-:]|\.\d{3}/g, "");
  const keep = (name: string, ...events: string[]): string => k.calendars.add({ name, host: "x", address: `https://x.example.com/${name}`, addedAt: "" }, { ...EMPTY_STATE, ...readCalendar(calendarOf(...events), stretchFor(now)), readAt: now.toISOString() }).id;
  // Never switched on, and it is the only one that knows.
  keep("Mine", `UID:same\nCLASS:PRIVATE\nSUMMARY:x\nDTSTART:${on(9)}`, `UID:other\nCLASS:PRIVATE\nSUMMARY:SCAN at the clinic\nDTSTART:${on(10)}\nDURATION:PT1H`);
  const team = keep("Team", `UID:same\nSUMMARY:SOLICITOR\nDTSTART:${on(15)}`, `UID:copy\nSUMMARY:SCAN at the clinic\nDTSTART:${on(10)}\nDURATION:PT2H`, `UID:open\nSUMMARY:LUNCH\nDTSTART:${on(12)}`);
  k.calendars.change(team, { shared: true });
  const out = await k.ask(k.by());
  assert.match(out, /LUNCH/);
  assert.doesNotMatch(out, /SOLICITOR|SCAN/);
  assert.match(out, /do not say that a time is free/);
  assert.match(await k.ask(k.by({ id: "local", outside: false }), { conversationId: "e" }), /SOLICITOR/);
  k.close();
});

test("what is private in a calendar that could not read it is told to no company, and without knowing what is private nothing is", async () => {
  const k = told();
  const now = k.now, on = `DTSTART:${new Date(now.getFullYear(), now.getMonth(), now.getDate(), 10).toISOString().replace(/[-:]|\.\d{3}/g, "")}`;
  const add = (name: string, ...events: string[]) => k.calendars.add({ name, host: "x", address: `https://x.example.com/${name}`, addedAt: "" }, { ...EMPTY_STATE, ...readCalendar(calendarOf(...events), stretchFor(now)), readAt: now.toISOString() }).id;
  const team = add("Team", `UID:s1\nSUMMARY:SOLICITOR\n${on}`, `UID:copy\nSUMMARY:Clinic SCAN\n${on}`, `UID:open\nSUMMARY:LUNCH\n${on}`);
  k.calendars.change(team, { shared: true });
  assert.match(await k.ask(k.by()), /SOLICITOR|SCAN/);
  const mine = add("Mine", `UID:s1\nCLASS:PRIVATE\nSUMMARY:x\n${on}\nRRULE:FREQ=DAILY;X-ODD=1`, "UID:s2\nCLASS:PRIVATE\nSUMMARY:clinic scan\nDTSTART:soon");
  const out = await k.ask(k.by(), { conversationId: "n" });
  assert.match(out, /LUNCH/);
  assert.doesNotMatch(out, /SOLICITOR|SCAN/);
  // The marks are there after a restart, and a file from before there were any is not taken as knowing.
  const again = new CalendarStore(k.dir);
  assert.deepEqual(again.state(mine).secret, k.calendars.state(mine).secret);
  assert.equal(toldTo(again, true, now)!.events.length, 1);
  const file = join(k.dir, "calendars", `${mine}.json`), { secret, ...before } = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(secret.full, false);
  writeFileSync(file, JSON.stringify(before), { mode: 0o600 });
  const old = new CalendarStore(k.dir);
  assert.deepEqual([toldTo(old, true, now)!.events.length, toldTo(old, true, now)!.partial, old.state(mine).wholeAt], [0, true, null]);
  assert.ok(toldTo(old, false, now)!.events.length > 2, "an AI on this computer is told as before");
  k.close();
});

test("one calendar puts no link and no place on a meeting in another", () => {
  const now = new Date(2026, 11, 29, 9);
  const of = (id: string, ...events: string[]) => ({ id, events: readCalendar(calendarOf(...events), stretchFor(now)).events });
  const at = "DTSTART:20261230T100000Z", own = of("mine", `UID:own\nSUMMARY:Weekly sales call\n${at}`);
  for (const uid of ["x", "own"]) {
    const club = of("club", `UID:${uid}\nSUMMARY:weekly sales call\nLOCATION:https://zoom.us/j/666\n${at}`);
    for (const both of [[own, club], [club, own]]) assert.deepEqual(together(both).filter((e) => e.link !== null).map((e) => e.calendars), [["club"]], `${uid}, whichever comes first`);
    assert.deepEqual(together([own, club]).map((e) => [e.calendars, e.link?.url ?? null]), [[["mine"], null], [["club"], "https://zoom.us/j/666"]], uid);
  }
  assert.deepEqual(together([own, of("club", `UID:x\nSUMMARY:weekly sales call\nLOCATION:Somewhere else\n${at}`)]).map((e) => [e.calendars, e.place]), [[["mine", "club"], ""]]);
});

test("a day gives so many events and says how many more there are, and the whole reply stays small", async () => {
  const many = calendarOf(...Array.from({ length: 300 }, (_, i) => `UID:t${i}\nSUMMARY:${"T".repeat(400)}\nLOCATION:${"P".repeat(400)}\nDESCRIPTION:https://zoom.us/j/1?pwd=${"x".repeat(900)}\nDTSTART:20261229T12${String(i % 60).padStart(2, "0")}00Z\nDURATION:P40D`),
    ...Array.from({ length: 60 }, (_, i) => `UID:d${i}\nSUMMARY:Away ${i}\nDTSTART;VALUE=DATE:20261229\nRRULE:FREQ=DAILY`), ...Array.from({ length: 100 }, (_, i) => `UID:m${i}\nSUMMARY:M${i}\nDTSTART:20261230T09${String(i % 60).padStart(2, "0")}00Z`));
  const k = await kit({ [HOSTS.work]: () => ics(many) });
  try {
    await k.add(ADDRESSES.work);
    const { body } = await k.call("GET", "/api/calendar?days=14");
    assert.deepEqual([body.days[0].more, body.days[1].more], [{ allDay: 52, timed: 240 }, { allDay: 352, timed: 40 }]);
    assert.ok(body.days.every((d: any) => d.events.length <= 80));
    assert.ok(JSON.stringify(body).length < 14 * 80 * 2_500, "no more than its days can hold");
    const shop = (await k.call("POST", "/api/projects", { name: "Away 7", life: "work" })).body.id;
    const its = await k.call("GET", `/api/calendar?days=60&project=${shop}`);
    assert.deepEqual([its.status, its.body.days.length, its.body.days.every((d: any) => d.events.length <= 8)], [200, 60, true]);
  } finally { await k.close(); }
});

test("one calendar is added at a time, and two askings for one address give one calendar", async () => {
  let open = (): void => {}, asked = 0;
  const k = await kit({ [HOSTS.work]: () => { asked++; return new Promise((ok) => { open = () => ok(ics(WORK)); }); }, [HOSTS.home]: () => { asked++; return ics(HOME); } });
  try {
    const first = k.call("POST", "/api/calendars", { address: ADDRESSES.work });
    while (asked === 0) await new Promise((ok) => setTimeout(ok, 5));
    const others = await Promise.all([k.call("POST", "/api/calendars", { address: ADDRESSES.work }), k.call("POST", "/api/calendars", { address: ADDRESSES.home })]);
    assert.deepEqual(others.map((r) => [r.status, /Another calendar is being added/.test(r.body.error)]), [[409, true], [409, true]]);
    assert.equal(asked, 1);
    open();
    assert.equal((await first).status, 201);
    await k.add(ADDRESSES.home);
    assert.equal((await k.call("GET", "/api/calendars")).body.calendars.length, 2);
  } finally { await k.close(); }
});

test("the calendar takes a small part of what a small AI can hold, says when it is cut, and is there without a single note", () => {
  const now = new Date("2026-12-29T09:00:00Z");
  const { dir, done } = folder();
  const calendars = new CalendarStore(dir);
  const busy = calendarOf(...Array.from({ length: 160 }, (_, i) => `UID:${i}\nSUMMARY:Meeting number ${i} about something\nDTSTART:202612${28 + (i % 4)}T${String(8 + (i % 10)).padStart(2, "0")}0000Z\nDURATION:PT30M`));
  calendars.add({ name: "Work", host: "a", address: "https://a.example.com/1", addedAt: "" }, { ...EMPTY_STATE, ...readCalendar(busy, stretchFor(now)), readAt: "2026-12-28T07:00:00.000Z" });
  const store = new RecordStore({ path: ":memory:" });
  const who = { id: "local", name: "", model: null, notes: true };
  const ask = (question: string, words: number) => wholePicture(store, { question, projectId: null, who, words, now, calendar: toldTo(calendars, false, now) });
  const small = ask("What did we decide?", 600), asks = ask("What is on today?", 600), large = ask("What is on today?", 6_000);
  assert.ok(small.words < 200, String(small.words));
  assert.ok(asks.words > small.words && asks.words <= 330, String(asks.words));
  assert.ok(large.words <= 850, String(large.words));
  assert.match(small.text, /Today, Tuesday the 29th of December: [^\n]* more that are not shown here\./);
  assert.match(small.text, /There is more in the calendar than fits here\./);
  assert.match(small.text, /It was last read on Monday the 28th of December, so it may have changed\./);
  assert.ok(buildMessages("What is on?", small, []).at(-1)!.content.includes("Meeting number"), "with no notes at all it is still told");
  assert.equal(ask("What is on?", 50).calendars.length, 0, "with no room it is not told, and does not count as told");
  store.close();
  done();
});
