// Runs the standing jobs, one at a time, each with the AI the owner chose for it. Another one does it only when that one is at its
// limit and the owner allowed that: one that may see the same, has passed the test, and adds to no bill. A job that looks on the web
// is not given the owner's notes, so that nothing of theirs can end up in a search or an address. Only an AI whose
// cost is known to be held is asked: one on this computer, a plan already paid for, or one that the monthly limit stops.
import type { RecordStore } from "../record/record.ts";
import type { ChatState } from "../chat/route.ts";
import { answerTurn, keptFor } from "../chat/route.ts";
import type { Answerer, Chosen, Paid } from "../ais/answerer.ts";
import { UNREAD_MOST } from "../ais/use.ts";
import type { UseBook } from "../ais/use.ts";
import type { ProofBook } from "../ais/proof.ts";
import type { PlansNow } from "../ais/plans-now.ts";
import { ruleWords } from "../../../../packages/shared/src/standing-rule.ts";
import { dbWords } from "../record/db-words.ts";
import { AGAIN_MS } from "./store.ts";
import type { StandingJob, StandingStore } from "./store.ts";
import type { WorkLine } from "../work/line.ts";

const AWAY_MS = 10 * 60_000;
export const HELD_WORDS = "It was paused with everything else.";
export const UNREAD_WORDS = `Its last ${UNREAD_MOST} answers have not been read, so it waits and uses none of your plan. Read one, and it goes on at its next time.`;

export interface StandingDeps {
  store: RecordStore; chat: ChatState; jobs: StandingStore;
  named: (id: string) => Chosen;
  paid: (id: string) => Promise<Paid>;
  /** What waits its turn, and whether everything is paused. */
  line: WorkLine;
  /** Counts what the jobs take, and says when an AI is to be left alone. */
  use?: UseBook;
  /** Whether an AI has shown that it may do this with nobody watching. */
  proof?: ProofBook;
  /** What is left of the plans, and whether another AI may do the job of one that is at its limit. */
  plans?: Pick<PlansNow, "fresh" | "takeOver" | "first">;
  /** Every AI that is connected, in the order of the list. */
  others?: () => Answerer[];
  /** Something is ready to read, or did not work. Never says what. */
  tell: (went: "ready" | "failed", job: StandingJob) => void;
}

export const paidWords = (name: string): string => `${name} is signed in with a key, so AGNTI cannot see or stop what it costs. Sign it in to your plan under Your AIs, or choose another AI for this job.`;
export const untoldWords = (name: string): string => `${name} does not say whether it runs on your plan or on a key, so AGNTI cannot see what it would cost. Choose another AI for this job.`;
export const awayWords = (name: string): string => `The program that runs ${name} could not be reached.`;
export const signedOutWords = (name: string): string => `${name} is signed out. Sign in again under Your AIs.`;
export const noNotesWords = (name: string): string => `${name} may not read your notes, so it would have nothing to go on. Allow it under Your AIs, or choose another AI for this job.`;
export const noWebWords = (name: string): string => `${name} cannot look at the web from here. Choose another AI for this job.`;

/** What a job's AI is told beside the usual. */
export function told(job: StandingJob): string {
  return [
    job.rule.every === "once" ? "The owner asked for this ahead of time, to be done once and read later, and is not there to answer a question." : `This is a standing job. The owner set it up and is not there to answer a question. ${ruleWords(job.rule)} it is asked again, so write for someone who reads it each time.`,
    ...(job.web ? ["Look things up on the web as it is today. After each thing you found, give the page as a Markdown link. Say when you could not find something."] : []),
    "Start with what is new or needs a decision.",
  ].join(" ");
}

export class StandingRunner {
  private readonly d: StandingDeps;
  private now: { id: number; done: Promise<void> } | null = null;
  private ending = false;
  /** The one that runs is to stop, also when its AI was not asked yet. */
  private halted = false;
  /** The one that was stopped only because everything was paused. It is done when everything goes on. */
  private later: number | null = null;

  constructor(d: StandingDeps) { this.d = d; }

  /** The job being run. */
  get running(): number | null { return this.now?.id ?? null; }

