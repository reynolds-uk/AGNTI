// One app password for an account: its mail and its calendars come together, and go together. The password is said to nobody else.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/http/server.ts";
import { davCalendars, oneCalendar, readXml } from "../src/calendar/dav.ts";
import { fetchWords } from "../src/calendar/fetch.ts";
import { ACCOUNTS, ELSEWHERE, INSIDE_HOST, MAIL_HOSTS, MANY, PAGES, PASSWORD, accounts, marks } from "./adapters/account-kit.ts";
import { HOME } from "./adapters/calendar-kit.ts";
import { folder, mailServer, netTo } from "./adapters/mail-kit.ts";

const NEVER = new AbortController().signal;
async function kit(who: { address: string }, net = accounts()) {
  const dir = mkdtempSync(join(tmpdir(), "agnti-account-")), box = { now: "2026-12-29T09:00:00.000Z" };
  const user = who.address;
  const server = await mailServer({ names: MAIL_HOSTS, user, folders: { INBOX: folder([]) } });
  const s = await startServer({ dataDir: join(dir, "data"), port: 0, now: () => box.now, mailNet: netTo(server), calendarNet: net, aiEnv: {}, scheduleEveryMs: 3_600_000 });
  let cookie = "";
  const call = async (method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> => {
    const r = await fetch(s.url + path, { method, headers: { "Content-Type": "application/json", "X-AGNTI": "1", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    cookie = r.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    return { status: r.status, body: await r.json() };
  };
  await call("POST", "/api/session", { code: readFileSync(join(dir, "data", "sign-in-code.txt"), "utf8").trim() });
  const read = async (): Promise<any[]> => { for (const c of (await call("GET", "/api/calendars")).body.calendars) await call("POST", `/api/calendars/${c.id}/read`, {}); return (await call("GET", "/api/calendars")).body.calendars; };
  return { box, dir: join(dir, "data"), net, server, call, read, close: async () => { await s.close(); await server.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test("an account with many calendars brings all that hold events, reads them, and takes them along when it goes", async () => {
  const { address, keeper } = ACCOUNTS.many, k = await kit(ACCOUNTS.many);
  try {
    const { found } = (await k.call("POST", "/api/mailboxes/find", { address })).body;
    assert.deepEqual([found.name, found.page, found.calendar, found.looks], [keeper, PAGES[address], true, "four fours"]);
    const made = await k.call("POST", "/api/mailboxes", { address, password: PASSWORD, keeper });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    assert.deepEqual(made.body.brought, { names: ["Home", "Running 🏃"], left: [], problem: null }, "no list of tasks, and no box for invitations");
    assert.equal(made.body.mailboxes[0].calendars, 2);
    const all = await k.read();
    assert.deepEqual(all.map((c) => [c.name, c.box === made.body.made, c.shared, c.problem, c.readAt !== null]), [["Home", true, false, null, true], ["Running 🏃", true, false, null, true]]);
    const [today] = (await k.call("GET", "/api/calendar?days=2")).body.days;
    assert.deepEqual(today.events.map((e: any) => [e.title, e.from]), [["Run", "07:00"], ["Dentist & lunch", "14:00"]]);
    assert.ok(k.net.said.every((s) => s.user === address && new URL(s.url).hostname.endsWith(MANY.ends) && ["PROPFIND", "REPORT"].includes(s.method)), "it only ever asks");

    // Nothing has changed, so nothing but the mark is asked for.
    const was = k.net.said.length;
    await k.read();
    assert.deepEqual(k.net.said.slice(was).map((s) => s.method), ["PROPFIND", "PROPFIND"]);
    marks.n++;
    await k.read();
    assert.equal(k.net.said.at(-1)!.method, "REPORT");
    // One choice goes for the account, and a calendar can still be kept apart.
    const seen = async (): Promise<boolean[]> => (await k.call("GET", "/api/calendars")).body.calendars.map((c: any) => c.shared);
    await k.call("PUT", `/api/mailboxes/${made.body.made}`, { shared: true });
    assert.deepEqual(await seen(), [true, true]);
    await k.call("PUT", `/api/calendars/${all[0].id}`, { shared: false });
    assert.deepEqual(await seen(), [false, true]);
    // Once more brings none twice.
    assert.deepEqual((await k.call("POST", `/api/mailboxes/${made.body.made}/calendars`, {})).body.brought, { names: [], left: [], problem: null });

    for (const f of readdirSync(join(k.dir, "calendars"))) assert.doesNotMatch(readFileSync(join(k.dir, "calendars", f), "utf8"), /abcdefgh/, "the password stands in one file, beside the mail");
    assert.equal((await k.call("DELETE", `/api/mailboxes/${made.body.made}`, {})).status, 200);
    assert.deepEqual((await k.call("GET", "/api/calendars")).body.calendars, []);
    assert.deepEqual(readdirSync(join(k.dir, "calendars")), ["calendars.json"]);
  } finally { await k.close(); }
});

test("one that shows a single calendar is read at its own address, without a mark, and can be taken away and brought back", async () => {
  const { address, keeper } = ACCOUNTS.one, k = await kit(ACCOUNTS.one);
  try {
    const made = (await k.call("POST", "/api/mailboxes", { address, password: PASSWORD, keeper })).body;
    assert.deepEqual(made.brought.names, ["sam's day"]);
    const [c] = await k.read();
    assert.deepEqual([c.problem, c.events], [null, 1]);
    await k.call("DELETE", `/api/calendars/${c.id}`, {});
    assert.equal((await k.call("GET", "/api/mailboxes")).body.mailboxes[0].calendars, 0, "its page offers it");
    assert.deepEqual((await k.call("POST", `/api/mailboxes/${made.made}/calendars`, {})).body.brought.names, ["sam's day"]);
  } finally { await k.close(); }
});

test("a mailbox that is taken away while its calendars are looked for leaves none behind, and its password goes nowhere any more", async () => {
  const { address, keeper } = ACCOUNTS.many, base = accounts(), wait: { at: (() => void) | null; go: Promise<void> | null } = { at: null, go: null };
  const ask = base.fetchFn as unknown as (...a: unknown[]) => Promise<Response>, net = { ...base, fetchFn: (async (...a: unknown[]) => { if (wait.go !== null) { wait.at!(); await wait.go; } return ask(...a); }) as unknown as typeof fetch };
  const k = await kit(ACCOUNTS.many, net);
  try {
    const { made } = (await k.call("POST", "/api/mailboxes", { address, password: PASSWORD, keeper })).body;
    for (const c of await k.read()) await k.call("DELETE", `/api/calendars/${c.id}`, {});
    let go = (): void => {};
    const asked = new Promise<void>((ok) => { wait.at = ok; });
    wait.go = new Promise((ok) => { go = ok; });
    const looking = k.call("POST", `/api/mailboxes/${made}/calendars`, {});
    await asked;
    assert.equal((await k.call("DELETE", `/api/mailboxes/${made}`, {})).status, 200);
    const was = base.said.length;
    go();
    assert.equal((await looking).status, 404);
    assert.ok(base.said.length <= was + 1, "the one that was on its way, and no other");
    assert.deepEqual((await k.call("GET", "/api/calendars")).body.calendars, []);
  } finally { await k.close(); }
});

test("a company that doesn't let its calendars be read this way never costs the mailbox, and the page says what does work", async () => {
  const { address, keeper } = ACCOUNTS.one, k = await kit(ACCOUNTS.one, accounts({ first: () => ({ status: 403 }) }));
  try {
    const made = await k.call("POST", "/api/mailboxes", { address, password: PASSWORD, keeper });
    assert.equal(made.status, 201);
    assert.match(made.body.brought.problem, /private address still works/);
    assert.deepEqual([made.body.mailboxes.length, (await k.call("GET", "/api/calendars")).body.calendars], [1, []]);
  } finally { await k.close(); }
  const mailOnly = await kit(ACCOUNTS.none);
  try {
    const made = (await mailOnly.call("POST", "/api/mailboxes", { address: ACCOUNTS.none.address, password: PASSWORD, keeper: ACCOUNTS.none.keeper })).body;
    assert.deepEqual([made.brought, made.mailboxes[0].calendars, mailOnly.net.said.length], [undefined, undefined, 0]);
  } finally { await mailOnly.close(); }
});

test("a password that was refused for the mail is not said again for the calendars, and a new one goes to both", async () => {
  const { address, keeper } = ACCOUNTS.many, k = await kit(ACCOUNTS.many);
  try {
    const { made } = (await k.call("POST", "/api/mailboxes", { address, password: PASSWORD, keeper })).body;
    await k.call("POST", `/api/mailboxes/${made}/read`, {});
    await k.read();
    k.server.door.password = "something new";
    k.box.now = "2026-12-29T12:00:00.000Z";
    await k.call("POST", `/api/mailboxes/${made}/read`, {});
    const was = k.net.said.length;
    assert.match((await k.read())[0].problem, /no longer good/);
    assert.equal(k.net.said.length, was);
    k.server.door.password = PASSWORD;
    assert.equal((await k.call("PUT", `/api/mailboxes/${made}`, { password: PASSWORD })).status, 200);
    assert.equal((await k.read())[0].problem, null);
  } finally { await k.close(); }
});

test("the password is said only to the company itself, on the open internet, also when it sends on", async () => {
  const login = { user: "sam", password: PASSWORD, ends: MANY.ends };
  const why = async (start: string, net = accounts()): Promise<[string, number]> => { try { await davCalendars(net, { ...MANY, start }, login, NEVER); return ["read", net.said.length]; } catch (e) { return [(e as { why?: string }).why ?? String(e), net.said.length]; } };
  for (const start of ELSEWHERE) assert.equal((await why(start))[1], 0, start);
  assert.deepEqual(await why(`https://inside.${MANY.ends}/`), ["inside", 0]);
  for (const to of ELSEWHERE) assert.deepEqual([to, (await why(MANY.start, accounts({ first: () => ({ to }) })))[1]], [to, 1]);
  assert.deepEqual(await why(MANY.start, accounts({ first: (s) => (new URL(s.url).hostname === INSIDE_HOST ? { to: `https://inside.${MANY.ends}/` } : null) })), ["inside", 1]);
  assert.equal((await why(MANY.start, accounts({ first: () => ({ to: MANY.start }) })))[0], "round");
  assert.equal((await why(MANY.start, accounts({ first: () => ({ xml: '<!DOCTYPE x [<!ENTITY a "aaaa">]><x>&a;</x>' }) })))[0], "not-a-calendar");
  assert.equal((await why(MANY.start, accounts({ first: () => ({ status: 503 }) })))[0], "busy");
  // A home that another company is said to keep.
  assert.deepEqual((await why(MANY.start, accounts({ first: (s) => (s.url.endsWith("/principal/") ? { xml: `<a><calendar-home-set><href>${ELSEWHERE[0]}</href></calendar-home-set></a>` } : null) }))), ["elsewhere", 2]);
  for (const w of ["login", "shut", "elsewhere"] as const) assert.doesNotMatch(fetchWords({ why: w }), new RegExp(PASSWORD));
});

test("XML is read whatever its names are called, and many small calendars become one", () => {
  const x = readXml(`<?xml version="1.0"?><a:m xmlns:a="DAV:"><!-- <no/> --><a:href a="1">x &amp; &#x79;</a:href><b/><c><![CDATA[<d>]]></c></a:m>`);
  assert.deepEqual(x.parts[0]!.parts.map((p) => [p.name, p.text]), [["href", "x & y"], ["b", ""], ["c", "<d>"]]);
  assert.throws(() => readXml("<a".repeat(3)));
  const file = oneCalendar([HOME, HOME.replaceAll("\n", "\r\n")]).toString();
  assert.equal(file.match(/BEGIN:VCALENDAR/g)!.length, 1);
  assert.equal(file.match(/BEGIN:VEVENT/g)!.length, 2 * HOME.match(/BEGIN:VEVENT/g)!.length);
  // One that is never ended is left out, and however many there are, it is soon done.
  const since = performance.now(), cut = oneCalendar(["BEGIN:VEVENT\n".repeat(200_000), `BEGIN:VEVENT\nSUMMARY:Cut off\n${HOME}`]).toString();
  assert.ok(performance.now() - since < 2_000);
  assert.deepEqual([cut.match(/BEGIN:VEVENT/g)!.length, cut.includes("Cut off")], [HOME.match(/BEGIN:VEVENT/g)!.length, false]);
  assert.ok(file.match(/BEGIN:VTIMEZONE/g) === null || file.match(/BEGIN:VTIMEZONE/g)!.length === HOME.match(/BEGIN:VTIMEZONE/g)!.length);
});
