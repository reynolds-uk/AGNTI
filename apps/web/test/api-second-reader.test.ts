// T87-13: a second reader of the web app's calls to the server in api.ts.
import test from "node:test";
import assert from "node:assert/strict";
import { api, ApiError, API_TIMEOUT_MS, BRING_IN_TIMEOUT_MS, CALENDAR_TIMEOUT_MS, PLACE_TIMEOUT_MS, TAKE_OUT_TIMEOUT_MS } from "../src/api.ts";
import type { Item, Project } from "../src/api.ts";
import type { Filter, JobRow } from "../src/work-model.ts";
import { onSignedOut } from "../src/signed-out.ts";

const realFetch = globalThis.fetch;

const UNREADABLE = "The answer from AGNTI could not be read. Try again.";
const OFFLINE = "You're offline. Try again when you're back online.";
const TIMED_OUT = "AGNTI took too long to answer. Try again.";
const TIMED_OUT_CHANGE = "AGNTI took too long to answer. It may have been done all the same, so look before you try again.";
const UNREACHABLE = "Can't reach AGNTI. Check you're on your private network and try again.";
const APP_ORIGIN = "https://app.example/";

type Call = { url: string; init: RequestInit };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function zipResponse(bytes: string, headers: Record<string, string> = {}): Response {
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/zip", "Content-Length": String(bytes.length),
      "Content-Disposition": 'attachment; filename="agnti-2027-01-03.zip"', "X-AGNTI-Holds": '{"notes":3,"chats":1,"leftOut":2}', ...headers,
    },
  });
}

function withFetch(fetchFn: typeof fetch, run: () => Promise<void>): Promise<void> {
  globalThis.fetch = fetchFn;
  return run().finally(() => {
    globalThis.fetch = realFetch;
  });
}

function item(overrides: Partial<Item> = {}): Item {
  return {
    id: 1,
    kind: "note",
    text: "The floor is oak.",
    origin: "said",
    passage: null,
    importedAt: "2026-12-20T10:00:00.000Z",
    retractedAt: null,
    source: { title: "Said in AGNTI", locator: null, kind: "conversation" },
    ...overrides,
  };
}

function job(overrides: Partial<JobRow> = {}): JobRow {
  return {
    id: "job-1",
    title: "Draft",
    lane: "research",
    status: "running",
    spentPence: 10,
    budgetPence: 250,
    model: "a-model",
    lastStep: "Reading",
    verdict: null,
    createdAt: "2026-12-20T10:00:00.000Z",
    startedAt: "2026-12-20T10:01:00.000Z",
    endedAt: null,
    ...overrides,
  };
}

function project(overrides: Partial<Project> = {}): Project {
  return { id: 7, name: "Kitchen", life: "work", ...overrides };
}

