import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/http/server.ts";
import { RecordStore } from "../src/record/record.ts";
import { exportAll } from "../src/record/export-all.ts";
import { Conversations } from "../src/chat/conversations.ts";
import type { Answerer } from "../src/ais/answerer.ts";
import { Listener, NOT_HEARD, SILENT_MS } from "../src/recordings/listener.ts";
import { RecordingDesk, fullDay, isPlainName, plainName } from "../src/recordings/routes.ts";
import { NO_SOUND, RecordingStore, SOUND_DAYS } from "../src/recordings/store.ts";
import { NOTHING_CAME, READS, question, readOutcomes, readings, recordingPicked, together } from "../src/recordings/writer.ts";
import type { SpeechPart, Word } from "../src/recordings/adapters/speech.ts";
import { BYTES_A_SECOND, clockOf, lengthWords, paragraphsOf } from "../../../packages/shared/src/recording.ts";

const folder = (t: { after: (f: () => void) => void }): string => { const dir = mkdtempSync(join(tmpdir(), "agnti-rec-")); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; };

/** Hears one word for each second: the number that second is made of. So nothing can be lost, doubled or moved without being seen. */
function standIn(o: { failAt?: () => boolean; ready?: () => boolean } = {}) {
  const box = { opened: 0, hints: "", asked: [] as string[] };
  const speech: SpeechPart = {
    view: () => ({ name: "Stand-in", page: "", site: "", languages: [{ id: "en", name: "English", ready: o.ready?.() ?? true, size: 0 }], fetching: null, wrong: null }),
    ready: () => o.ready?.() ?? true, fetch: (l) => { box.asked.push(l); return { ok: true }; }, stop: () => {}, close: async () => {},
    open: async (_l, hints) => {
      box.opened++; box.hints = hints;
      let rest = Buffer.alloc(0), at = 0;
      const take = (all: boolean): Word[] => { const out: Word[] = []; while (rest.length >= BYTES_A_SECOND || (all && rest.length > 0)) { out.push({ text: `w${rest.readInt16LE(0)}`, start: at, end: at + 1 }); at++; rest = rest.subarray(BYTES_A_SECOND); } return out; };
      return { hear: async (s) => { if (o.failAt?.()) throw new Error("broken"); rest = Buffer.concat([rest, s]); return take(false).slice(0); }, end: async () => take(true), drop: () => {} };
    },
  };
  return { speech, box };
}
const seconds = (from: number, n: number): Buffer => Buffer.concat(Array.from({ length: n }, (_, i) => { const b = Buffer.alloc(BYTES_A_SECOND); for (let k = 0; k < b.length; k += 2) b.writeInt16LE(from + i, k); return b; }));
const said = (p: { text: string }[]): string => p.map((x) => x.text).join(" ");

const WROTE = "TITLE: The garden room plans\nABOUT: They went through the plans. [1]\nDECIDED: The roof will be green. [1]\n- **PROMISED:** Tom sends the drawings by Friday. [1]\nOPEN: Who pays for the drains? [1]\nDECIDED: Nothing I can point at.\nOPEN: What about the moon? [99]";
const ai = (o: Partial<Answerer> & { write?: () => string } = {}): Answerer & { got: string[] } => {
  const got: string[] = [];
  return { id: "tool:x", name: "Company AI", outside: true, notes: true, model: "m", pictures: false, words: () => "It did not answer.", stream: async function* (m) { got.push(m.map((x) => String(x.content)).join("\n")); yield (o.write ?? (() => WROTE))(); }, ...o, got } as Answerer & { got: string[] };
};