  /** Why this AI may not do this job, or the AI. */
  async fit(ai: string, web: boolean): Promise<{ ok: true; by: Answerer } | { ok: false; error: string; away?: true }> {
    const chosen = this.d.named(ai);
    if (!chosen.ok) return { ok: false, error: chosen.reason };
    const by = chosen.answerer;
    if (web && by.web !== true) return { ok: false, error: noWebWords(by.name === "" ? "The local AI" : by.name) };
    if (!web && !by.notes) return { ok: false, error: noNotesWords(by.name) };
    const paid = await this.d.paid(ai).catch(() => "away" as const);
    if (paid === "away") return { ok: false, error: awayWords(by.name), away: true };
    if (paid !== "nothing more" && paid !== "limited") return { ok: false, error: paid === "signed out" ? signedOutWords(by.name) : paid === "cannot tell" ? untoldWords(by.name) : paidWords(by.name) };
    return { ok: true, by };
  }

  /** Runs one the owner asked for: now, or when it is its turn. False when the line is full. */
  ask(id: number): boolean {
    if (this.now?.id === id) return true;
    if (!this.d.line.add(`standing:${id}`)) return false;
    this.next();
    return true;
  }

  /** The first one that waits, when none is running and not everything is paused. */
  next(): void {
    const { line } = this.d;
    while (this.now === null && !this.ending && line.held === null) {
      const key = line.first("standing");
      if (key === null) return;
      line.drop(key);
      this.start(Number(key.slice("standing:".length)));
    }
  }

  /** Everything is paused: the one that runs is stopped, and is the first when everything goes on. One whose time had come is due again then, with all that is looked at before one runs by itself. */
  hold(): void { if (this.now !== null) { this.later = this.now.id; this.halt(this.now.id); } }

  /** Runs one now. False when another is running. `byItself` when its time came and the owner did not ask. */
  start(id: number, byItself = false): boolean {
    if (this.now !== null || this.ending) return false;
    const job = this.d.jobs.get(id);
    if (job === null) return false;
    this.halted = false;
    const done = this.run(job, byItself).catch((e: unknown) => { console.error(`a standing job could not be done: ${dbWords(e)?.error ?? "not known why"}`); }).finally(() => {
      this.now = null;
      const again = this.later === id && !byItself && this.d.jobs.get(id) !== null;
      this.later = null;
      // A full disk may keep the line from being written. That is no reason for AGNTI to end; it is tried again each minute.
      try { if (again) this.d.line.add(`standing:${id}`, true); this.next(); } catch (e) { console.error("the next standing job could not be begun:", e instanceof Error ? e.message : "not known why"); }
    });
    this.now = { id, done };
    return true;
  }

  /** Called every minute. */
  tick(): void {
    if (this.ending || this.d.line.held !== null) return;
    this.next();
    if (this.now !== null) return;
    this.d.jobs.mend();
    const due = this.d.jobs.due();
    if (due !== null) this.start(due.id, true);
  }

  async settled(): Promise<void> { await this.now?.done; }

  /** Whether it waits its turn. */
  waits(id: number): boolean { return this.d.line.has(`standing:${id}`); }

  /** Stops the one being run, when it is this one, and takes it out of the line. */
  halt(id: number): void {
    if (this.d.line.has(`standing:${id}`)) this.d.line.drop(`standing:${id}`);
    if (this.now?.id === id) { this.halted = true; this.d.chat.standing?.stop(); }
  }

  stop(): void { this.ending = true; }

  /** Another AI for the job of one that is at its limit, or null. The one that the owner's rules put first is taken first. */
  private async other(job: StandingJob, than: Answerer): Promise<Answerer | null> {
    const { plans, use, proof, others } = this.d;
    if (plans?.takeOver !== true || others === undefined) return null;
    const first = plans.first();
    for (const o of others().filter((a) => a.id !== than.id).sort((a, b) => Number(b.id === first) - Number(a.id === first))) {
      const shown = proof?.of(o).proof;
      if (!(shown?.passed === true || shown?.allowed === true) || proof!.may(o).ok === false || use?.may(o).ok === false) continue;
      const fit = await this.fit(o.id, job.web);
      if (fit.ok && (await this.d.paid(o.id).catch(() => "away" as const)) === "nothing more") return fit.by;
    }
    return null;
  }

