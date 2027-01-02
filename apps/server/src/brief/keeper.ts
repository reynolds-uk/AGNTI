// Has a project's brief written, by the AI the owner chose for Chat when it may read notes, and by the local one when not.
// AGNTI writes the first brief of a project by itself once there is enough in it to read, and writes it again at most once a day, and
// only when something was kept or said in the project since. The owner can ask for one at any time.
import type { RecordStore } from "../record/record.ts";
import type { Chosen, Answerer } from "../ais/answerer.ts";
import type { UseBook } from "../ais/use.ts";
import type { PlansNow } from "../ais/plans-now.ts";
import type { ProofBook } from "../ais/proof.ts";
import { ModelError } from "../model/client.ts";
import { UNFINISHED } from "../ais/words.ts";
import { ERROR_WORDS } from "../chat/events.ts";
import { closedTurns, Conversations, lookedUp, mayRead, restingOn } from "../chat/conversations.ts";
import type { TurnBy } from "../chat/conversations.ts";
import { closedNotes } from "../chat/keep.ts";
import { LOCAL_ID } from "../ais/store.ts";
import { closedProjects, dayOf, openItems, writtenBy } from "../chat/whole-picture.ts";
import { NOT_FROM_THE_WEB, briefFor, newSince, readBrief, readLines, material, saveBrief } from "./project-brief.ts";

export const OUTSIDE_READS = 20_000;
export const LOCAL_READS = 1_800;
const MAX_WRITTEN = 40_000;
const DAILY_MS = 20 * 60 * 60 * 1000;
/** With less than this in a project, its page says all there is to say. */
export const ENOUGH_TO_READ = 4;
export const NOTHING_TRACED = "The AI wrote nothing that could be traced to your notes, so nothing was kept. Try again, or choose a stronger AI.";
export const NOTHING_KEPT = "There is nothing in this project to read yet. Add a note, bring notes in, or talk about it in Chat first.";

export interface KeeperDeps {
  store: RecordStore;
  kept: () => Conversations;
  /** The AI chosen for Chat, and the local one. */
  chosen: () => Chosen;
  fallback: () => Chosen;
  now: () => Date;
  /** Counts what the summaries take, and says when an AI is to be left alone. */
  use?: UseBook;
  /** What is left of the plans, asked afresh before AGNTI uses one by itself. */
  plans?: Pick<PlansNow, "fresh">;
  /** Whether an AI has shown that it may do this with nobody watching. */
  proof?: ProofBook;
  /** Whether asking this AI costs nothing more: the local one, or a tool that says it is signed in to a plan. */
  onPlan: (id: string) => Promise<boolean>;
  /** The calendars an AI may be told of. What was said with another one in it is not read for a brief. */
  calendars?: (outside: boolean, loose: boolean) => string[];
}

export interface BriefView {
  state: "none" | "writing" | "ready";
  lines: { part: string; text: string; items: number[] }[];
  by: string | null; madeAt: string | null; notes: number; talks: number;
  /** What was kept or said since. */
  since: number;
  /** Whether there is anything in the project to read. */
  readable: boolean;
  /** Why the last try did not work. */
  problem: string | null;
  /** Who would write it now, and whether the notes leave this computer for it. */
  writer: { name: string; outside: boolean; /** An AI chosen for Chat that may not read notes, so the local one writes. */ instead: string | null } | null;
  /** Why nobody can write it. */
  off: string | null;
}

export class BriefKeeper {
  private readonly d: KeeperDeps;
  private writing: { projectId: number; control: AbortController; done: Promise<void>; byItself: boolean; by: string } | null = null;
  private readonly problems = new Map<number, { words: string; at: number }>();
  private ending = false;
  /** Everything is paused, so nothing is begun. */
  private held = false;
  /** The projects still to be written, one after another, and by whom. */
  private line: { ids: number[]; by: string } | null = null;

  constructor(d: KeeperDeps) { this.d = d; }

  private writer(): { ok: true; by: Answerer; instead: string | null } | { ok: false; reason: string } {
    const chosen = this.d.chosen();
    if (chosen.ok && chosen.answerer.notes) return { ok: true, by: chosen.answerer, instead: null };
    const local = this.d.fallback();
    if (local.ok) return { ok: true, by: local.answerer, instead: chosen.ok ? chosen.answerer.name : null };
    return { ok: false, reason: chosen.ok ? `${chosen.answerer.name} may not read your notes. Allow it under Your AIs.` : chosen.reason };
  }