function kit(t: Parameters<typeof folder>[0], o: { ai?: Answerer; own?: Answerer; speech?: ReturnType<typeof standIn> } = {}) {
  const dir = folder(t), store = new RecordStore({ path: join(dir, "record.db") }), box = { now: new Date("2027-01-05T10:00:00Z"), held: false, told: [] as string[] };
  t.after(() => store.close());
  const recordings = new RecordingStore(store.db, dir, () => box.now), s = o.speech ?? standIn();
  const chosen = o.ai ?? ai();
  const make = () => {
    const listener: Listener = new Listener({ store: recordings, speech: s.speech, now: () => box.now, hints: () => "Garden room", heard: (id) => desk.heard(id) });
    const desk: RecordingDesk = new RecordingDesk({ store, recordings, speech: s.speech, listener, now: () => box.now, dataDir: dir, held: () => box.held, chosen: () => ({ ok: true, answerer: chosen }),
      fallback: () => (o.own === undefined ? { ok: false, id: "local", name: "", reason: "There is no local AI." } : { ok: true, answerer: o.own }), counted: (a) => a, tell: (went, id) => box.told.push(`${went} ${id.length}`) });
    return { listener, desk };
  };
  let on = make();
  const call = async (method: string, path: string, body: Record<string, unknown> | Buffer = {}): Promise<{ status: number; body: any }> => {
    const [p, q = ""] = path.split("?");
    const r = await on.desk.route(method, `/api/recordings${p}`, new URLSearchParams(q), async (keys) => (Object.keys(body).every((k) => keys.includes(k)) ? body as Record<string, unknown> : "not known"), async () => body as Buffer);
    return r === null ? { status: 404, body: null } : { status: r.status, body: JSON.parse(JSON.stringify(r.body)) };
  };
  const settle = async (): Promise<void> => { await on.listener.settled(); await on.desk.settled(); };
  const begin = async (more: Record<string, unknown> = {}): Promise<string> => (await call("POST", "", { confidential: false, language: "en", writeUp: true, ...more })).body.id as string;
  return { dir, store, recordings, box, call, settle, begin, s, chosen, restart: async () => { await on.listener.close(); on = make(); on.listener.wake(); }, on: () => on };
}

test("sound becomes words as it comes, and what is sent twice or out of turn is kept once and in order", async (t) => {
  const k = kit(t), id = await k.begin();
  assert.deepEqual((await k.call("POST", `/${id}/sound?at=0`, seconds(1, 6))).body, { size: 6 * BYTES_A_SECOND, ended: false });
  await k.settle();
  let v = (await k.call("GET", `/${id}`)).body;
  assert.equal(v.state, "recording"); assert.equal(said(v.paragraphs), "w1 w2 w3 w4 w5"); assert.equal(v.heard, 5); assert.equal(v.seconds, 6);
  // The answer to a piece was lost, so it comes again with what followed.
  assert.equal((await k.call("POST", `/${id}/sound?at=${4 * BYTES_A_SECOND}`, seconds(5, 4))).body.size, 8 * BYTES_A_SECOND);
  // One that is ahead of its turn is not taken, and the answer says from where to go on.
  assert.equal((await k.call("POST", `/${id}/sound?at=${20 * BYTES_A_SECOND}`, seconds(21, 1))).body.size, 8 * BYTES_A_SECOND);
  assert.equal((await k.call("POST", `/${id}/sound?at=-2`, seconds(1, 1))).status, 400);
  await k.call("POST", `/${id}/sound?at=${8 * BYTES_A_SECOND}`, seconds(9, 4));
  await k.call("POST", `/${id}/end`); await k.settle();
  v = (await k.call("GET", `/${id}`)).body;
  assert.equal(said(v.paragraphs), "w1 w2 w3 w4 w5 w6 w7 w8 w9 w10 w11 w12"); assert.equal(v.state, "ready"); assert.equal(v.seconds, 12);
  assert.equal(k.s.box.opened, 1); assert.equal(k.s.box.hints, "Garden room");
  const late = await k.call("POST", `/${id}/sound?at=${12 * BYTES_A_SECOND}`, seconds(13, 1));
  assert.equal(late.status, 409); assert.equal(late.body.ended, true);
  assert.deepEqual(k.box.told, ["ready 22"]);
});

test("a restart in the middle loses nothing: it listens again from the sound that is kept", async (t) => {
  const k = kit(t), id = await k.begin();
  await k.call("POST", `/${id}/sound?at=0`, seconds(1, 7)); await k.settle();
  await k.restart(); await k.settle();
  assert.equal(said((await k.call("GET", `/${id}`)).body.paragraphs), "w1 w2 w3 w4 w5");
  await k.call("POST", `/${id}/sound?at=${7 * BYTES_A_SECOND}`, seconds(8, 2));
  await k.call("POST", `/${id}/end`); await k.settle();
  assert.equal(said((await k.call("GET", `/${id}`)).body.paragraphs), "w1 w2 w3 w4 w5 w6 w7 w8 w9");
});