  private stoppedWords(id: number): string { return this.later === id ? HELD_WORDS : "It was stopped before it was done."; }

  private async run(given: StandingJob, byItself: boolean): Promise<void> {
    const { jobs, chat, store } = this.d;
    const { ok, came } = jobs.take(given);
    if (!ok) return;
    if (byItself && jobs.unread(given.id) >= UNREAD_MOST) { jobs.ran(given.id, null, UNREAD_WORDS, null, came, !byItself); return; }
    // Asking what is left can take half a minute. The job, its AI and what that may read are looked at after it, as they are then.
    await this.d.plans?.fresh();
    const again = jobs.get(given.id);
    if (this.ending || again === null) return;
    const job: StandingJob = { ...again, problem: given.problem };
    const fit = await this.fit(job.ai, job.web);
    if (this.ending || jobs.get(job.id) === null) return;
    if (this.halted) { jobs.ran(job.id, null, this.stoppedWords(job.id), this.later === job.id && byItself ? 0 : null, came, !byItself); return; }
    if (!fit.ok) {
      jobs.ran(job.id, null, fit.error, fit.away ? AWAY_MS : null, came, !byItself);
      // Trying again every few minutes says so once.
      if (job.problem !== fit.error) this.d.tell("failed", job);
      return;
    }
    let who = fit.by;
    const left = byItself ? this.d.use?.may(who) : undefined;
    const instead = left?.ok === false ? await this.other(job, who) : null;
    if (this.ending) return;
    if (this.halted) { jobs.ran(job.id, null, this.stoppedWords(job.id), this.later === job.id && byItself ? 0 : null, came, !byItself); return; }
    if (instead !== null) who = instead;
    // Not tested when it would not be asked anyway.
    const may = instead !== null ? undefined : left?.ok === false ? left : byItself ? this.d.proof?.may(who) : undefined;
    // It waits, which is no failure and nothing to call the owner for.
    if (may?.ok === false) { jobs.ran(job.id, null, may.words, may.waitMs, came, !byItself); return; }
    const taken = (as: Answerer): Answerer => { const plain: Answerer = job.web ? { ...as, notes: false } : as; return this.d.use?.counted(plain, byItself ? "jobs" : "you", job.id) ?? plain; };
    let by = taken(who);
    const once = (conversationId: string): ReturnType<typeof answerTurn> => answerTurn(chat, store, by, {
      question: job.ask, conversationId, place: job.projectId, instead: null, files: [], lane: "standing", told: told(job), web: job.web,
    }, () => {});
    let chatId = job.chatId;
    const named = keptFor(chat, store).has(chatId);
    let end = await once(chatId);
    if (end === "full") { chatId = jobs.fresh(job.id); end = await once(chatId); }
    if (end === "full") throw new Error("a new conversation is full");
    // It met its limit while it was asked. Once, another one is asked the same.
    if (end.state === "failed" && !this.ending && !this.halted && (this.d.use?.rest(who.id) ?? null) !== null) {
      const next = await this.other(job, who);
      if (this.halted) end = { ...end, state: "stopped" };
      else if (next !== null && !this.ending) { by = taken(next); const more = await once(chatId); if (more !== "full") end = more; }
    }
    if (!named || chatId !== job.chatId) keptFor(chat, store).rename(chatId, job.title);
    // AGNTI is stopping. The job is tried once more in an hour, as it was written down before it was asked.
    if (this.ending) return;
    const problem = end.state === "done" ? null : end.state === "stopped" ? this.stoppedWords(job.id) : end.problem ?? "It did not work.";
    // A plan that was at its limit may answer an hour later. That is tried once, and then its next time is waited for.
    jobs.ran(job.id, end.turnId, problem, end.state === "stopped" && this.later === job.id && byItself ? 0 : end.state === "failed" && job.problem === null ? AGAIN_MS : null, came, !byItself);
    if (end.state !== "stopped") this.d.tell(problem === null ? "ready" : "failed", { ...job, chatId });
  }
}