  view(projectId: number): BriefView {
    const brief = readBrief(this.d.store, projectId);
    const w = this.writer();
    const problem = this.problems.get(projectId)?.words ?? null;
    return {
      state: this.writing?.projectId === projectId ? "writing" : brief === null ? "none" : "ready",
      lines: (brief?.lines ?? []).map(({ part, text, items }) => ({ part, text, items })),
      by: brief?.by.name === "" ? "Local AI" : brief?.by.name ?? null, madeAt: brief?.madeAt ?? null, notes: brief?.readItems ?? 0, talks: brief?.readTurns ?? 0,
      since: brief === null ? 0 : newSince(this.d.store.db, brief), problem,
      readable: newSince(this.d.store.db, { projectId, uptoItem: 0, uptoTurn: 0 }) > 0,
      writer: w.ok ? { name: w.by.outside || w.by.name !== "" ? w.by.name : "Local AI", outside: w.by.outside, instead: w.instead } : null, off: w.ok ? null : w.reason,
    };
  }

  /** Starts writing, or says why not. `byItself` when the owner did not ask for it. */
  start(projectId: number, only: string | null = null, byItself = false): { ok: true } | { ok: false; status: number; error: string } {
    const project = this.d.store.getProject(projectId);
    if (!project) return { ok: false, status: 404, error: "no such project" };
    if (this.writing !== null) return this.writing.projectId === projectId ? { ok: true } : { ok: false, status: 409, error: "Another project's brief is being written. Try again in a moment." };
    const w = this.writer();
    if (!w.ok) return { ok: false, status: 409, error: w.reason };
    // The choice was changed while it was looked at whether the first one costs nothing.
    if (only !== null && (this.ending || w.by.id !== only)) return { ok: false, status: 409, error: "another AI was chosen" };
    const read = this.gather(project, w.by);
    if (read.from.size === 0) return { ok: false, status: 409, error: NOTHING_KEPT };
    const control = new AbortController();
    this.problems.delete(projectId);
    const done = this.write(projectId, this.d.use?.counted(w.by, byItself ? "summaries" : "you") ?? w.by, read, control).catch((e: unknown) => {
      if (control.signal.aborted) return;
      const words = e instanceof Error && e.message === NOTHING_TRACED ? e.message : w.by.words !== null ? w.by.words(e) : e instanceof ModelError && e.why !== null ? UNFINISHED[e.why]("The local AI") : ERROR_WORDS[e instanceof ModelError ? e.kind : "bad-reply"];
      this.problems.set(projectId, { words, at: this.d.now().getTime() });
      // An AI that cannot answer for one cannot for the next either, and asking on would use up the plan.
      if (words !== NOTHING_TRACED) this.line = null;
      // Never what was read or written.
      console.error("a project's brief could not be written");
    }).finally(() => { this.writing = null; this.following(); });
    this.writing = { projectId, control, done, byItself, by: w.by.id };
    return { ok: true };
  }

  /** Whether these can be written now, and how far that is. */
  state(): { writing: number | null; left: number; writer: BriefView["writer"]; off: string | null } {
    const w = this.writer();
    return {
      writing: this.writing?.projectId ?? null, left: (this.line?.ids.length ?? 0) + (this.writing === null ? 0 : 1),
      writer: w.ok ? { name: w.by.outside || w.by.name !== "" ? w.by.name : "Local AI", outside: w.by.outside, instead: w.instead } : null, off: w.ok ? null : w.reason,
    };
  }