test("the end can come with the last piece, and only when nothing before it is missing", async (t) => {
  const k = kit(t), id = await k.begin({ writeUp: false, at: "2026-11-03T09:00:00.000Z" });
  assert.equal((await k.call("GET", `/${id}`)).body.at, "2026-11-03T09:00:00.000Z"); assert.match((await k.call("GET", `/${id}`)).body.title, /3rd of November/);
  assert.equal((await k.call("POST", `/${id}/sound?at=${BYTES_A_SECOND}&end=1`, seconds(2, 1))).body.ended, false);
  assert.equal((await k.call("POST", `/${id}/sound?at=0&end=1`, seconds(1, 2))).body.ended, true); await k.settle();
  assert.equal(said((await k.call("GET", `/${id}`)).body.paragraphs), "w1 w2");
  assert.equal((await k.call("POST", "", { confidential: false, language: "en", writeUp: false, at: "2099-01-01T00:00:00Z" })).status, 400);
});

test("one that no sound comes to any more ends by itself, and what was recorded is kept", async (t) => {
  const k = kit(t), id = await k.begin();
  await k.call("POST", `/${id}/sound?at=0`, seconds(1, 3)); await k.settle();
  k.on().listener.silent(); assert.equal((await k.call("GET", `/${id}`)).body.state, "recording");
  k.box.now = new Date(k.box.now.getTime() + SILENT_MS); k.on().listener.silent(); await k.settle();
  assert.equal(said((await k.call("GET", `/${id}`)).body.paragraphs), "w1 w2 w3");
  // After a start nobody knows when the last came, so it gets the same time again.
  const other = await k.begin(); await k.restart();
  k.on().listener.silent(); assert.equal(k.recordings.get(other)!.endedAt, null);
  k.box.now = new Date(k.box.now.getTime() + SILENT_MS); k.on().listener.silent(); await k.settle();
  assert.notEqual(k.recordings.get(other)!.heardAt, null);
});

test("sound goes after its days also when its words were never made, and can be deleted before", async (t) => {
  const k = kit(t, { speech: standIn({ ready: () => false }) }), a = await k.begin(), b = await k.begin();
  for (const id of [a, b]) { await k.call("POST", `/${id}/sound?at=0`, seconds(1, 3)); }
  assert.equal((await k.call("DELETE", `/${a}/sound`)).status, 409);
  for (const id of [a, b]) await k.call("POST", `/${id}/end`);
  await k.settle();
  assert.equal((await k.call("DELETE", `/${a}/sound`)).status, 200); assert.equal((await k.call("GET", `/${a}`)).body.problem, NO_SOUND); assert.equal((await k.call("GET", `/${a}`)).body.state, "ready");
  k.box.now = new Date(k.box.now.getTime() + SOUND_DAYS * 24 * 3_600_000); assert.equal(k.recordings.tidy(), 1);
  assert.deepEqual(readdirSync(join(k.dir, "recordings")), []); assert.equal((await k.call("GET", `/${b}`)).body.problem, NO_SOUND);
});

test("a rest is no end while the device says that it is still there, and what was kept is not offered again when it goes on", async (t) => {
  const k = kit(t), id = await k.begin(), half = SILENT_MS * 0.6, later = (): void => { k.box.now = new Date(k.box.now.getTime() + half); };
  await k.call("POST", `/${id}/sound?at=0`, seconds(1, 6)); await k.settle();
  for (let i = 0; i < 4; i++) { later(); assert.equal((await k.call("POST", `/${id}/sound?at=${6 * BYTES_A_SECOND}`, Buffer.alloc(0))).body.size, 6 * BYTES_A_SECOND); k.on().listener.silent(); await k.settle(); }
  assert.equal((await k.call("GET", `/${id}`)).body.state, "recording");
  later(); later(); k.on().listener.silent(); await k.settle();
  await k.call("POST", `/${id}/keep`, { keep: [{ n: 1, text: "The roof will be green." }] });
  await k.call("POST", `/${id}/sound?at=${6 * BYTES_A_SECOND}`, seconds(7, 2)); await k.call("POST", `/${id}/end`); await k.settle();
  const { outcomes } = (await k.call("GET", `/${id}`)).body;
  assert.equal(outcomes.filter((o: any) => o.part === "decided").length, 1); assert.equal(outcomes.filter((o: any) => o.item !== null).length, 1);
});