function successFor(url: string, method: string): Response {
  if (url.endsWith("/pages")) return jsonResponse({ pages: [] });
  if (url.startsWith("/api/building/0")) return jsonResponse({ change: { id: "x", title: "A change", state: "ready" } });
  if (url === "/api/building/there") return jsonResponse({ there: [] });
  if (url.startsWith("/api/building")) return jsonResponse({ changes: [], host: { name: "Host" } });
  if (url.startsWith("/api/calendar?")) return jsonResponse({ today: "2026-12-29", offset: 0, days: [], calendars: [] });
  if (url === "/api/calendar/event-a") return jsonResponse({ event: { id: "event-a", notes: "", who: [], cut: false, project: null } });
  if (url.startsWith("/api/chat/picked?")) return jsonResponse({ ais: [] });
  if (url === "/api/notify") return jsonResponse({ key: "k".repeat(87), on: true, others: [], address: false });
  if (url.startsWith("/api/calendars")) return jsonResponse({ calendars: [], where: [], allowed: [] });
  if (url.startsWith("/api/backups")) return jsonResponse({ lastAt: null, copies: 0, other: {}, disks: [] });
  if (url.startsWith("/api/mcp")) return jsonResponse({ on: false, offers: "work", path: "/mcp" });
  if (url === "/api/mailboxes/find") return jsonResponse({ found: null, refused: null });
  if (url.startsWith("/api/recordings/speech")) return jsonResponse({ languages: [] });
  if (url.endsWith("/seen") || (url === "/api/recordings/rec-a" && method === "DELETE")) return jsonResponse({ ok: true });
  if (url.startsWith("/api/recordings/rec-a") || (url === "/api/recordings" && method === "POST")) return jsonResponse({ id: "a".repeat(22), title: "x", state: "ready", at: "2026-12-29T09:00:00.000Z", paragraphs: [], outcomes: [] });
  if (url.startsWith("/api/recordings")) return jsonResponse({ recordings: [], speech: { languages: [] } });
  if (url.startsWith("/api/mailboxes")) return jsonResponse({ mailboxes: [], where: [], allowed: [] });
  if (url.endsWith("/away")) return jsonResponse({ away: true });
  if (url === "/api/mail/key-a") return jsonResponse({ mail: { key: "key-a", address: "ann@glass.example" } });
  if (url.startsWith("/api/mail")) return jsonResponse({ waiting: [], all: 0, mailboxes: [] });
  if (url.startsWith("/api/work")) return jsonResponse({ held: null, items: [] });
  if (url.startsWith("/api/standing/from/")) return jsonResponse({ jobs: [], ais: [], chat: "local", from: { chatId: "chat-1", turnId: 4, ask: "What changed?" } });
  if (url.startsWith("/api/standing")) return jsonResponse({ jobs: [], ais: [], chat: "local" });
  if (url === "/api/across") return jsonResponse({ projects: [], writing: null, left: 0, writer: null, off: "No AI." });
  if (url === "/api/projects/7/brief") return jsonResponse({ state: "none", lines: [], by: null, madeAt: null, notes: 0, talks: 0, since: 0, problem: null, writer: null, off: "No AI." });
  if (url === "/api/passkeys") return jsonResponse({ passkeys: [{ id: "BwgJ", name: "iPhone", addedAt: "2026-12-20T10:05:00.000Z", usedAt: null }] });
  if (url === "/api/passkeys/BwgJ") return jsonResponse({ removed: true });
  if (url === "/api/session/device-code") return jsonResponse({ code: "ABCD-2345", until: "2026-12-20T10:05:00.000Z" });
  if (url === "/api/session" && method === "DELETE") return jsonResponse({ signedIn: true, ended: 1 });
  if (url === "/api/session") return jsonResponse({ signedIn: method !== "DELETE" });
  if (url === "/api/records") return jsonResponse({ item: item(), undoUntil: "2026-12-20T10:05:00.000Z" }, 201);
  if (url.endsWith("/undo")) return jsonResponse({ undone: true });
  if (url.startsWith("/api/search?")) return jsonResponse({ hits: [] });
  if (url.startsWith("/api/jobs?")) return jsonResponse({ jobs: [] });
  if (url.startsWith("/api/jobs/")) return jsonResponse({ job: job({ id: "job-1" }) });
  if (url === "/api/projects" && method === "POST") return jsonResponse({ id: 7 }, 201);
  if (url === "/api/projects") return jsonResponse({ projects: [project()] });
  if (url === "/api/bring-in/look") return jsonResponse({ notes: [], leftOut: [0], sorters: [] });
  if (url === "/api/bring-in/place") return jsonResponse({ places: [null] });
  if (url === "/api/bring-in/check") return jsonResponse({ files: [], notes: 0 });
  if (url === "/api/bring-in") return jsonResponse({ files: [], notes: 0, projectId: 7, projectName: "Kitchen", firstId: null }, 201);
  if (url.startsWith("/api/sample")) return jsonResponse({ items: 30, projectId: 7 }, 201);
  if (url === "/api/download") return zipResponse("PK a file");
  if (url.startsWith("/api/projects/")) return jsonResponse({ id: 7, name: "Pantry" });
  throw new Error(`unexpected request ${method} ${url}`);
}