  /** Writes the brief of every one of these projects that has none or has something new, one after another, by the AI chosen now. */
  startAll(ids: number[]): { ok: true; asked: number } | { ok: false; status: number; error: string } {
    if (this.held) return { ok: false, status: 409, error: "Everything is paused. Press Carry on under Work first." };
    const w = this.writer();
    if (!w.ok) return { ok: false, status: 409, error: w.reason };
    const wanted = ids.filter((id) => {
      const brief = readBrief(this.d.store, id);
      return id !== this.writing?.projectId && newSince(this.d.store.db, brief ?? { projectId: id, uptoItem: 0, uptoTurn: 0 }) > 0;
    });
    if (this.line !== null) {
      // Asked again while the last ones are written: what is new since goes to the end of the line.
      const { ids: waiting, by } = this.line;
      if (by === w.by.id) waiting.push(...wanted.filter((id) => !waiting.includes(id)));
      return { ok: true, asked: waiting.length };
    }
    const asked = wanted.length;
    this.line = { ids: wanted, by: w.by.id };
    this.following();
    return { ok: true, asked };
  }

  /** The next one in line, when nothing is being written. */
  private following(): void {
    while (this.line !== null && this.writing === null && !this.ending && !this.held) {
      const id = this.line.ids.shift();
      if (id === undefined) { this.line = null; return; }
      const started = this.start(id, this.line.by);
      // A project that was emptied meanwhile is passed over. When the AI is no longer the one that was asked, the rest are not written.
      if (!started.ok && started.error !== NOTHING_KEPT) this.line = null;
    }
  }

  /** Waits for what is being written, and for all that is in line after it. */
  async settled(): Promise<void> { while (this.writing !== null) await this.writing.done; }

  /** Everything is paused, or goes on. What the owner asked for is taken up again where it was; what came by itself comes again by itself. */
  hold(on: boolean): void {
    if (on === this.held) return;
    this.held = on;
    if (!on) { this.following(); return; }
    if (this.writing === null) return;
    const { projectId, byItself, by } = this.writing;
    if (!byItself) { if (this.line === null) this.line = { ids: [projectId], by }; else this.line.ids.unshift(projectId); }
    this.writing.control.abort();
  }

  /** The owner stops it: the one being written is left as it was, and so are those after it. */
  halt(): void { this.line = null; this.writing?.control.abort(); }

  stop(): void { this.ending = true; this.line = null; this.writing?.control.abort(); }

  private gather(project: { id: number; name: string; total: number }, by: Answerer): ReturnType<typeof material> {
    const { store } = this.d;
    const now = this.d.now();
    const who: TurnBy = { id: by.id, name: by.name, model: by.model, notes: by.notes, calendars: this.d.calendars?.(by.outside, by.loose === true) ?? [] };
    const hidden = by.id === LOCAL_ID ? new Set<number>() : closedNotes(store);
    const items = openItems(store, [project.id], 5_000).filter((i) => !hidden.has(i.id)).map((i) => {
      const heading = / › (.*):\d+$/s.exec(i.passage ?? "")?.[1];
      const file = i.source.kind === "file" || i.source.kind === "pack";
      return { id: i.id, at: dayOf(i.at, now), kind: i.kind, origin: i.origin, text: i.text, place: file ? `${i.source.title}${heading === undefined ? "" : `, "${heading}"`}` : i.origin === "inferred" ? writtenBy(i) : "The owner kept" };
    });
    const rows = store.db.prepare(`SELECT DISTINCT chat_id FROM chat_turns WHERE project_id = ? AND ${NOT_FROM_THE_WEB} ORDER BY id DESC LIMIT 60`).all(project.id) as { chat_id: string }[];
    const kept = this.d.kept();
    const turns = rows.flatMap(({ chat_id }) => {
      const all = kept.turns(chat_id);
      // An answer that rests on a note that was closed since can repeat it.
      const closed = new Set([...closedTurns(store, all), ...restingOn(all, (id) => hidden.has(id))]);
      const found = lookedUp(all);
      return all.filter((t) => t.projectId === project.id && t.state === "done" && !closed.has(t.id) && !found.has(t.id) && mayRead(who, project.id, t));
    }).map((t) => ({ id: t.id, at: dayOf(t.askedAt, now), asked: t.asked, answer: t.answer.replace(/ ?\[\d+(?:, ?\d+)*\]/g, "") }));
    const top = (sql: string): number => Number((store.db.prepare(sql).get(project.id) as { n: number | null }).n ?? 0);
    const name = closedProjects(store, who, [project]).size > 0 ? "one that you are not told the name of" : project.name;
    return material(name, dayWords(now), briefFor(store, project.id, who, { items: hidden, turns: new Set() })?.lines ?? [], items, turns, by.outside ? OUTSIDE_READS : LOCAL_READS, {
      item: top("SELECT MAX(id) AS n FROM records WHERE project_id = ?"), turn: top("SELECT MAX(id) AS n FROM chat_turns WHERE project_id = ?"),
    });
  }