test("when the line was away for so long that it was taken to be over, it goes on and nothing is lost", async (t) => {
  const k = kit(t), id = await k.begin();
  await k.call("POST", `/${id}/sound?at=0`, seconds(1, 6)); await k.settle();
  k.box.now = new Date(k.box.now.getTime() + SILENT_MS); k.on().listener.silent(); await k.settle();
  assert.equal((await k.call("GET", `/${id}`)).body.state, "ready"); assert.equal(k.recordings.get(id)!.outcomes.length, 4);
  assert.equal((await k.call("POST", `/${id}/sound?at=${6 * BYTES_A_SECOND}`, seconds(7, 10))).body.size, 16 * BYTES_A_SECOND);
  assert.equal((await k.call("GET", `/${id}`)).body.state, "recording");
  await k.call("POST", `/${id}/end`); await k.settle();
  const v = (await k.call("GET", `/${id}`)).body;
  assert.equal(said(v.paragraphs).split(" ").length, 16); assert.equal(v.outcomes.length, 4);
  // Ended by the owner, it is over.
  assert.equal((await k.call("POST", `/${id}/sound?at=${16 * BYTES_A_SECOND}`, seconds(17, 1))).status, 409);
});

test("a long one that is over does not keep a meeting that is being made waiting", async (t) => {
  const k = kit(t), long = await k.begin({ writeUp: false }), now = await k.begin({ writeUp: false });
  await k.call("POST", `/${long}/sound?at=0`, seconds(1, 60)); await k.call("POST", `/${long}/end`);
  await k.call("POST", `/${now}/sound?at=0`, seconds(500, 5));
  while (k.on().listener.soFar(now).heard < 5) await new Promise((ok) => setImmediate(ok));
  assert.ok(k.on().listener.soFar(long).heard < 60);
  await k.settle();
  assert.equal(said((await k.call("GET", `/${long}`)).body.paragraphs).split(" ").length, 60);
});

test("when listening breaks it is tried again from the start, and then said, with the sound still there", async (t) => {
  let n = 0;
  const once = kit(t, { speech: standIn({ failAt: () => n++ === 1 }) }), a = await once.begin({ writeUp: false });
  await once.call("POST", `/${a}/sound?at=0`, seconds(1, 12)); await once.call("POST", `/${a}/end`); await once.settle();
  assert.equal(said((await once.call("GET", `/${a}`)).body.paragraphs).split(" ").length, 12);
  let broken = true;
  const k = kit(t, { speech: standIn({ failAt: () => broken }) }), id = await k.begin({ writeUp: false });
  await k.call("POST", `/${id}/sound?at=0`, seconds(1, 6)); await k.call("POST", `/${id}/end`); await k.settle();
  let v = (await k.call("GET", `/${id}`)).body;
  assert.equal(v.problem, NOT_HEARD); assert.equal(v.state, "ready"); assert.notEqual(v.sound, null);
  broken = false;
  await k.call("POST", `/${id}/again`, {}); await k.settle();
  v = (await k.call("GET", `/${id}`)).body;
  assert.equal(v.problem, null); assert.equal(said(v.paragraphs), "w1 w2 w3 w4 w5 w6");
});

test("without the listening program the sound is kept, and the words come when it is there", async (t) => {
  let ready = false;
  const k = kit(t, { speech: standIn({ ready: () => ready }) }), id = await k.begin({ writeUp: false });
  await k.call("POST", `/${id}/sound?at=0`, seconds(1, 6)); await k.call("POST", `/${id}/end`); await k.settle();
  const v = (await k.call("GET", `/${id}`)).body;
  assert.equal(v.state, "hearing"); assert.match(v.problem, /words come when/);
  ready = true; k.on().listener.wake(); await k.settle();
  assert.equal((await k.call("GET", `/${id}`)).body.state, "ready");
});