function exportedCalls(): Array<{ name: string; run: () => Promise<unknown> }> {
  return [
    { name: "session", run: () => api.session() },
    { name: "signIn", run: () => api.signIn("ABCDE12345FGHIJ67890") },
    { name: "deviceCode", run: () => api.deviceCode() },
    { name: "brief", run: () => api.brief(7) },
    { name: "writeBrief", run: () => api.writeBrief(7) },
    { name: "building", run: () => api.building() },
    { name: "buildingAsk", run: () => api.buildingAsk({ ask: "Double it.", projectId: 1, ai: "tool:x", from: null }) },
    { name: "buildingKey", run: () => api.buildingKey("k") },
    { name: "buildingKeyAway", run: () => api.buildingKeyAway() },
    { name: "buildingCode", run: () => api.buildingCode(1, { repo: "sam/shop", branch: null, checks: null }) },
    { name: "buildingCodeAway", run: () => api.buildingCodeAway(1) },
    { name: "buildingThere", run: () => api.buildingThere() },
    { name: "buildingPages", run: () => api.buildingPages("00000000-0000-4000-8000-000000000000") },
    { name: "buildingOne", run: () => api.buildingOne("00000000-0000-4000-8000-000000000000") },
    { name: "buildingDo", run: () => api.buildingDo("00000000-0000-4000-8000-000000000000", "stop") },
    { name: "copies", run: () => api.copies() },
    { name: "copyNow", run: () => api.copyNow() },
    { name: "copyTo", run: () => api.copyTo("/Volumes/Garden") },
    { name: "apps", run: () => api.apps() },
    { name: "appsSet", run: () => api.appsSet({ on: true }) },
    { name: "calendars", run: () => api.calendars() },
    { name: "calendarAdd", run: () => api.calendarAdd({ address: "https://calendar.example/a.ics", name: "" }) },
    { name: "calendarChange", run: () => api.calendarChange("cal-a", { shared: true }) },
    { name: "calendarRead", run: () => api.calendarRead("cal-a") },
    { name: "calendarAway", run: () => api.calendarAway("cal-a") },
    { name: "calendarDays", run: () => api.calendarDays(2, 7) },
    { name: "calendarEvent", run: () => api.calendarEvent("event-a") },
    { name: "pickedAis", run: () => api.pickedAis({ kind: "mail", id: "key-a" }) },
    { name: "mailboxes", run: () => api.mailboxes() },
    { name: "mailboxFind", run: () => api.mailboxFind("sam@field.example") },
    { name: "mailboxAdd", run: () => api.mailboxAdd({ address: "sam@field.example", password: "x" }) },
    { name: "mailboxChange", run: () => api.mailboxChange("mbx-a", { shared: true }) },
    { name: "mailboxRead", run: () => api.mailboxRead("mbx-a") },
    { name: "mailboxCalendars", run: () => api.mailboxCalendars("mbx-a") },
    { name: "mailboxAway", run: () => api.mailboxAway("mbx-a") },
    { name: "recordings", run: () => api.recordings("drains") },
    { name: "recording", run: () => api.recording("rec-a") },
    { name: "recordingNew", run: () => api.recordingNew({ title: "", projectId: null, confidential: false, language: "en", writeUp: true }) },
    { name: "recordingChange", run: () => api.recordingChange("rec-a", { title: "A meeting" }) },
    { name: "recordingDo", run: () => api.recordingDo("rec-a", "write", {}) },
    { name: "recordingKeep", run: () => api.recordingKeep("rec-a", [{ n: 0, text: "x" }]) },
    { name: "recordingSeen", run: () => api.recordingSeen("rec-a") },
    { name: "recordingDelete", run: () => api.recordingDelete("rec-a") },
    { name: "recordingSoundDelete", run: () => api.recordingSoundDelete("rec-a") },
    { name: "speechFetch", run: () => api.speechFetch("en") },
    { name: "speechStop", run: () => api.speechStop() },
    { name: "mailWaiting", run: () => api.mailWaiting(5) },
    { name: "mailOne", run: () => api.mailOne("key-a") },
    { name: "mailPut", run: () => api.mailPut("key-a", "away") },
    { name: "standing", run: () => api.standing() },
    { name: "standingAdd", run: () => api.standingAdd({ ask: "What changed?", web: false, every: "day", day: null, hour: 7, minute: 0, projectId: null, ai: "local" }) },
    { name: "standingFrom", run: () => api.standingFrom("chat-1", 4) },
    { name: "work", run: () => api.work() },
    { name: "workDo", run: () => api.workDo("change:x", "stop") },
    { name: "workMove", run: () => api.workMove("change:x", null) },
    { name: "workHold", run: () => api.workHold(true) },
    { name: "standingChange", run: () => api.standingChange(3, { ask: "x", every: "day", day: null, hour: 7, minute: 0, projectId: null, ai: "local" }) },
    { name: "standingDo", run: () => api.standingDo(3, "run") },
    { name: "across", run: () => api.across() },
    { name: "readAll", run: () => api.readAll() },
    { name: "passkeys", run: () => api.passkeys() },
    { name: "removePasskey", run: () => api.removePasskey("BwgJ") },
    { name: "signOutOthers", run: () => api.signOutOthers() },
    { name: "signOut", run: () => api.signOut() },
    { name: "save", run: () => api.save("The floor is oak.", "note") },
    { name: "undo", run: () => api.undo(9) },
    { name: "search", run: () => api.search("roof") },
    { name: "jobs", run: () => api.jobs("running") },
    { name: "job", run: () => api.job("job-1") },
    { name: "projects", run: () => api.projects() },
    { name: "addProject", run: () => api.addProject("Kitchen") },
    { name: "renameProject", run: () => api.renameProject(7, "Pantry") },
    { name: "lookAtNotes", run: () => api.lookAtNotes([{ name: "a.md", text: "- One" }]) },
    { name: "placeNotes", run: () => api.placeNotes("local", ["Cafe"], [{ text: "One", heading: null, file: "a" }], new AbortController().signal) },
    { name: "checkNotes", run: () => api.checkNotes([{ name: "a.md", text: "- One" }]) },
    { name: "bringIn", run: () => api.bringIn({ files: [], confidential: false, projectId: 7 }) },
    { name: "notices", run: () => api.notices() },
    { name: "noticesOn", run: () => api.noticesOn({ endpoint: "https://push.example/a", p256dh: "a", auth: "b", name: "iPhone" }) },
    { name: "noticesOff", run: () => api.noticesOff() },
    { name: "loadSample", run: () => api.loadSample() },
    { name: "takeOutSample", run: () => api.takeOutSample() },
    { name: "takeOut", run: () => api.takeOut(false) },
  ];
}

