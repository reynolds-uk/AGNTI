// Runs the standing jobs, one at a time, each with the AI the owner chose for it and no other. A job that looks on the web
// is not given the owner's notes, so that nothing of theirs can end up in a search or an address. Until there is a limit on
// what may be spent, only an AI that costs nothing more is asked: one on this computer, or a plan already paid for.
import type { RecordStore } from "../record/record.ts";
import type { ChatState } from "../chat/route.ts";
import { answerTurn, keptFor } from "../chat/route.ts";
import type { Answerer, Chosen } from "../ais/answerer.ts";
import { ruleWords } from "../../../../packages/shared/src/standing-rule.ts";
import type { StandingJob, StandingStore } from "./store.ts";

const AWAY_MS = 10 * 60_000;
const AGAIN_MS = 60 * 60_000;

export interface StandingDeps {
  store: RecordStore; chat: ChatState; jobs: StandingStore;
  named: (id: string) => Chosen;
  paid: (id: string) => Promise<"nothing more" | "by use" | "away" | "signed out">;
  /** Something is ready to read, or did not work. Never says what. */
  tell: (went: "ready" | "failed", job: StandingJob) => void;
}

export const paidWords = (name: string): string => `${name} is paid for by use, and a standing job runs when you are not there. Choose a plan you pay for already, or the AI on your own computer.`;
export const awayWords = (name: string): string => `The program that runs ${name} could not be reached. AGNTI tries again by itself.`;
export const signedOutWords = (name: string): string => `${name} is signed out. Sign in again under Your AIs.`;
export const noNotesWords = (name: string): string => `${name} may not read your notes, so it would have nothing to go on. Allow it under Your AIs, or choose another AI for this job.`;
export const noWebWords = (name: string): string => `${name} cannot look at the web from here. Choose another AI for this job.`;

function told(job: StandingJob): string {
  return [
    `This is a standing job. The owner set it up and is not there to answer a question. ${ruleWords(job.rule)} it is asked again, so write for someone who reads it each time.`,
    ...(job.web ? ["Look things up on the web as it is today. After each thing you found, give the page as a Markdown link. Say when you could not find something."] : []),
    "Start with what is new or needs a decision. If you answered this before, say what changed since then and leave out what did not. If nothing changed, say so in one sentence.",
  ].join(" ");
}

export class StandingRunner {
  private readonly d: StandingDeps;
  private now: { id: number; done: Promise<void> } | null = null;
  private ending = false;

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
    if (paid !== "nothing more") return { ok: false, error: paid === "signed out" ? signedOutWords(by.name) : paidWords(by.name) };
    return { ok: true, by };
  }

  /** Runs one now. False when another is running. */
  start(id: number): boolean {
    if (this.now !== null || this.ending) return false;
    const job = this.d.jobs.get(id);
    if (job === null) return false;
    const done = this.run(job).catch(() => { console.error("a standing job"); }).finally(() => { this.now = null; });
    this.now = { id, done };
    return true;
  }

  /** Called every minute. */
  tick(): void {
    if (this.now !== null || this.ending) return;
    const due = this.d.jobs.due();
    if (due !== null) this.start(due.id);
  }

  async settled(): Promise<void> { await this.now?.done; }

  /** Stops the one being run, when it is this one. */
  halt(id: number): void { if (this.now?.id === id) this.d.chat.standing?.stop(); }

  stop(): void { this.ending = true; }

  private async run(job: StandingJob): Promise<void> {
    const { jobs, chat, store } = this.d;
    const fit = await this.fit(job.ai, job.web);
    if (this.ending || jobs.get(job.id) === null) return;
    if (!fit.ok) {
      jobs.ran(job.id, null, fit.error, fit.away ? AWAY_MS : null);
      // Trying again every few minutes says so once.
      if (job.problem !== fit.error) this.d.tell("failed", job);
      return;
    }
    const by: Answerer = job.web ? { ...fit.by, notes: false } : fit.by;
    const once = (conversationId: string): ReturnType<typeof answerTurn> => answerTurn(chat, store, by, {
      question: job.ask, conversationId, place: job.projectId, instead: null, files: [], lane: "standing", told: told(job), web: job.web,
    }, () => {});
    let chatId = job.chatId;
    const named = keptFor(chat, store).has(chatId);
    let end = await once(chatId);
    if (end === "full") { chatId = jobs.fresh(job.id); end = await once(chatId); }
    if (end === "full") throw new Error("a new conversation is full");
    if (!named || chatId !== job.chatId) keptFor(chat, store).rename(chatId, job.title);
    // AGNTI is stopping: the job's time has not been used up, and it runs when AGNTI is back.
    if (this.ending) return;
    const problem = end.state === "done" ? null : end.state === "stopped" ? "It was stopped before it was done." : end.problem ?? "It did not work.";
    // A plan that was at its limit may answer an hour later. That is tried once, and then its next time is waited for.
    jobs.ran(job.id, end.turnId, problem, end.state === "failed" && job.problem === null ? AGAIN_MS : null);
    if (end.state !== "stopped") this.d.tell(problem === null ? "ready" : "failed", job);
  }
}