test("what came of it is written, traced to the words, and only what the owner keeps becomes a note", async (t) => {
  const k = kit(t), project = k.store.addProject("Garden room"), id = await k.begin({ projectId: project });
  await k.call("POST", `/${id}/sound?at=0`, seconds(1, 6)); await k.call("POST", `/${id}/end`); await k.settle();
  const v = (await k.call("GET", `/${id}`)).body;
  assert.equal(v.title, "The garden room plans"); assert.equal(v.by, "Company AI");
  assert.deepEqual(v.outcomes.map((o: any) => [o.part, o.text]), [["about", "They went through the plans."], ["decided", "The roof will be green."], ["promised", "Tom sends the drawings by Friday."], ["open", "Who pays for the drains?"]]);
  assert.equal(k.store.listProjectItems(project).length, 0);
  assert.match((k.chosen as any).got[0], /Tuesday the 5th of January 2027/);
  const kept = await k.call("POST", `/${id}/keep`, { keep: [{ n: 1, text: "The roof will be green." }, { n: 2, text: "Tom sends the drawings by Friday the 8th." }, { n: 3, text: "Who pays for the drains?" }] });
  assert.equal(kept.status, 200);
  const items = k.store.listProjectItems(project);
  assert.deepEqual(items.map((i) => `${i.kind}: ${i.text}`).sort(), ["commitment: Tom sends the drawings by Friday the 8th.", "decision: The roof will be green.", "note: Still open: Who pays for the drains?"]);
  assert.ok(items.every((i) => i.source.locator === `/recordings/${id}` && i.source.title === "Company AI, in “The garden room plans”" && i.origin === "inferred" && i.passage === "At 0:00 in the recording"));
  // Pressed twice, nothing is kept twice.
  await k.call("POST", `/${id}/keep`, { keep: [{ n: 1, text: "The roof will be green." }] });
  assert.equal(k.store.listProjectItems(project).length, 3);
  assert.equal((await k.call("POST", `/${id}/keep`, { keep: [{ n: 9, text: "x" }] })).status, 409);
  assert.equal((await k.call("POST", `/${id}/keep`, { keep: [{ n: 0, text: " " }] })).status, 400);
  // Written again, what was kept is not offered a second time.
  await k.call("POST", `/${id}/write`); await k.settle();
  const again = (await k.call("GET", `/${id}`)).body.outcomes;
  assert.equal(again.filter((o: any) => o.part === "decided").length, 1);
  // Its name is the owner's now.
  await k.call("PUT", `/${id}`, { title: "Mine" }); await k.call("POST", `/${id}/write`); await k.settle();
  assert.equal((await k.call("GET", `/${id}`)).body.title, "Mine");
});

test("no AI is told of a confidential one, and none without the owner's yes to notes", async (t) => {
  const outside = ai(), k = kit(t, { ai: outside }), id = await k.begin({ confidential: true });
  await k.call("POST", `/${id}/sound?at=0`, seconds(1, 6)); await k.call("POST", `/${id}/end`); await k.settle();
  assert.equal(outside.got.length, 0);
  assert.equal((await k.call("POST", `/${id}/write`)).status, 409);
  const p = { kind: "recording" as const, id }, tell = (o: object = {}) => recordingPicked((x) => k.recordings.get(x), p, { ...outside, ...o }, () => "today");
  assert.equal(tell().ok, false);
  await k.call("PUT", `/${id}`, { confidential: false });
  assert.equal(tell({ notes: false }).ok, false); assert.equal(tell({ loose: true }).ok, false);
  const told = tell(); assert.ok(told.ok && told.text.includes("0:00 w1") && told.ids[0] === `rec-${id}`);
  const closed = ai({ notes: false }), local = ai({ id: "local", name: "", outside: false }), other = kit(t, { ai: closed, own: local }), two = await other.begin();
  await other.call("POST", `/${two}/sound?at=0`, seconds(1, 6)); await other.call("POST", `/${two}/end`); await other.settle();
  assert.equal(closed.got.length, 0); assert.equal(local.got.length, 1); assert.equal((await other.call("GET", `/${two}`)).body.by, "Local AI");
});

test("made confidential or deleted while an AI writes, nothing of it is kept", async (t) => {
  for (const what of ["confidential", "delete"] as const) {
    let go = (): void => {};
    const waits = new Promise<void>((ok) => { go = ok; }), slow = { ...ai(), stream: async function* () { await waits; yield WROTE; } } as Answerer;
    const k = kit(t, { ai: slow }), id = await k.begin();
    await k.call("POST", `/${id}/sound?at=0`, seconds(1, 6)); await k.call("POST", `/${id}/end`); await k.on().listener.settled();
    assert.equal((await k.call("GET", `/${id}`)).body.state, "writing");
    if (what === "delete") await k.call("DELETE", `/${id}`); else await k.call("PUT", `/${id}`, { confidential: true });
    go(); await k.settle();
    assert.deepEqual(k.recordings.get(id)?.outcomes ?? [], []);
    if (what === "delete") assert.deepEqual(readdirSync(join(k.dir, "recordings")), []);
  }
});

