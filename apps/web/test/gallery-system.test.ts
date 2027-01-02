// The made-up states of System for the gallery: each is a reply the app would take, and ends as the kind of page its name says.
import test from "node:test";
import assert from "node:assert/strict";
import { allStates as states, notesStates, searchQueries } from "../src/gallery/system-data.ts";
import { fetchFromGallery } from "../src/gallery/fake-fetch.ts";
import { parseApps, parseCopies } from "../src/own-notes-model.ts";
import { getSystem } from "../src/system-api.ts";
import { systemHub } from "../src/system-hub-model.ts";
import { SYSTEM_ERROR_TITLE, SYSTEM_OFFLINE_TITLE, filterSystemGroups, isSetting, isSystemReply, systemSurface } from "../src/system-model.ts";
import type { SystemReply, SystemSurfaceState, SystemView } from "../src/system-model.ts";

type State = (typeof states)[number];
const NOW = new Date("2026-12-20T10:00:00.000Z");
const named = (name: string): State => { const s = states.find((x) => x.state === name); assert.ok(s, name); return s; };

async function surface(state: State): Promise<SystemSurfaceState> {
  const only = state.replies["GET /api/system"]!, online = !("fail" in only);
  if ("wait" in only) return systemSurface({ online, loading: true, error: null, reply: null, now: NOW });
  try { return systemSurface({ online, loading: false, error: null, reply: await getSystem((url, init) => fetchFromGallery(state.replies, url, init)), now: NOW }); }
  catch (e) { return systemSurface({ online, loading: false, error: (e as Error).message, reply: null, now: NOW }); }
}
async function ready(name: string): Promise<SystemView> { const s = await surface(named(name)); assert.equal(s.kind, "ready", name); return (s as { view: SystemView }).view; }

test("every state has its own name, a plain note and its own picture, and one leads", () => {
  assert.equal(new Set(states.map((s) => s.state)).size, states.length);
  assert.deepEqual(states.filter((s) => s.lead === true).map((s) => s.state), ["All well"]);
  for (const s of states) { assert.equal(s.surface, "System"); assert.match(s.note ?? "", /^[A-Z][^!]*\.$/, s.state); assert.ok("GET /api/system" in s.replies, s.state); }
});

test("every made-up reply that succeeds is one the app would take, and keeps secrets and money in order", () => {
  for (const s of states) for (const [key, reply] of Object.entries(s.replies)) {
    if ("wait" in reply || "fail" in reply || reply.status >= 400) continue;
    const label = `${s.state}: ${key}`;
    assert.doesNotMatch(JSON.stringify(reply.body), /[$€]/, `${label}: money in pounds`);
    if (key === "GET /api/mcp/status") { assert.notEqual(parseApps(reply.body), null, label); continue; }
    if (key === "GET /api/backups") { assert.notEqual(parseCopies(reply.body), null, label); continue; }
    if (key !== "GET /api/system") { assert.equal(isSetting(reply.body), true, label); continue; }
    assert.equal(isSystemReply(reply.body), true, label);
    const body = reply.body as SystemReply;
    assert.equal(body.parts.length, 7, label);
    assert.ok((body.running ?? []).length >= 8, label);
    for (const one of body.settings) assert.ok(!one.secret || one.value === null, one.name);
    for (const at of [body.status.startedAt, body.status.lastBackup, ...body.status.workers.map((w) => w.checkedAt)]) if (at !== null) assert.ok(Math.abs(Date.parse(at) - NOW.getTime()) < 7 * 86_400_000, label);
  }
});

test("every state ends at the kind its name says", async () => {
  const kinds: Record<string, SystemSurfaceState["kind"]> = { Loading: "loading", Error: "error", Offline: "offline" };
  for (const s of states) assert.equal((await surface(s)).kind, kinds[s.state] ?? "ready", s.state);
  const [error, offline] = [await surface(named("Error")), await surface(named("Offline"))];
  assert.deepEqual([error.kind === "error" && [error.title, error.reason], offline.kind === "offline" && offline.title], [[SYSTEM_ERROR_TITLE, "The system status could not be loaded."], SYSTEM_OFFLINE_TITLE]);
});

test("each state shows what its name says", async () => {
  const sentence = async (name: string): Promise<string> => systemHub(await ready(name)).sentence;
  const off = async (name: string): Promise<string[]> => (await ready(name)).running.filter((r) => r.tone === "off").map((r) => r.key);
  assert.deepEqual([await sentence("All well"), await sentence("Chat model unreachable"), await sentence("Record problem"), await sentence("Overview, needs a look"), await sentence("Many things to look at")],
    ["Everything is working.", "1 thing needs a look.", "1 thing needs a look.", "2 things need a look.", "5 things need a look."]);
  assert.ok((await off("No chat model")).includes("local"));
  assert.ok((await off("Nothing turned on yet")).length >= 7);
  assert.equal((await ready("Workshop not set up")).running.some((r) => r.key === "second"), false);
  assert.deepEqual([(await ready("No workers connected")).workers.length, (await ready("One worker")).workers.length, (await ready("Many workers")).workers.length >= 8], [0, 1, true]);
  assert.ok((await ready("Long names")).workers.some((w) => w.name.length > 60));
  assert.deepEqual(filterSystemGroups((await ready("Nothing found")).groups, searchQueries["Nothing found"]!), []);
});

test("Your notes is shown before the first copy, with and without another disk, and with another app let in", () => {
  const seen = notesStates.map((s) => [s.replies["GET /api/backups"], s.replies["GET /api/mcp/status"]].map((r) => (r !== undefined && "status" in r && r.status < 400 ? r.body : null)));
  const copies = seen.map(([c]) => (c === null ? null : parseCopies(c))), apps = seen.map(([, a]) => parseApps(a));
  assert.ok(copies.some((c) => c?.lastAt === null) && copies.some((c) => c?.other.here === true) && copies.some((c) => c?.other.problem != null) && copies.includes(null));
  assert.ok(apps.some((a) => a?.on === true) && apps.some((a) => a?.on === false) && apps.some((a) => a?.byFile === true));
});
