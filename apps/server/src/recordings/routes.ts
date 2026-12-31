// The recordings' requests: making one, its sound as it comes, its words, what came of it, and what the owner keeps.
import { statfsSync } from "node:fs";
import type { RecordStore } from "../record/record.ts";
import type { Answerer, Chosen } from "../ais/answerer.ts";
import { MOST_BYTES, PIECE, clockOf } from "../../../../packages/shared/src/recording.ts";
import type { Outcome, OutcomePart, RecordingRow, RecordingView } from "../../../../packages/shared/src/recording.ts";
import type { WorkItem } from "../../../../packages/shared/src/work-item.ts";
import { answerTitle } from "../../../../packages/shared/src/answer-place.ts";
import { languageName } from "./adapters/speech.ts";
import type { SpeechPart } from "./adapters/speech.ts";
import type { Listener } from "./listener.ts";
import { RECORDING_ID } from "./store.ts";
import type { Recording, RecordingStore } from "./store.ts";
import { NOTHING_CAME, mayHear, writeOutcomes } from "./writer.ts";

export interface RecordingDeps {
  store: RecordStore; recordings: RecordingStore; speech: SpeechPart; listener: Listener; now: () => Date; dataDir: string;
  /** The AI chosen for Chat, and the local one. */
  chosen: () => Chosen; fallback: () => Chosen;
  counted: (by: Answerer) => Answerer;
  /** Everything is paused. */
  held: () => boolean;
  tell: (went: "ready" | "failed", id: string) => void;
  log?: (line: string) => void;
}
export interface RecordingReply { status: number; body: unknown }
const no = (error: string, status = 400): RecordingReply => ({ status, body: { error } });
const GONE = "That recording is not there any more.";
const NAME = 120;
/** What has to stay free on the disk while sound comes in. */
const ROOM = 1_000_000_000;

export class RecordingDesk {
  private readonly d: RecordingDeps;
  private writing: { id: string; control: AbortController; done: Promise<void>; since: number } | null = null;
  private line: string[] = [];
  private ending = false;
  constructor(d: RecordingDeps) { this.d = d; }

  /** The AI that would write: the one chosen for Chat when it may read notes, or the one on this computer. */
  private writer(r: Pick<Recording, "confidential">): { ok: true; by: Answerer } | { ok: false; reason: string } {
    const chosen = this.d.chosen();
    if (r.confidential) return { ok: false, reason: "It is confidential, so no AI is told what was said." };
    if (chosen.ok && mayHear(r, chosen.answerer).ok) return { ok: true, by: chosen.answerer };
    const local = this.d.fallback();
    if (local.ok) return { ok: true, by: local.answerer };
    return { ok: false, reason: chosen.ok ? `${chosen.answerer.name} may not read your notes. Allow it under Your AIs.` : chosen.reason };
  }