test("while everything is paused nothing is written, and it goes on afterwards", async (t) => {
  const k = kit(t); k.box.held = true;
  const id = await k.begin();
  await k.call("POST", `/${id}/sound?at=0`, seconds(1, 6)); await k.call("POST", `/${id}/end`); await k.settle();
  assert.equal((k.chosen as any).got.length, 0); assert.equal((await k.call("GET", `/${id}`)).body.state, "writing");
  k.box.held = false; k.on().desk.next(); await k.settle();
  assert.equal((await k.call("GET", `/${id}`)).body.outcomes.length, 4);
});

test("an AI that fails, or writes nothing that can be traced, is said so", async (t) => {
  for (const [a, words] of [[ai({ write: () => { throw new Error("x"); } }), "It did not answer."], [ai({ write: () => "I can't help with that." }), NOTHING_CAME]] as const) {
    const k = kit(t, { ai: a }), id = await k.begin();
    await k.call("POST", `/${id}/sound?at=0`, seconds(1, 6)); await k.call("POST", `/${id}/end`); await k.settle();
    const v = (await k.call("GET", `/${id}`)).body;
    assert.equal(v.problem, words); assert.equal(said(v.paragraphs), "w1 w2 w3 w4 w5 w6"); assert.deepEqual(k.box.told, ["failed 22"]);
  }
});

test("the sound is for the owner alone, goes by itself after its days, and with its recording", async (t) => {
  const k = kit(t), id = await k.begin(), file = join(k.dir, "recordings", `${id}.pcm`);
  await k.call("POST", `/${id}/sound?at=0`, seconds(1, 6));
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal((await k.call("DELETE", `/${id}/sound`)).status, 409);
  await k.call("POST", `/${id}/end`); await k.settle();
  k.box.now = new Date(k.box.now.getTime() + (SOUND_DAYS * 24 - 1) * 3_600_000); assert.equal(k.recordings.tidy(), 0);
  k.box.now = new Date(k.box.now.getTime() + 2 * 3_600_000); assert.equal(k.recordings.tidy(), 1);
  assert.equal(existsSync(file), false); assert.equal(said((await k.call("GET", `/${id}`)).body.paragraphs), "w1 w2 w3 w4 w5 w6");
  assert.equal((await k.call("POST", `/${id}/again`, {})).status, 409);
  writeFileSync(join(k.dir, "recordings", `${"A".repeat(22)}.pcm`), "x"); writeFileSync(join(k.dir, "recordings", "mine.txt"), "x");
  assert.equal(k.recordings.tidy(), 1); assert.deepEqual(readdirSync(join(k.dir, "recordings")), ["mine.txt"]);
  assert.throws(() => k.recordings.read("../../etc/passwd", 0, 10));
});

test("the list of all work says how each one stands, until it was looked at", async (t) => {
  const k = kit(t), row = (): string => k.on().desk.work().map((w) => `${w.state}: ${w.line}`).join("|"), id = await k.begin();
  assert.equal(row(), "working: Recording.");
  await k.call("POST", `/${id}/sound?at=0`, seconds(1, 6)); await k.call("POST", `/${id}/end`);
  assert.match(row(), /^working: Writing down what was said/);
  await k.settle(); assert.equal(row(), "you: Ready: 1 decided, 1 promised, 1 still open.");
  await k.call("POST", `/${id}/seen`); assert.equal(row(), "");
});

test("one that waited for an AI when AGNTI stopped still does, and one the owner stopped does not", async (t) => {
  const k = kit(t); k.box.held = true;
  const a = await k.begin(), b = await k.begin();
  for (const id of [a, b]) { await k.call("POST", `/${id}/sound?at=0`, seconds(1, 6)); await k.call("POST", `/${id}/end`); }
  await k.settle(); k.on().desk.stopWriting(b);
  await k.restart(); k.box.held = false; k.on().desk.resume(); await k.settle();
  assert.equal(k.recordings.get(a)!.outcomes.length, 4); assert.equal(k.recordings.get(b)!.outcomes.length, 0);
});