test("every exported api call goes only to a relative /api/ path on its own origin with X-AGNTI", async () => {
  const elements = exportedCalls();
  assert.deepEqual(elements.map((entry) => entry.name).sort(), Object.keys(api).sort());

  const calls: Call[] = [];
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ url, init: init ?? {} });
    return successFor(url, method);
  }) as typeof fetch;

  await withFetch(fetchFn, async () => {
    for (const entry of elements) await entry.run();
  });

  assert.deepEqual(calls.map((entry) => `${entry.init.method} ${entry.url}`), [
    "GET /api/session",
    "POST /api/session",
    "POST /api/session/device-code",
    "GET /api/projects/7/brief",
    "POST /api/projects/7/brief",
    "GET /api/building",
    "POST /api/building",
    "PUT /api/building/key",
    "DELETE /api/building/key",
    "PUT /api/building/code/1",
    "DELETE /api/building/code/1",
    "GET /api/building/there",
    "GET /api/building/00000000-0000-4000-8000-000000000000/pages",
    "GET /api/building/00000000-0000-4000-8000-000000000000",
    "POST /api/building/00000000-0000-4000-8000-000000000000/stop",
    "GET /api/backups",
    "POST /api/backups/now",
    "PUT /api/backups",
    "GET /api/mcp/status",
    "PUT /api/mcp",
    "GET /api/calendars",
    "POST /api/calendars",
    "PUT /api/calendars/cal-a",
    "POST /api/calendars/cal-a/read",
    "DELETE /api/calendars/cal-a",
    "GET /api/calendar?days=2&project=7",
    "GET /api/calendar/event-a",
    "GET /api/chat/picked?mail=key-a",
    "GET /api/mailboxes",
    "POST /api/mailboxes/find",
    "POST /api/mailboxes",
    "PUT /api/mailboxes/mbx-a",
    "POST /api/mailboxes/mbx-a/read",
    "POST /api/mailboxes/mbx-a/calendars",
    "DELETE /api/mailboxes/mbx-a",
    "GET /api/recordings?find=drains",
    "GET /api/recordings/rec-a",
    "POST /api/recordings",
    "PUT /api/recordings/rec-a",
    "POST /api/recordings/rec-a/write",
    "POST /api/recordings/rec-a/keep",
    "POST /api/recordings/rec-a/seen",
    "DELETE /api/recordings/rec-a",
    "DELETE /api/recordings/rec-a/sound",
    "POST /api/recordings/speech",
    "DELETE /api/recordings/speech",
    "GET /api/mail?most=5",
    "GET /api/mail/key-a",
    "POST /api/mail/key-a/away",
    "GET /api/standing",
    "POST /api/standing",
    "GET /api/standing/from/chat-1/4",
    "GET /api/work",
    "POST /api/work/do",
    "POST /api/work/move",
    "POST /api/work/hold",
    "POST /api/standing/3/change",
    "POST /api/standing/3/run",
    "GET /api/across",
    "POST /api/across",
    "GET /api/passkeys",
    "DELETE /api/passkeys/BwgJ",
    "DELETE /api/session",
    "DELETE /api/session",
    "POST /api/records",
    "POST /api/records/9/undo",
    "GET /api/search?q=roof",
    "GET /api/jobs?filter=running",
    "GET /api/jobs/job-1",
    "GET /api/projects",
    "POST /api/projects",
    "PUT /api/projects/7",
    "POST /api/bring-in/look",
    "POST /api/bring-in/place",
    "POST /api/bring-in/check",
    "POST /api/bring-in",
    "GET /api/notify",
    "PUT /api/notify",
    "DELETE /api/notify",
    "POST /api/sample",
    "POST /api/sample/take-out",
    "POST /api/download",
  ]);

  for (const entry of calls) {
    assert.ok(entry.url.startsWith("/api/"), entry.url);
    assert.equal(entry.url.includes("://"), false, entry.url);
    assert.equal(entry.url.startsWith("//"), false, entry.url);
    const resolved = new URL(entry.url, APP_ORIGIN);
    assert.equal(resolved.origin, new URL(APP_ORIGIN).origin, entry.url);
    assert.ok(resolved.pathname.startsWith("/api/"), entry.url);
    assert.equal(entry.init.credentials, "same-origin");
    assert.ok(entry.init.signal instanceof AbortSignal);
    const headers = entry.init.headers as Record<string, string>;
    assert.equal(headers["X-AGNTI"], "1", entry.url);
    if (entry.init.body === undefined) {
      assert.equal(headers["Content-Type"], undefined, entry.url);
    } else {
      assert.equal(headers["Content-Type"], "application/json", entry.url);
      assert.doesNotThrow(() => JSON.parse(String(entry.init.body)), entry.url);
    }
  }
});

