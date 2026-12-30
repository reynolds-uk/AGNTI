// The standing jobs' requests: the list, a new one, and running, pausing, going on with and ending one.
import type { RecordStore } from "../record/record.ts";
import { titleOf } from "../chat/conversations.ts";
import { LOCAL_MAX_QUESTION } from "../chat/prompt.ts";
import { connected, LOCAL_NAME } from "../ais/answerer.ts";
import type { AiStore } from "../ais/store.ts";
import type { Chosen } from "../ais/answerer.ts";
import { readRule, ruleWords } from "../../../../packages/shared/src/standing-rule.ts";
import { sameWords } from "../../../../packages/shared/src/same-words.ts";
import type { ChatState } from "../chat/route.ts";
import { keptFor } from "../chat/route.ts";
import { firstOfJob, fromAnswer } from "./from-answer.ts";
import type { AnswerPlace } from "./from-answer.ts";
import { TOOLS } from "../../../../packages/engines/src/ai-door/tools.ts";
import { MOST_STANDING } from "./store.ts";
import type { StandingJob, StandingStore } from "./store.ts";
import type { StandingRunner } from "./runner.ts";

export interface StandingRouteDeps { store: RecordStore; jobs: StandingStore; runner: StandingRunner; ais: AiStore; named: (id: string) => Chosen; chat: ChatState;
  /** The job that this very press made before, when the answer to it was lost on the way. */
  once?: { find: (body: unknown) => number | null; keep: (body: unknown, job: number) => void } }
export interface StandingReply { status: number; body: unknown }
const no = (error: string, status = 400): StandingReply => ({ status, body: { error } });
const FULL = "Too much is waiting already. Take something out of the line first.";

/** Its first sentence, when that says enough, without the names and details that follow. */
function nameOf(ask: string): string {
  const first = /^[^\n]{12,59}?[.?!](?=\s|$)/.exec(ask)?.[0];
  return titleOf(first ?? ask).replace(/\.$/, "");
}

/** The AIs a job can be given to, with what each may do. Whether one costs nothing more is looked at when it is asked. */
function choices(d: StandingRouteDeps): { id: string; name: string; web: boolean; notes: boolean; outside: boolean }[] {
  return connected(d.ais.get(), d.named).map((a) => ({ id: a.id, name: a.name, web: a.web === true, notes: a.notes, outside: a.outside }));
}

function view(d: StandingRouteDeps, job: StandingJob): Record<string, unknown> {
  const project = job.projectId === null ? null : d.store.getProject(job.projectId);
  return {
    id: job.id, title: job.title, ask: job.ask, project: project ? { id: project.id, name: project.name } : null, web: job.web, rule: job.rule, when: ruleWords(job.rule),
    ai: job.ai, aiName: job.aiName, chatId: keptFor(d.chat, d.store).has(job.chatId) ? job.chatId : null, nextRunAt: job.nextRunAt, paused: job.paused, lastAt: job.lastAt, problem: job.problem, running: d.runner.running === job.id, waiting: d.runner.waits(job.id),
  };
}

/** The answer in Chat that a job is made from, or what is wrong. */
function placeOf(v: unknown): AnswerPlace | null | string {
  if (v === undefined) return null;
  const { chatId, turnId, ...more } = (typeof v === "object" && v !== null ? v : {}) as Record<string, unknown>;
  if (typeof chatId !== "string" || typeof turnId !== "number" || !Number.isSafeInteger(turnId) || Object.keys(more).length > 0) return "from must name a conversation and a turn";
  return { chatId, turnId };
}

const list = (d: StandingRouteDeps, more: Record<string, unknown> = {}): Record<string, unknown> => ({ jobs: d.jobs.list().map((j) => view(d, j)), ais: choices(d), chat: d.ais.get().chat, canWeb: TOOLS.filter((t) => t.web === true).map((t) => t.name), ...more });

/** What the owner may change about one that is there: what it does, when, for which project and with which AI. Whether it looks on the web stays as it was made, as what it wrote before came from there or from the notes. */
async function change(d: StandingRouteDeps, job: StandingJob, b: Record<string, unknown>): Promise<StandingReply> {
  const ask = typeof b.ask === "string" ? b.ask.replace(/\u0000/g, "").trim() : "";
  if (ask === "" || ask.length > LOCAL_MAX_QUESTION) return no(`Say what it should do, in 1 to ${LOCAL_MAX_QUESTION.toLocaleString("en-GB")} characters.`);
  const title = typeof b.title === "string" ? b.title.replace(/[\s\p{Cc}]+/gu, " ").trim() : "";
  if ([...title].length > 80) return no("A name is at most 80 characters.");
  if (b.projectId !== null && (typeof b.projectId !== "number" || !Number.isSafeInteger(b.projectId) || !d.store.getProject(b.projectId))) return no("no such project", 404);
  const rule = readRule(b);
  if (typeof rule === "string") return no(rule);
  let { aiName } = job;
  if (b.ai !== job.ai) {
    if (typeof b.ai !== "string" || !choices(d).some((c) => c.id === b.ai)) return no("Choose an AI for it.");
    const fit = await d.runner.fit(b.ai, job.web);
    if (!fit.ok) return no(fit.away ? `${fit.error} Try again in a moment.` : fit.error, 409);
    aiName = fit.by.name === "" ? LOCAL_NAME : fit.by.name;
  }
  if (d.jobs.get(job.id) === null) return no("no such job", 404);
  d.jobs.change(job.id, { title: title === "" ? nameOf(ask) : title, ask, projectId: b.projectId, rule, ai: b.ai as string, aiName });
  return { status: 200, body: list(d) };
}