test("they can be found by a word, moved and renamed, and nothing odd is taken", async (t) => {
  const k = kit(t), id = await k.begin({ title: "  Board \n call  ", writeUp: false }), p = k.store.addProject("Alpha");
  await k.call("POST", `/${id}/sound?at=0`, seconds(41, 3)); await k.call("POST", `/${id}/end`); await k.settle();
  const found = async (q: string): Promise<number> => (await k.call("GET", `?find=${encodeURIComponent(q)}`)).body.recordings.length;
  assert.equal(await found("board"), 1); assert.equal(await found("W42"), 1); assert.equal(await found("w4%"), 0); assert.equal(await found("nothing"), 0);
  assert.equal((await k.call("GET", `/${id}`)).body.title, "Board call");
  assert.equal((await k.call("PUT", `/${id}`, { projectId: p })).body.project.name, "Alpha");
  assert.equal((await k.call("PUT", `/${id}`, { projectId: null })).body.project, null);
  assert.equal((await k.call("PUT", `/${id}`, { projectId: 99 })).status, 404);
  assert.equal((await k.call("PUT", `/${id}`, { title: "  " })).status, 400);
  assert.equal((await k.call("POST", "", { confidential: false, writeUp: true, language: "xx" })).status, 400);
  assert.equal((await k.call("GET", "/short")).status, 404);
});

test("an export holds the words, and leaves out a confidential one with what was said of it", async (t) => {
  const k = kit(t), open = await k.begin({ title: "Open one", writeUp: false }), shut = await k.begin({ title: "Shut one", writeUp: false, confidential: true });
  for (const id of [open, shut]) { await k.call("POST", `/${id}/sound?at=0`, seconds(1, 3)); await k.call("POST", `/${id}/end`); }
  await k.settle();
  for (const [all, name] of [[false, "a"], [true, "b"]] as const) {
    await exportAll(k.store, join(k.dir, name), { includeConfidential: all } as never);
    const words = readFileSync(join(k.dir, name, "recordings.md"), "utf8");
    assert.ok(words.includes("Open one") && words.includes("w1 w2 w3")); assert.equal(words.includes("Shut one"), all);
    assert.equal(JSON.parse(readFileSync(join(k.dir, name, "recordings.json"), "utf8")).leftOut, all ? 0 : 1);
  }
});

test("what an AI said of a recording that was deleted is in no export without the confidential ones", async (t) => {
  const k = kit(t), kept = new Conversations(k.store), id = await k.begin({ writeUp: false }), by = { id: "tool:x", name: "Company AI", model: "m", notes: true };
  const chat = "11111111-1111-4111-8111-111111111111", turn = kept.ask(chat, "What of it?", by, null, [], null, [], [], [], [`rec-${id}`]) as number;
  kept.end(turn, "done", "Somebody said w1.", null);
  const holds = async (name: string, all: boolean): Promise<boolean> => { await exportAll(k.store, join(k.dir, name), { includeConfidential: all } as never); const f = join(k.dir, name, "conversations.md"); return existsSync(f) && readFileSync(f, "utf8").includes("Somebody said w1."); };
  assert.equal(await holds("a", false), true);
  await k.call("PUT", `/${id}`, { confidential: true }); assert.equal(await holds("b", false), false);
  await k.call("DELETE", `/${id}`); assert.equal(await holds("c", false), false); assert.equal(await holds("d", true), true);
});

test("the words of an AI are read leniently, and split evenly", () => {
  const got = readOutcomes("1. Title: Big plans.\n**DECIDED**: We go. [3-4]\nDECIDED - We stay. [2]\nPROMISED: [3]\nOPEN: x [1]", { from: 1, to: 4 });
  assert.equal(got.title, "Big plans"); assert.deepEqual(got.outcomes.map((o) => [o.part, o.text, o.on]), [["decided", "We go.", [2, 3]], ["decided", "We stay.", [1]]]);
  const many = Array.from({ length: 400 }, (_, i) => ({ at: i * 20, text: "word ".repeat(40).trim() })), parts = readings(many, READS.here);
  assert.ok(parts.length > 5 && parts[0]!.from === 0 && parts.at(-1)!.to === 400 && parts.every((p, i) => i === 0 || p.from === parts[i - 1]!.to));
  assert.match(String(question({ title: "x", paragraphs: many }, parts[1]!, parts.length, "today")[1]!.content), new RegExp(`\\[${parts[1]!.from + 1}\\] `));
  const o = { part: "decided" as const, text: "We go.", on: [1], item: null };
  assert.equal(together([[o], [{ ...o, text: "we go" }]]).length, 1); assert.equal(together([Array.from({ length: 50 }, (_, i) => ({ ...o, text: `n${i}` }))]).length, 20);
});