test("hostile ids and query words stay encoded inside the segment or query they were meant for", async () => {
  const hostile = [
    "../session",
    "1?x=",
    "%2e%2e",
    "1/../../x",
    "//evil.test/x",
    "https://evil.test/x",
    "/api/session",
    "a#b",
    "a\\b",
    "a%2f..%2fadmin",
    "?#",
    "a b",
  ];
  const calls: Call[] = [];
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ url, init: init ?? {} });
    if (url.startsWith("/api/search?")) return jsonResponse({ hits: [] });
    if (url.startsWith("/api/jobs?filter=")) return jsonResponse({ jobs: [] });
    if (url.startsWith("/api/jobs/")) return jsonResponse({ job: job() });
    if (url.endsWith("/undo")) return jsonResponse({ undone: true });
    if (url === "/api/bring-in/check") return jsonResponse({ files: [], notes: 0 });
  if (url === "/api/bring-in") return jsonResponse({ files: [], notes: 0, projectId: 7, projectName: "Kitchen", firstId: null }, 201);
  if (url.startsWith("/api/sample")) return jsonResponse({ items: 30, projectId: 7 }, 201);
  if (url.startsWith("/api/projects/")) return jsonResponse({ id: 7, name: "Pantry" });
    throw new Error(`unexpected ${method} ${url}`);
  }) as typeof fetch;

  await withFetch(fetchFn, async () => {
    for (const value of hostile) {
      await api.job(value);
      await api.search(value);
      await api.jobs(value as unknown as Filter);
      await api.undo(value as unknown as number);
      await api.renameProject(value as unknown as number, "Pantry");
    }
  });

  assert.equal(calls.length, hostile.length * 5);
  hostile.forEach((value, index) => {
    const enc = encodeURIComponent(value);
    const expected = [
      `GET /api/jobs/${enc}`,
      `GET /api/search?q=${enc}`,
      `GET /api/jobs?filter=${enc}`,
      `POST /api/records/${enc}/undo`,
      `PUT /api/projects/${enc}`,
    ];
    const actual = calls.slice(index * 5, index * 5 + 5)
      .map((entry) => `${entry.init.method} ${entry.url}`);
    assert.deepEqual(actual, expected, value);
    for (const entry of calls.slice(index * 5, index * 5 + 5)) {
      assert.ok(entry.url.startsWith("/api/"), entry.url);
      const resolved = new URL(entry.url, APP_ORIGIN);
      assert.equal(resolved.origin, new URL(APP_ORIGIN).origin, entry.url);
      assert.equal(`${resolved.pathname}${resolved.search}`, entry.url, entry.url);
    }
  });
});

test("an id of .. or . is encoded or refused before the call so the path stays the one meant", async () => {
  const calls: string[] = [];
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push(String(input));
    return successFor(String(input), init?.method ?? "GET");
  }) as typeof fetch;

  await withFetch(fetchFn, async () => {
    await assert.rejects(api.job(".."));
    await assert.rejects(api.job("."));
    await assert.rejects(api.undo(".." as unknown as number));
    await assert.rejects(api.renameProject(".." as unknown as number, "Pantry"));
    await assert.rejects(api.undo(0));
    await assert.rejects(api.undo(1.5));
    await assert.rejects(api.renameProject(-1, "Pantry"));
  });

  assert.equal(calls.length, 0);
});

test("changing calls use their method, send JSON only with a body, and keep confidential only when true", async () => {
  const calls: Call[] = [];
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ url, init: init ?? {} });
    return successFor(url, method);
  }) as typeof fetch;

  await withFetch(fetchFn, async () => {
    await api.signIn("ABCDE12345FGHIJ67890");
    await api.save("plain", "note");
    await api.save("private", "decision", true);
    await api.save("also plain", "fact", false);
    await api.undo(4);
    await api.addProject("Kitchen", "personal");
    await api.renameProject(4, "Pantry");
    await api.signOut();
  });

  assert.deepEqual(calls.map((entry) => `${entry.init.method} ${entry.url}`), [
    "POST /api/session",
    "POST /api/records",
    "POST /api/records",
    "POST /api/records",
    "POST /api/records/4/undo",
    "POST /api/projects",
    "PUT /api/projects/4",
    "DELETE /api/session",
  ]);
  const json = { "X-AGNTI": "1", "Content-Type": "application/json" };
  const bare = { "X-AGNTI": "1" };
  assert.deepEqual(JSON.parse(String(calls[0]?.init.body)), { code: "ABCDE12345FGHIJ67890" });
  assert.deepEqual(JSON.parse(String(calls[1]?.init.body)), { text: "plain", kind: "note" });
  assert.deepEqual(JSON.parse(String(calls[2]?.init.body)), { text: "private", kind: "decision", confidential: true });
  assert.deepEqual(JSON.parse(String(calls[3]?.init.body)), { text: "also plain", kind: "fact" });
  assert.deepEqual(JSON.parse(String(calls[5]?.init.body)), { name: "Kitchen", life: "personal" });
  assert.deepEqual(JSON.parse(String(calls[6]?.init.body)), { name: "Pantry" });
  assert.deepEqual(calls[0]?.init.headers, json);
  assert.deepEqual(calls[1]?.init.headers, { ...json, "X-AGNTI-Save": new Headers(calls[1]?.init.headers).get("X-AGNTI-Save") });
  assert.deepEqual(calls[2]?.init.headers, { ...json, "X-AGNTI-Save": new Headers(calls[2]?.init.headers).get("X-AGNTI-Save") });
  assert.deepEqual(calls[4]?.init.headers, bare);
  assert.deepEqual(calls[5]?.init.headers, json);
  assert.deepEqual(calls[6]?.init.headers, json);
  assert.deepEqual(calls[7]?.init.headers, bare);
  for (const index of [4, 7]) assert.equal(calls[index]?.init.body, undefined);
});