  /** All of it is words now. */
  heard(id: string): void {
    const r = this.d.recordings.get(id);
    if (r === null) return;
    if (r.writeUp && r.paragraphs.length > 0 && this.writer(r).ok) this.write(id); else this.d.tell("ready", id);
  }
  write(id: string): void { if (!this.line.includes(id) && this.writing?.id !== id) this.line.push(id); this.next(); }
  /** After a start: those that waited for an AI before it still do. */
  resume(): void { for (const r of this.d.recordings.list()) if (r.writeUp && !r.confidential && r.heardAt !== null && r.wroteAt === null && r.problem === null && (this.d.recordings.get(r.id)?.paragraphs.length ?? 0) > 0) this.write(r.id); }
  /** What waits is written when nothing is paused. Called when that changes too. */
  next(): void {
    if (this.ending || this.writing !== null || this.d.held()) return;
    const id = this.line.shift(), r = id === undefined ? null : this.d.recordings.get(id);
    if (id === undefined) return;
    if (r === null || r.heardAt === null) return this.next();
    const w = this.writer(r);
    if (!w.ok) { this.d.recordings.wrong(id, w.reason); return this.next(); }
    const control = new AbortController(), by = this.d.counted(w.by);
    const done = (async () => {
      const { title, outcomes } = await writeOutcomes(r, by, fullDay(new Date(r.begunAt)), control.signal);
      const now = this.d.recordings.get(id);
      if (now === null || now.heardAt !== r.heardAt) return;
      // Made confidential while it was read: what was written of it is not kept.
      if (now.confidential) return;
      if (outcomes.length === 0) throw new Error(NOTHING_CAME);
      // What was kept already stays, and is not offered a second time.
      const kept = now.outcomes.filter((o) => o.item !== null);
      this.d.recordings.wrote(id, [...kept, ...outcomes.filter((o) => !kept.some((k) => k.part === o.part && k.text === o.text))], { id: w.by.id, name: w.by.name === "" ? "Local AI" : w.by.name });
      this.d.recordings.wrong(id, null);
      if (title !== null && isPlainName(now.title)) this.d.recordings.change(id, { title });
      this.d.tell("ready", id);
    })().catch((e: unknown) => {
      if (control.signal.aborted) return;
      this.d.recordings.wrong(id, e instanceof Error && e.message === NOTHING_CAME ? NOTHING_CAME : w.by.words !== null ? w.by.words(e) : "The local AI could not write down what came of it. Try again.");
      this.d.log?.("what came of a recording could not be written");
      this.d.tell("failed", id);
    }).finally(() => { this.writing = null; this.next(); });
    this.writing = { id, control, done, since: this.d.now().getTime() };
  }
  /** The owner stops the writing, or it was deleted. */
  stopWriting(id: string): void { if (this.isWriting(id)) this.d.recordings.change(id, { writeUp: false }); this.line = this.line.filter((x) => x !== id); if (this.writing?.id === id) this.writing.control.abort(); }
  isWriting(id: string): boolean { return this.writing?.id === id || this.line.includes(id); }
  waits(id: string): boolean { return this.writing?.id !== id && this.line.includes(id); }
  async settled(): Promise<void> { while (this.writing !== null) await this.writing.done; }
  stop(): void { this.ending = true; this.writing?.control.abort(); }

  seen(id: string): void { this.d.recordings.seen(id); }
  /** What is being done with recordings, and those that nobody has looked at yet, for the list of all work. */
  work(): WorkItem[] {
    return this.d.recordings.list().filter((r) => r.seenAt === null).map((r) => {
      const row = this.row(r), it = { key: `recording:${r.id}`, kind: "recording" as const, title: row.title, project: row.project, bad: false, by: null, seconds: null, at: null, opens: `/recordings/${r.id}`, can: [] as WorkItem["can"] };
      if (row.state === "recording") return { ...it, state: "working" as const, line: "Recording.", seconds: Math.floor(row.seconds) };
      if (row.state === "hearing") return row.problem !== null ? { ...it, state: "you" as const, line: row.problem, bad: true } : { ...it, state: "working" as const, line: `Writing down what was said${r.seconds > 0 ? `, ${Math.min(99, Math.floor((this.d.listener.soFar(r.id).heard / r.seconds) * 100))}% done` : ""}.` };
      if (row.state === "writing") return this.waits(r.id) ? { ...it, state: this.d.held() ? "paused" as const : "working" as const, line: this.d.held() ? "Everything is paused." : "Starts when the one before it is done.", can: ["stop" as const] }
        : { ...it, state: "working" as const, line: "Finding what was decided and promised.", seconds: Math.max(0, Math.floor((this.d.now().getTime() - this.writing!.since) / 1000)), can: ["stop" as const] };
      const n = (part: OutcomePart, word: string): string[] => { const k = r.outcomes.filter((o) => o.part === part).length; return k === 0 ? [] : [`${k} ${word}`]; };
      const came = [...n("decided", "decided"), ...n("promised", "promised"), ...n("open", "still open")];
      return { ...it, state: "you" as const, line: row.problem ?? (came.length > 0 ? `Ready: ${came.join(", ")}.` : r.paragraphs.length === 0 ? "No words could be heard in it." : "Ready to read."), bad: row.problem !== null, at: r.wroteAt ?? r.heardAt, can: ["away" as const] };
    });
  }
  row(r: Recording): RecordingRow {
    const p = r.projectId === null ? null : this.d.store.getProject(r.projectId);
    const state = r.endedAt === null ? "recording" as const : r.heardAt === null && r.problem === null ? "hearing" as const : this.isWriting(r.id) ? "writing" as const : "ready" as const;
    return { id: r.id, title: r.title, project: p === null ? null : { id: p.id, name: p.name }, confidential: r.confidential, at: r.begunAt, seconds: r.endedAt === null ? this.d.recordings.size(r.id) / 32_000 : r.seconds, state, problem: r.problem ?? (r.heardAt === null && !this.d.speech.ready(r.language) ? this.needs(r.language) : null) };
  }
  private needs(language: string): string {
    const v = this.d.speech.view();
    return v.fetching !== null ? "The words come when the listening program is here. It is being fetched." : `The words come when AGNTI has what it needs to listen to ${languageName(language) ?? "this language"}.`;
  }
  view(r: Recording): RecordingView {
    const now = r.heardAt === null ? this.d.listener.soFar(r.id) : { paragraphs: r.paragraphs, heard: r.seconds }, w = this.writer(r);
    return {
      ...this.row(r), language: r.language, paragraphs: now.paragraphs, heard: now.heard, outcomes: r.outcomes, by: r.aiName, wroteAt: r.wroteAt,
      sound: this.d.recordings.hasSound(r.id) ? { until: r.soundUntil } : null,
      writer: w.ok ? { name: w.by.outside || w.by.name !== "" ? w.by.name : "Local AI", outside: w.by.outside } : null, off: w.ok ? null : w.reason,
    };
  }