test("times, names and paragraphs", () => {
  assert.equal(clockOf(3_729), "1:02:09"); assert.equal(clockOf(245.9), "4:05"); assert.equal(clockOf(Number.NaN), "0:00");
  assert.equal(lengthWords(1), "1 second"); assert.equal(lengthWords(3_900), "1 hour 5 minutes"); assert.equal(lengthWords(7_200), "2 hours");
  const at = new Date(2027, 0, 2, 9, 5); assert.equal(plainName(at), "Recording, the 2nd of January at 09:05"); assert.ok(isPlainName(plainName(at))); assert.ok(!isPlainName("Recording, my own")); assert.equal(fullDay(at), "Saturday the 2nd of January 2027");
  const w = (text: string, start: number) => ({ text, start, end: start + 0.5 });
  assert.deepEqual(paragraphsOf([w("One", 1), w("two.\n", 2), w("Three", 9)]), [{ at: 1, text: "One two." }, { at: 9, text: "Three" }]);
  assert.deepEqual(paragraphsOf([w("One", 1), w("\n", 2), w("Two", 3)]).map((p) => p.text), ["One", "Two"]);
  assert.equal(paragraphsOf(Array.from({ length: 400 }, (_, i) => w(i % 10 === 9 ? "end." : "word", i * 0.4))).length > 2, true);
});

test("over the wire: only for the owner, only as sound, and in Chat only by its name", async (t) => {
  const dir = folder(t), { speech } = standIn(), s = await startServer({ dataDir: dir, port: 0, aiEnv: {}, speech, scheduleEveryMs: 3_600_000 });
  t.after(() => s.close());
  assert.equal((await fetch(`${s.url}/api/recordings`)).status, 401);
  let cookie = "";
  const call = async (method: string, path: string, body?: unknown, type = "application/json", more: Record<string, string> = {}) => {
    const r = await fetch(s.url + path, { method, headers: { "Content-Type": type, "X-AGNTI": "1", cookie, ...more }, body: body === undefined ? undefined : Buffer.isBuffer(body) ? body as never : JSON.stringify(body) });
    cookie = r.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    return { status: r.status, body: await r.json() as any };
  };
  await call("POST", "/api/session", { code: readFileSync(join(dir, "sign-in-code.txt"), "utf8").trim() });
  const made = await call("POST", "/api/recordings", { confidential: false, language: "en", writeUp: false }); assert.equal(made.status, 201);
  const at = `/api/recordings/${made.body.id}`;
  assert.equal((await call("POST", `${at}/sound?at=0`, seconds(1, 6), "text/plain")).status, 400);
  assert.equal((await call("POST", `${at}/sound?at=0`, Buffer.alloc(1_048_578), "application/octet-stream")).status, 400);
  assert.equal((await call("POST", `${at}/sound?at=0`, seconds(1, 6), "application/octet-stream", { "X-AGNTI": "" })).status, 403);
  assert.equal((await call("POST", `${at}/sound?at=0`, seconds(1, 6), "application/octet-stream")).body.size, 6 * BYTES_A_SECOND);
  // Nothing at all is a sign that the device is still there, and with the end on it, the end.
  assert.deepEqual((await call("POST", `${at}/sound?at=${6 * BYTES_A_SECOND}`, Buffer.alloc(0), "application/octet-stream")).body, { size: 6 * BYTES_A_SECOND, ended: false });
  assert.deepEqual((await call("POST", `${at}/sound?at=${6 * BYTES_A_SECOND}&end=1`, Buffer.alloc(0), "application/octet-stream")).body, { size: 6 * BYTES_A_SECOND, ended: true });
  let v: any; do { v = (await call("GET", at)).body; } while (v.state !== "ready");
  assert.equal(said(v.paragraphs), "w1 w2 w3 w4 w5 w6");
  assert.equal((await call("GET", `/api/chat/picked?recording=${made.body.id}`)).status, 200);
  assert.match((await call("GET", `/api/chat/picked?recording=${"A".repeat(22)}`)).body.gone, /not there/);
  assert.equal((await call("POST", "/api/recordings", { confidential: false, language: "en", writeUp: false, extra: 1 })).status, 400);
});