test("a 401 on any call signs out once, rejects once and never retries; a sign-in refusal does not sign out", async () => {
  let calls = 0;
  const fetchFn = (async () => {
    calls += 1;
    return jsonResponse({ error: "Please sign in again." }, 401);
  }) as typeof fetch;

  await withFetch(fetchFn, async () => {
    for (const entry of exportedCalls()) {
      calls = 0;
      let signedOutCalls = 0;
      const off = onSignedOut(() => {
        signedOutCalls += 1;
      });
      try {
        let promise: Promise<unknown> | undefined;
        assert.doesNotThrow(() => {
          promise = entry.run();
        }, entry.name);
        assert.ok(promise instanceof Promise, entry.name);
        await assert.rejects(promise, (error: unknown) => {
          assert.ok(error instanceof ApiError, entry.name);
          assert.equal(error.status, 401, entry.name);
          assert.equal(error.message, "Please sign in again.", entry.name);
          return true;
        });
        assert.equal(calls, 1, `${entry.name} must not retry`);
        assert.equal(signedOutCalls, entry.name === "signIn" ? 0 : 1, entry.name);
      } finally {
        off();
      }
    }
  });
});

test("a 401 burst signs out once and a later burst signs out once again", async () => {
  let calls = 0;
  let signedOutCalls = 0;
  const off = onSignedOut(() => {
    signedOutCalls += 1;
  });
  const fetchFn = (async () => {
    calls += 1;
    return jsonResponse({ error: "Please sign in again." }, 401);
  }) as typeof fetch;

  try {
    await withFetch(fetchFn, async () => {
      const first = await Promise.allSettled([
        api.projects(),
        api.projects(),
        api.jobs("running"),
        api.renameProject(7, "Pantry"),
      ]);
      assert.equal(first.every((result) => result.status === "rejected"), true);
      assert.equal(calls, 4);
      assert.equal(signedOutCalls, 1);

      const second = await Promise.allSettled([api.search("roof"), api.session()]);
      assert.equal(second.every((result) => result.status === "rejected"), true);
      assert.equal(calls, 6);
      assert.equal(signedOutCalls, 2);
    });
  } finally {
    off();
  }
});

test("non-JSON, empty and wrong-shape replies give plain errors without throwing out of any call", async () => {
  let nextResponse: () => Response = () => jsonResponse({});
  const fetchFn = (async () => nextResponse()) as typeof fetch;
  const cases: Array<{ name: string; make: () => Response; status: number }> = [
    {
      name: "plain text",
      make: () => new Response("plain text", { status: 200, headers: { "Content-Type": "text/plain" } }),
      status: 200,
    },
    { name: "empty 204", make: () => new Response(null, { status: 204 }), status: 204 },
    { name: "wrong shape", make: () => jsonResponse({}, 200), status: 200 },
  ];

  await withFetch(fetchFn, async () => {
    for (const entry of exportedCalls()) {
      for (const testCase of cases) {
        nextResponse = testCase.make;
        let promise: Promise<unknown> | undefined;
        assert.doesNotThrow(() => {
          promise = entry.run();
        }, `${entry.name} ${testCase.name}`);
        assert.ok(promise instanceof Promise, `${entry.name} ${testCase.name}`);
        await assert.rejects(promise, (error: unknown) => {
          assert.ok(error instanceof ApiError, `${entry.name} ${testCase.name}`);
          assert.equal(error.message, UNREADABLE, `${entry.name} ${testCase.name}`);
          assert.equal(error.status, testCase.status, `${entry.name} ${testCase.name}`);
          return true;
        });
      }
    }
  });
});

test("a reply whose json() rejects or whose fields throw gives plain words and not the raw error", async () => {
  const throwingPayload = {};
  Object.defineProperty(throwingPayload, "error", {
    enumerable: true,
    get() {
      throw new Error("raw field error");
    },
  });
  const responses: Array<{ name: string; response: () => unknown; run: () => Promise<unknown>; words: string; status: number }> = [
    {
      name: "json throws on success",
      response: () => ({ ok: true, status: 200, json: async () => { throw new Error("raw json error"); } }),
      run: () => api.renameProject(7, "Pantry"),
      words: UNREADABLE,
      status: 200,
    },
    {
      name: "json throws on failure",
      response: () => ({ ok: false, status: 500, json: async () => { throw new Error("raw json error"); } }),
      run: () => api.projects(),
      words: "Something went wrong in AGNTI. Try again in a moment.",
      status: 500,
    },
    {
      name: "error getter throws",
      response: () => ({ ok: false, status: 400, json: async () => throwingPayload }),
      run: () => api.projects(),
      words: "Something went wrong in AGNTI. Try again in a moment.",
      status: 400,
    },
    {
      name: "reply field getter throws",
      response: () => ({
        ok: true,
        status: 200,
        json: async () => ({
          get item(): never {
            throw new Error("raw field error");
          },
          undoUntil: "2026-12-20T10:05:00.000Z",
        }),
      }),
      run: () => api.save("word", "note"),
      words: UNREADABLE,
      status: 200,
    },
  ];

  for (const entry of responses) {
    const fetchFn = (async () => entry.response() as Response) as typeof fetch;
    await withFetch(fetchFn, async () => {
      await assert.rejects(entry.run(), (error: unknown) => {
        assert.ok(error instanceof ApiError, entry.name);
        assert.equal(error.message, entry.words, entry.name);
        assert.equal(error.status, entry.status, entry.name);
        assert.doesNotMatch(error.message, /raw /, entry.name);
        return true;
      });
    });
  }
});