  private project(v: unknown): number | null | string { return v === null || v === undefined ? null : typeof v === "number" && Number.isSafeInteger(v) && this.d.store.getProject(v) !== null ? v : "That project is no longer there. Choose another."; }
  private name(v: unknown): string { return typeof v === "string" ? [...v.replace(/[\s\p{Cc}]+/gu, " ").trim()].slice(0, NAME).join("") : ""; }

  /** Answers a request about recordings, or null when the address is not one of these. `body` reads what was sent as fields, `sound` as bytes. */
  async route(method: string, path: string, query: URLSearchParams, body: (keys: string[]) => Promise<Record<string, unknown> | string>, sound: (most: number) => Promise<Uint8Array>): Promise<RecordingReply | null> {
    const { recordings, speech, listener } = this.d;
    if (path === "/api/recordings" && method === "GET") {
      const text = (query.get("find") ?? "").trim().slice(0, 200), hits = text === "" ? null : recordings.find(text), w = this.writer({ confidential: false });
      return { status: 200, body: {
        recordings: recordings.list().filter((r) => hits === null || hits.has(r.id)).map((r) => this.row(r)), speech: speech.view(),
        writer: w.ok ? { name: w.by.outside || w.by.name !== "" ? w.by.name : "Local AI", outside: w.by.outside } : null, off: w.ok ? null : w.reason,
      } };
    }
    if (path === "/api/recordings" && method === "POST") {
      const b = await body(["title", "projectId", "confidential", "language", "writeUp", "at"]);
      if (typeof b === "string") return no(b);
      if (typeof b.confidential !== "boolean" || typeof b.writeUp !== "boolean") return no("confidential and writeUp must be true or false");
      if (typeof b.language !== "string" || languageName(b.language) === null) return no("Choose the language that is spoken.");
      const projectId = this.project(b.projectId);
      if (typeof projectId === "string") return no(projectId, 404);
      // A recording that was made earlier, elsewhere.
      const made = typeof b.at === "string" ? new Date(b.at) : null, now = this.d.now();
      if ("at" in b && (made === null || !(made.getTime() > Date.UTC(1990, 0, 1)) || made.getTime() > now.getTime() + 24 * 3_600_000)) return no("at must be a time that was");
      const begunAt = made ?? now;
      if (!this.room()) return no("There is not enough room on the disk of the computer AGNTI runs on. Make some first.", 507);
      const r = recordings.add({ title: this.name(b.title) || plainName(begunAt), projectId, confidential: b.confidential, language: b.language, writeUp: b.writeUp, begunAt });
      listener.wake(r.id);
      return { status: 201, body: this.view(r) };
    }
    if (path === "/api/recordings/speech") {
      if (method === "DELETE") { speech.stop(); return { status: 200, body: speech.view() }; }
      if (method !== "POST") return null;
      const b = await body(["language"]);
      if (typeof b === "string") return no(b);
      const asked = speech.fetch(typeof b.language === "string" ? b.language : "");
      return asked.ok ? { status: 200, body: speech.view() } : no(asked.error, 409);
    }
    const m = /^\/api\/recordings\/([^/]+)(?:\/(sound|end|again|write|keep|seen))?$/.exec(path);
    if (m === null || !RECORDING_ID.test(m[1]!)) return null;
    const id = m[1]!, what = m[2], r = recordings.get(id);
    if (r === null) return no(GONE, 404);
    if (what === undefined) {
      if (method === "GET") return { status: 200, body: this.view(r) };
      if (method === "DELETE") { this.stopWriting(id); listener.forget(id); recordings.delete(id); return { status: 200, body: { ok: true } }; }
      if (method !== "PUT") return null;
      const b = await body(["title", "projectId", "confidential"]);
      if (typeof b === "string") return no(b);
      const projectId = "projectId" in b ? this.project(b.projectId) : r.projectId;
      if (typeof projectId === "string") return no(projectId, 404);
      if ("confidential" in b && typeof b.confidential !== "boolean") return no("confidential must be true or false");
      const title = "title" in b ? this.name(b.title) : r.title;
      if (title === "") return no("Give it a name.");
      if (b.confidential === true) this.stopWriting(id);
      recordings.change(id, { title, projectId, ...(typeof b.confidential === "boolean" ? { confidential: b.confidential } : {}) });
      return this.now(id);
    }
    if (what === "sound") {
      if (method === "DELETE") { if (r.heardAt === null && r.problem === null && (r.endedAt === null || speech.ready(r.language))) return no("Its words are still being made from the sound.", 409); listener.forget(id); recordings.deleteSound(id); return this.now(id); }
      if (method !== "POST") return null;
      const at = Number(query.get("at"));
      if (!Number.isSafeInteger(at) || at < 0) return no("at must say where the sound goes");
      const came = await sound(PIECE);
      const now = recordings.get(id);
      if (now === null) return no(GONE, 404);
      if (now.endedAt !== null) {
        if (now.finished || !recordings.hasSound(id)) return { status: 409, body: { error: "This recording was ended on another device. What was recorded until then is kept.", ended: true } };
        this.stopWriting(id); listener.forget(id); recordings.goesOn(id); recordings.change(id, { writeUp: r.writeUp });
      }
      if (recordings.size(id) + came.length > MOST_BYTES) { recordings.ended(id, true); listener.wake(); return { status: 409, body: { error: "A recording can be six hours long. This one ends here, and what was recorded is kept.", ended: true } }; }
      if (!this.room()) return no("There is no room left on the disk of the computer AGNTI runs on.", 507);
      const size = recordings.append(id, at, came);
      // The page is being left, or this was the last of it: the end comes with the last piece, so that it can't arrive before it.
      const last = query.get("end") === "1" && size === at + came.length - (came.length % 2);
      if (last) recordings.ended(id, true);
      listener.wake(id);
      return { status: 200, body: { size, ended: last } };
    }
    if (method !== "POST") return null;
    if (what === "seen") { recordings.seen(id); return { status: 200, body: { ok: true } }; }
    if (what === "end") {
      recordings.ended(id, true);
      listener.wake();
      return this.now(id);
    }
    if (what === "again") {
      const b = await body(["language"]);
      if (typeof b === "string") return no(b);
      const language = b.language === undefined ? r.language : b.language;
      if (typeof language !== "string" || languageName(language) === null) return no("Choose the language that is spoken.");
      if (r.endedAt === null) return no("It is still being recorded.", 409);
      if (!recordings.hasSound(id)) return no("The sound is not there any more, so its words can't be made again.", 409);
      this.stopWriting(id); listener.forget(id); recordings.again(id, language); listener.wake();
      return this.now(id);
    }
    if (what === "write") {
      if (r.heardAt === null) return no("Its words are still being made.", 409);
      if (r.paragraphs.length === 0) return no("Nothing was said in it that could be written down.", 409);
      const w = this.writer(r);
      if (!w.ok) return no(w.reason, 409);
      if (this.d.held()) return no("Everything is paused. Press Carry on under Work first.", 409);
      recordings.wrong(id, null); recordings.change(id, { writeUp: true }); this.write(id);
      return this.now(id);
    }
    const b = await body(["keep"]);
    if (typeof b === "string") return no(b);
    return this.keep(r, b.keep);
  }
  private now(id: string): RecordingReply { const r = this.d.recordings.get(id); return r === null ? no(GONE, 404) : { status: 200, body: this.view(r) }; }
  private room(): boolean { try { const s = statfsSync(this.d.dataDir); return s.bavail * s.bsize > ROOM; } catch { return true; } }

