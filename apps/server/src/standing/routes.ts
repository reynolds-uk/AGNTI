// The standing jobs' requests: the list, a new one, and running, pausing, going on with and ending one.
import type { RecordStore } from "../record/record.ts";
import { titleOf } from "../chat/conversations.ts";
import { LOCAL_MAX_QUESTION } from "../chat/prompt.ts";
import { LOCAL_NAME, TOOL_PREFIX } from "../ais/answerer.ts";
import { LOCAL_ID } from "../ais/store.ts";
import type { AiStore } from "../ais/store.ts";
import type { Chosen } from "../ais/answerer.ts";
import { readRule, ruleWords } from "../../../../packages/shared/src/standing-rule.ts";
import { TOOLS } from "../../../../packages/engines/src/ai-door/tools.ts";
import { MOST_STANDING } from "./store.ts";
import type { StandingJob, StandingStore } from "./store.ts";
import type { StandingRunner } from "./runner.ts";

export interface StandingRouteDeps { store: RecordStore; jobs: StandingStore; runner: StandingRunner; ais: AiStore; named: (id: string) => Chosen; /** Whether there is a conversation to open. */ has: (chatId: string) => boolean }
export interface StandingReply { status: number; body: unknown }
const no = (error: string, status = 400): StandingReply => ({ status, body: { error } });
const BUSY = "Another standing job is running. Try again when it is done.";

/** Its first sentence, when that says enough, without the names and details that follow. */
function nameOf(ask: string): string {
  const first = /^[^\n]{12,59}?[.?!](?=\s|$)/.exec(ask)?.[0];
  return titleOf(first ?? ask).replace(/\.$/, "");
}

/** The AIs a job can be given to, with what each may do. Whether one costs nothing more is looked at when it is asked. */
function choices(d: StandingRouteDeps): { id: string; name: string; web: boolean; notes: boolean; outside: boolean }[] {
  const ais = d.ais.get();
  return [LOCAL_ID, ...Object.keys(ais.tools).map((t) => `${TOOL_PREFIX}${t}`), ...ais.keyed.map((k) => k.id)].flatMap((id) => {
    const c = d.named(id);
    return c.ok ? [{ id, name: c.answerer.name === "" ? LOCAL_NAME : c.answerer.name, web: c.answerer.web === true, notes: c.answerer.notes, outside: c.answerer.outside }] : [];
  });
}

function view(d: StandingRouteDeps, job: StandingJob): Record<string, unknown> {
  const project = job.projectId === null ? null : d.store.getProject(job.projectId);
  return {
    id: job.id, title: job.title, ask: job.ask, project: project ? { id: project.id, name: project.name } : null, web: job.web, rule: job.rule, when: ruleWords(job.rule),
    ai: job.ai, aiName: job.aiName, chatId: d.has(job.chatId) ? job.chatId : null, nextRunAt: job.nextRunAt, paused: job.paused, lastAt: job.lastAt, problem: job.problem, running: d.runner.running === job.id,
  };
}

const list = (d: StandingRouteDeps, more: Record<string, unknown> = {}): Record<string, unknown> => ({ jobs: d.jobs.list().map((j) => view(d, j)), ais: choices(d), chat: d.ais.get().chat, canWeb: TOOLS.filter((t) => t.web === true).map((t) => t.name), ...more });

/** Answers a request about standing jobs, or null when the address is not one of these. */
export async function standingRoute(d: StandingRouteDeps, method: string, path: string, body: (keys: string[]) => Promise<Record<string, unknown> | string>): Promise<StandingReply | null> {
  if (path === "/api/standing" && method === "GET") return { status: 200, body: list(d) };
  if (path === "/api/standing" && method === "POST") {
    const b = await body(["ask", "title", "projectId", "web", "every", "day", "hour", "minute", "ai"]);
    if (typeof b === "string") return no(b);
    const ask = typeof b.ask === "string" ? b.ask.replace(/\u0000/g, "").trim() : "";
    if (ask === "" || ask.length > LOCAL_MAX_QUESTION) return no(`Say what it should do, in 1 to ${LOCAL_MAX_QUESTION.toLocaleString("en-GB")} characters.`);
    const title = typeof b.title === "string" ? b.title.replace(/[\s\p{Cc}]+/gu, " ").trim() : "";
    if ([...title].length > 80) return no("A name is at most 80 characters.");
    if (b.projectId !== undefined && b.projectId !== null && (typeof b.projectId !== "number" || !Number.isSafeInteger(b.projectId) || !d.store.getProject(b.projectId))) return no("no such project", 404);
    if (b.web !== undefined && typeof b.web !== "boolean") return no("web must be yes or no");
    const rule = readRule(b);
    if (typeof rule === "string") return no(rule);
    if (typeof b.ai !== "string" || !choices(d).some((c) => c.id === b.ai)) return no("Choose an AI for it.");
    if (d.jobs.list().length >= MOST_STANDING) return no(`There can be ${MOST_STANDING} standing jobs. End one first.`, 409);
    const fit = await d.runner.fit(b.ai, b.web === true);
    if (!fit.ok) return no(fit.away ? `${fit.error} Try again in a moment.` : fit.error, 409);
    const job = d.jobs.add({ title: title === "" ? nameOf(ask) : title, ask, projectId: typeof b.projectId === "number" ? b.projectId : null, web: b.web === true, rule, ai: b.ai, aiName: fit.by.name === "" ? LOCAL_NAME : fit.by.name });
    // It is run at once, so that the owner sees what it gives before it ever runs by itself.
    const started = d.runner.start(job.id);
    return { status: 201, body: list(d, { made: job.id, started }) };
  }
  const one = /^\/api\/standing\/([1-9]\d{0,14})\/(run|pause|resume|end)$/.exec(path);
  if (!one || method !== "POST") return null;
  const b = await body([]);
  if (typeof b === "string") return no(b);
  const id = Number(one[1]);
  if (d.jobs.get(id) === null) return no("no such job", 404);
  if (one[2] === "run") {
    if (d.runner.running === id) return { status: 202, body: list(d) };
    if (!d.runner.start(id)) return no(BUSY, 409);
    return { status: 202, body: list(d) };
  }
  if (one[2] === "end") { d.runner.halt(id); d.jobs.end(id); } else d.jobs.pause(id, one[2] === "pause");
  return { status: 200, body: list(d) };
}