test("a reply that never arrives or never finishes stops at the time limit for every call", async (t) => {
  const signals: AbortSignal[] = [];
  let calls = 0;
  let method = "GET";
  const fetchFn = (async (_input: string | URL | Request, init?: RequestInit) => {
    calls += 1;
    method = init?.method ?? "GET";
    if (init?.signal instanceof AbortSignal) signals.push(init.signal);
    return new Promise<Response>(() => {});
  }) as typeof fetch;
  let signedOutCalls = 0;
  const off = onSignedOut(() => {
    signedOutCalls += 1;
  });

  t.mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await withFetch(fetchFn, async () => {
      for (const entry of exportedCalls()) {
        const before = calls;
        const promise = entry.run();
        const rejection = assert.rejects(promise, (error: unknown) => {
          assert.ok(error instanceof Error, entry.name);
          assert.equal(error.message, method === "GET" || ["save", "standingAdd", "takeOut"].includes(entry.name) ? TIMED_OUT : TIMED_OUT_CHANGE, entry.name);
          assert.equal(error instanceof ApiError, false, entry.name);
          return true;
        });
        t.mock.timers.tick(entry.name === "takeOut" ? TAKE_OUT_TIMEOUT_MS : entry.name === "placeNotes" ? PLACE_TIMEOUT_MS : ["lookAtNotes", "checkNotes", "bringIn", "buildingDo", "buildingPages", "workDo"].includes(entry.name) ? BRING_IN_TIMEOUT_MS : ["workHold", "buildingKey", "buildingCode", "buildingThere", "copyNow", "copyTo", "calendarAdd", "calendarRead", "mailboxAdd", "mailboxChange", "mailboxRead", "mailboxCalendars"].includes(entry.name) ? CALENDAR_TIMEOUT_MS : API_TIMEOUT_MS);
        await rejection;
        assert.equal(calls, before + 1, entry.name);
      }
    });
    assert.equal(signedOutCalls, 0);
    assert.equal(signals.length, exportedCalls().length);
    assert.equal(signals.every((signal) => signal.aborted), true);
  } finally {
    off();
    t.mock.timers.reset();
  }
});

test("a reply body that never finishes stops at the time limit with plain words and an aborted signal", async (t) => {
  let calls = 0;
  let signal: AbortSignal | null = null;
  const hangingBody = new Response(new ReadableStream({ start() {} }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
  const fetchFn = (async (_input: string | URL | Request, init?: RequestInit) => {
    calls += 1;
    if (init?.signal instanceof AbortSignal) signal = init.signal;
    return hangingBody;
  }) as typeof fetch;

  t.mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await withFetch(fetchFn, async () => {
      const promise = api.renameProject(7, "Pantry");
      const rejection = assert.rejects(promise, { message: TIMED_OUT_CHANGE });
      t.mock.timers.tick(API_TIMEOUT_MS);
      await rejection;
    });
    assert.equal(calls, 1);
    assert.equal(signal?.aborted, true);
  } finally {
    t.mock.timers.reset();
  }
});

test("a network failure gives plain words for every call without a raw throw, retry or sign-out", async () => {
  for (const mode of ["sync throw", "rejected promise"]) {
    let calls = 0;
    let signedOutCalls = 0;
    const off = onSignedOut(() => {
      signedOutCalls += 1;
    });
    const fetchFn = ((_input: string | URL | Request, _init?: RequestInit) => {
      calls += 1;
      if (mode === "sync throw") throw new TypeError("Failed to fetch");
      return Promise.reject(new TypeError("Failed to fetch"));
    }) as unknown as typeof fetch;
    try {
      await withFetch(fetchFn, async () => {
        for (const entry of exportedCalls()) {
          const before = calls;
          let promise: Promise<unknown> | undefined;
          assert.doesNotThrow(() => {
            promise = entry.run();
          }, `${mode} ${entry.name}`);
          assert.ok(promise instanceof Promise, `${mode} ${entry.name}`);
          await assert.rejects(promise, (error: unknown) => {
            assert.ok(error instanceof Error, `${mode} ${entry.name}`);
            assert.equal(error.message, UNREACHABLE, `${mode} ${entry.name}`);
            assert.equal(error instanceof ApiError, false, `${mode} ${entry.name}`);
            return true;
          });
          assert.equal(calls, before + 1, `${mode} ${entry.name}`);
        }
      });
      assert.equal(signedOutCalls, 0, mode);
    } finally {
      off();
    }
  }
});

test("while offline every exported call is refused with plain words before fetch is made", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  let calls = 0;
  Object.defineProperty(globalThis, "navigator", {
    value: { onLine: false },
    configurable: true,
  });
  try {
    const fetchFn = (async () => {
      calls += 1;
      return jsonResponse({ signedIn: true });
    }) as typeof fetch;
    await withFetch(fetchFn, async () => {
      for (const entry of exportedCalls()) {
        let promise: Promise<unknown> | undefined;
        assert.doesNotThrow(() => {
          promise = entry.run();
        }, entry.name);
        assert.ok(promise instanceof Promise, entry.name);
        await assert.rejects(promise, (error: unknown) => {
          assert.ok(error instanceof Error, entry.name);
          assert.equal(error.message, OFFLINE, entry.name);
          assert.equal(error instanceof ApiError, false, entry.name);
          return true;
        });
      }
    });
    assert.equal(calls, 0);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "navigator", descriptor);
    else delete (globalThis as { navigator?: unknown }).navigator;
  }
});