/** Answers a request about standing jobs, or null when the address is not one of these. */
export async function standingRoute(d: StandingRouteDeps, method: string, path: string, body: (keys: string[]) => Promise<Record<string, unknown> | string>): Promise<StandingReply | null> {
  if (path === "/api/standing" && method === "GET") return { status: 200, body: list(d) };
  const answer = /^\/api\/standing\/from\/([A-Za-z0-9-]{1,64})\/([1-9]\d{0,14})$/.exec(path);
  if (answer && method === "GET") {
    const from = fromAnswer(d, { chatId: answer[1]!, turnId: Number(answer[2]) });
    return from === null ? no("That answer is not there any more. Ask the question again.", 404) : { status: 200, body: list(d, { from }) };
  }
  if (path === "/api/standing" && method === "POST") {
    const b = await body(["ask", "title", "projectId", "web", "every", "day", "hour", "minute", "ai", "from"]);
    if (typeof b === "string") return no(b);
    const before = d.once?.find(b) ?? null;
    if (before !== null && d.jobs.get(before) !== null) return { status: 200, body: list(d, { made: before }) };
    const ask = typeof b.ask === "string" ? b.ask.replace(/\u0000/g, "").trim() : "";
    if (ask === "" || ask.length > LOCAL_MAX_QUESTION) return no(`Say what it should do, in 1 to ${LOCAL_MAX_QUESTION.toLocaleString("en-GB")} characters.`);
    const title = typeof b.title === "string" ? b.title.replace(/[\s\p{Cc}]+/gu, " ").trim() : "";
    if ([...title].length > 80) return no("A name is at most 80 characters.");
    if (b.projectId !== undefined && b.projectId !== null && (typeof b.projectId !== "number" || !Number.isSafeInteger(b.projectId) || !d.store.getProject(b.projectId))) return no("no such project", 404);
    if (b.web !== undefined && typeof b.web !== "boolean") return no("web must be yes or no");
    const rule = readRule(b);
    if (typeof rule === "string") return no(rule);
    if (typeof b.ai !== "string" || !choices(d).some((c) => c.id === b.ai)) return no("Choose an AI for it.");
    const from = placeOf(b.from);
    if (typeof from === "string") return no(from);
    const projectId = typeof b.projectId === "number" ? b.projectId : null, web = b.web === true;
    // Pressed again under the same answer, or on another device: the job that is there is meant.
    const had = from === null ? undefined : d.jobs.list().find((j) => sameWords(j.ask, ask) && j.projectId === projectId && j.web === web);
    if (had !== undefined) return { status: 200, body: list(d, { made: had.id, had: true }) };
    if (d.jobs.list().length >= MOST_STANDING) return no(`There can be ${MOST_STANDING} standing jobs. End one first.`, 409);
    const fit = await d.runner.fit(b.ai, web);
    if (!fit.ok) return no(fit.away ? `${fit.error} Try again in a moment.` : fit.error, 409);
    // The same press may have come again while the AI was looked at, and been quicker.
    const since = d.once?.find(b) ?? null;
    if (since !== null && d.jobs.get(since) !== null) return { status: 200, body: list(d, { made: since }) };
    const job = d.jobs.add({ title: title === "" ? nameOf(ask) : title, ask, projectId, web, rule, ai: b.ai, aiName: fit.by.name === "" ? LOCAL_NAME : fit.by.name });
    d.once?.keep(b, job.id);
    const first = from === null ? null : firstOfJob(d, from, { ask, web, projectId, ai: b.ai });
    if (first !== null) {
      // The owner has read what it gives, and asking for it again now would only say that nothing changed.
      d.jobs.began(job.id, keptFor(d.chat, d.store).begin(job.chatId, job.title, first.id), first.askedAt);
      return { status: 201, body: list(d, { made: job.id }) };
    }
    if (rule.every === "once") return { status: 201, body: list(d, { made: job.id }) };
    // It is run at once, so that the owner sees what it gives before it ever runs by itself.
    const started = d.runner.ask(job.id);
    return { status: 201, body: list(d, { made: job.id, started }) };
  }
  const one = /^\/api\/standing\/([1-9]\d{0,14})\/(run|stop|pause|resume|end|change)$/.exec(path);
  if (!one || method !== "POST") return null;
  const b = await body(one[2] === "change" ? ["ask", "title", "projectId", "every", "day", "hour", "minute", "ai"] : []);
  if (typeof b === "string") return no(b);
  const id = Number(one[1]);
  if (d.jobs.get(id) === null) return no("no such job", 404);
  if (one[2] === "run") {
    return d.runner.ask(id) ? { status: 202, body: list(d) } : no(FULL, 409);
  }
  if (one[2] === "stop") { d.runner.halt(id); return { status: 200, body: list(d) }; }
  if (one[2] === "change") return change(d, d.jobs.get(id)!, b);
  if (one[2] === "end") { d.runner.halt(id); d.jobs.end(id); } else d.jobs.pause(id, one[2] === "pause");
  return { status: 200, body: list(d) };
}