  private async write(projectId: number, by: Answerer, read: ReturnType<typeof material>, control: AbortController): Promise<void> {
    let written = "";
    for await (const piece of by.stream(read.messages, control.signal)) {
      written += piece;
      if (written.length > MAX_WRITTEN) break;
    }
    if (control.signal.aborted) return;
    const lines = readLines(written, read.from);
    if (lines.length === 0) throw new Error(NOTHING_TRACED);
    saveBrief(this.d.store, projectId, { id: by.id, name: by.name, model: by.model }, lines, read, this.d.now().toISOString());
  }

  /** Whether this was less than a day ago. After now, the clock was wrong then, and it does not count. */
  private early(at = Number.NaN): boolean { const gone = this.d.now().getTime() - at; return gone >= 0 && gone < DAILY_MS; }

  /** Called now and then: writes one brief again, when it is a day old and something is new. */
  async daily(): Promise<number | null> {
    if (this.writing !== null || this.line !== null || this.ending || this.held) return null;
    const rows = this.d.store.db.prepare("SELECT project_id FROM project_briefs ORDER BY made_at").all() as { project_id: number }[];
    for (const { project_id: id } of rows) {
      const brief = readBrief(this.d.store, id);
      const w = this.writer();
      // By the same AI as the owner saw write it, and never by one that is paid for by use, or that does not say.
      if (!brief || !w.ok || w.by.id !== brief.by.id) continue;
      // One that did not work is tried again a day later too, or a single bad evening would end it for good.
      if (this.early(Date.parse(brief.madeAt)) || this.early(this.problems.get(id)?.at) || newSince(this.d.store.db, brief) === 0) continue;
      if (!await this.d.onPlan(w.by.id).catch(() => false)) continue;
      await this.d.plans?.fresh();
      if (this.writing !== null || this.line !== null || this.ending || this.held) return null;
      if (this.d.use?.may(w.by).ok === false || this.d.proof?.may(w.by).ok === false) return null;
      if (this.start(id, w.by.id, true).ok) return id;
    }
    return this.first();
  }

  /** The first one of a project that has none, by an AI that may read the notes and adds to no bill. The next is begun when it is there. */
  private async first(): Promise<number | null> {
    const { db } = this.d.store;
    const ids = (db.prepare("SELECT id FROM projects WHERE id NOT IN (SELECT project_id FROM project_briefs) ORDER BY id").all() as { id: number }[]).map((r) => r.id)
      .filter((id) => !this.early(this.problems.get(id)?.at) && newSince(db, { projectId: id, uptoItem: 0, uptoTurn: 0 }) >= ENOUGH_TO_READ);
    const w = this.writer();
    if (ids.length === 0 || !w.ok || !await this.d.onPlan(w.by.id).catch(() => false)) return null;
    await this.d.plans?.fresh();
    if (this.writing !== null || this.line !== null || this.ending || this.held) return null;
    if (this.d.use?.may(w.by).ok === false || this.d.proof?.may(w.by).ok === false) return null;
    for (const id of ids) {
      if (!this.start(id, w.by.id, true).ok) continue;
      // An AI that could not answer for one is not asked for the next.
      void this.settled().then(() => (this.problems.has(id) ? null : this.daily())).catch(() => { /* looked at again later */ });
      return id;
    }
    return null;
  }
}

/** "Tuesday 29th December 2026" */
export function dayWords(now: Date): string {
  const d = now.getDate();
  const end = d % 10 === 1 && d !== 11 ? "st" : d % 10 === 2 && d !== 12 ? "nd" : d % 10 === 3 && d !== 13 ? "rd" : "th";
  const part = (o: Intl.DateTimeFormatOptions): string => new Intl.DateTimeFormat("en-GB", o).format(now);
  return `${part({ weekday: "long" })} ${d}${end} ${part({ month: "long" })} ${now.getFullYear()}`;
}