test("nothing from a success, failure, 401, malformed reply, network failure or timeout reaches the console", async (t) => {
  const recorded: unknown[] = [];
  const names = ["log", "info", "warn", "error", "debug", "trace"] as const;
  const original = names.map((name) => [name, console[name]] as const);
  for (const name of names) {
    (console as unknown as Record<string, (...args: unknown[]) => void>)[name] = (...args: unknown[]) => {
      recorded.push([name, ...args]);
    };
  }

  const hostileName = "line\nwith \u001b[31mred\u001b[0m and %s";
  const hostileError = "bad\nline \u001b[31mwith console words\u001b[0m";
  try {
    await withFetch(
      (async () => jsonResponse({ projects: [project({ name: hostileName })] })) as typeof fetch,
      async () => {
        const reply = await api.projects();
        assert.equal(reply.projects[0]?.name, hostileName);
      },
    );
    await withFetch(
      (async () => jsonResponse({ error: hostileError }, 500)) as typeof fetch,
      async () => {
        await assert.rejects(api.projects(), { message: hostileError });
      },
    );
    let signedOutCalls = 0;
    const off = onSignedOut(() => {
      signedOutCalls += 1;
    });
    try {
      await withFetch(
        (async () => jsonResponse({ error: "sign in first" }, 401)) as typeof fetch,
        async () => {
          await assert.rejects(api.projects(), { message: "You're signed out. Sign in again to continue." });
        },
      );
      assert.equal(signedOutCalls, 1);
    } finally {
      off();
    }
    await withFetch(
      (async () => new Response("not json", { status: 200 })) as typeof fetch,
      async () => {
        await assert.rejects(api.projects(), { message: UNREADABLE });
      },
    );
    await withFetch(
      (async () => {
        throw new Error("network words");
      }) as typeof fetch,
      async () => {
        await assert.rejects(api.projects(), { message: UNREACHABLE });
      },
    );

    t.mock.timers.enable({ apis: ["setTimeout"] });
    try {
      await withFetch(
        (async () => new Promise<Response>(() => {})) as typeof fetch,
        async () => {
          const promise = api.renameProject(7, "Pantry");
          const rejection = assert.rejects(promise, { message: TIMED_OUT_CHANGE });
          t.mock.timers.tick(API_TIMEOUT_MS);
          await rejection;
        },
      );
    } finally {
      t.mock.timers.reset();
    }
  } finally {
    for (const [name, fn] of original) {
      (console as unknown as Record<string, unknown>)[name] = fn;
    }
    globalThis.fetch = realFetch;
  }

  assert.deepEqual(recorded, []);
});

test("everything as one file: whole, named and counted, or plain words on why not", async () => {
  const bodies: unknown[] = [], parts: number[][] = [];
  const answer = (make: () => Response): typeof fetch => (async (_url: unknown, init?: RequestInit) => { bodies.push(JSON.parse(String(init?.body))); return make(); }) as typeof fetch;
  await withFetch(answer(() => zipResponse("PK a file")), async () => {
    const out = await api.takeOut(true, undefined, (got, all) => parts.push([got, all]));
    assert.equal(await out.file.text(), "PK a file");
    assert.equal(out.file.type, "application/zip");
    assert.equal(out.name, "agnti-2027-01-03.zip");
    assert.deepEqual(out.holds, { notes: 3, chats: 1, leftOut: 2 });
    assert.deepEqual(parts, [[9, 9]]);
    await api.takeOut(false);
    assert.deepEqual(bodies, [{ confidential: true }, { confidential: false }]);
  });
  await withFetch(answer(() => zipResponse("PK a", { "Content-Length": "9" })), async () => {
    await assert.rejects(api.takeOut(false), { message: "The line dropped before the whole file was here. Try again." });
  });
  await withFetch(answer(() => zipResponse("PK a file", { "Content-Disposition": 'attachment; filename="../x.sh"' })), async () => {
    await assert.rejects(api.takeOut(false), { message: UNREADABLE });
  });
  await withFetch(answer(() => jsonResponse({ error: "The computer AGNTI runs on has no room left for the file." }, 507)), async () => {
    await assert.rejects(api.takeOut(false), { message: "The computer AGNTI runs on has no room left for the file." });
  });
  let given: AbortSignal | undefined;
  await withFetch((async (_url: unknown, init?: RequestInit) => { given = init?.signal ?? undefined; return new Promise<Response>(() => {}); }) as typeof fetch, async () => {
    const stop = new AbortController(), asked = assert.rejects(api.takeOut(false, stop.signal));
    stop.abort();
    await asked;
    assert.equal(given?.aborted, true, "the server is told, and ends the making");
  });
});