  /** Keeps what the owner ticked, in their words: all of it or none. */
  private keep(r: Recording, v: unknown): RecordingReply {
    if (!Array.isArray(v) || v.length === 0 || v.length > 80) return no("Choose what to keep.");
    const wanted: { n: number; text: string }[] = [];
    for (const x of v as { n?: unknown; text?: unknown }[]) {
      const text = typeof x?.text === "string" ? x.text.replace(/\u0000/g, "").replace(/\s+/g, " ").trim() : "";
      if (!Number.isSafeInteger(x?.n) || r.outcomes[x.n as number] === undefined) return no("What you chose has changed meanwhile. Look at it again.", 409);
      if (text === "" || text.length > 2_000) return no("Each one needs words, and at most 2,000 characters.");
      if (r.outcomes[x.n as number]!.item === null && !wanted.some((w) => w.n === x.n)) wanted.push({ n: x.n as number, text });
    }
    const { store, recordings } = this.d, outcomes: Outcome[] = r.outcomes.map((o) => ({ ...o }));
    if (wanted.length > 0) {
      store.db.exec("BEGIN IMMEDIATE");
      try {
        const sourceId = store.addSource({ kind: "conversation", title: answerTitle(r.aiName ?? "An AI", r.title), locator: `/recordings/${r.id}`, sourceDate: r.begunAt });
        // Where it was said, and not the words: those are other people's, and go with the recording.
        for (const { n, text } of wanted) {
          const o = outcomes[n]!, first = r.paragraphs[o.on[0] ?? -1];
          const item = store.save({ kind: KINDS[o.part], text: o.part === "open" && !/^(?:still )?open\b/i.test(text) ? `Still open: ${text}` : text, origin: "inferred", sourceId,
            ...(first === undefined ? {} : { passage: `At ${clockOf(first.at)} in the recording` }), ...(r.projectId === null ? {} : { projectId: r.projectId }), eventDate: r.begunAt.slice(0, 10), confidential: r.confidential });
          o.item = item.id; o.text = text;
        }
        recordings.outcomes(r.id, outcomes);
        store.db.exec("COMMIT");
      } catch (e) { store.db.exec("ROLLBACK"); this.d.log?.(`what came of a recording could not be kept: ${e instanceof Error ? e.message.slice(0, 80) : ""}`); return no("It could not be saved, so nothing was kept. Try again.", 500); }
      recordings.seen(r.id);
    }
    return this.now(r.id);
  }
}
const KINDS: Record<OutcomePart, "note" | "decision" | "commitment"> = { about: "note", decided: "decision", promised: "commitment", open: "note" };

const PLAIN = /^Recording, the \d{1,2}(?:st|nd|rd|th) of [A-Z][a-z]+ at \d\d:\d\d$/;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const nth = (n: number): string => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
/** "Tuesday the 5th of January 2027": whole, so that an AI can tell which day "by Friday" is. */
export const fullDay = (at: Date): string => `${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][at.getDay()]} the ${nth(at.getDate())} of ${MONTHS[at.getMonth()]} ${at.getFullYear()}`;
/** The name of one that the owner gave none: an AI that writes it up may give it a better one. */
export const isPlainName = (title: string): boolean => PLAIN.test(title);
export const plainName = (at: Date): string => `Recording, the ${nth(at.getDate())} of ${MONTHS[at.getMonth()]} at ${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
