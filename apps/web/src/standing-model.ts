// Standing jobs: what the server says of them, and the words and choices on the screen. Pure functions.
import { EVERY, nextTime, readRule } from "../../../packages/shared/src/standing-rule.ts";
import type { StandingRule } from "../../../packages/shared/src/standing-rule.ts";
import { clock, ordinal } from "./dates.ts";

export interface StandingJob {
  id: number; title: string; ask: string; project: { id: number; name: string } | null; web: boolean; when: string;
  ai: string; aiName: string; chatId: string | null; nextRunAt: string | null; paused: boolean; lastAt: string | null; problem: string | null; running: boolean; /** It waits its turn. */ waiting: boolean; rule: StandingRule | null;
}
export interface StandingAi { id: string; name: string; web: boolean; notes: boolean; outside: boolean }
export interface StandingView { jobs: StandingJob[]; ais: StandingAi[]; chat: string; /** The names of those that can look at the web, connected or not. */ canWeb: string[]; made: number | null; started: boolean; /** The one that was made was there already. */ had: boolean }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const whole = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : null);

export function parseStanding(v: unknown): StandingView | null {
  if (!isObj(v) || !Array.isArray(v.jobs) || !Array.isArray(v.ais)) return null;
  const jobs: StandingJob[] = [];
  for (const j of v.jobs as unknown[]) {
    if (!isObj(j)) continue;
    const id = whole(j.id), title = text(j.title);
    if (id === null || title === null) continue;
    const p = isObj(j.project) ? { id: whole(j.project.id), name: text(j.project.name) } : null;
    jobs.push({ id, title, ask: text(j.ask) ?? "", project: p?.id && p.name ? { id: p.id, name: p.name } : null, web: j.web === true, when: text(j.when) ?? "", ai: text(j.ai) ?? "", aiName: text(j.aiName) ?? "",
      chatId: text(j.chatId), nextRunAt: text(j.nextRunAt), paused: j.paused === true, lastAt: text(j.lastAt), problem: text(j.problem), running: j.running === true, waiting: j.waiting === true, rule: ((r) => (typeof r === "string" ? null : r))(readRule(isObj(j.rule) ? j.rule : {})) });
  }
  const ais = (v.ais as unknown[]).flatMap((a) => (isObj(a) && text(a.id) && text(a.name) ? [{ id: String(a.id), name: String(a.name), web: a.web === true, notes: a.notes === true, outside: a.outside === true }] : []));
  return { jobs, ais, chat: text(v.chat) ?? "", canWeb: Array.isArray(v.canWeb) ? v.canWeb.filter((n): n is string => text(n) !== null) : [], made: whole(v.made), started: v.started === true, had: v.had === true };
}

export const STANDING_TITLE = "Standing jobs";
export const STANDING_NEW = "Something for later";
export const STANDING_OFFER = "You ask for something once, and AGNTI does it again at the time you set. What it writes waits for you on Today.";
export const STANDING_OFFLINE = "They go on without this device, and show here when you are back online.";
/** Said before it is made. Only one runs at a time, and one that never worked does not run by itself. */
export const onceWords = (jobs: readonly StandingJob[]): string => `${jobs.some((j) => j.running) ? "Another one is running, so it runs once when that is done, and you can see what it gives." : "It runs once now, so you can see what it gives."} When it has worked once, it runs by itself.`;
export const STANDING_END_BODY = "It will not run again. What it wrote stays in Chat.";

export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((label, i) => ({ value: String((i + 1) % 7), label }));
export const DATES = Array.from({ length: 28 }, (_, i) => ({ value: String(i + 1), label: `The ${ordinal(i + 1)}` }));
export const HOW_OFTEN: { value: StandingRule["every"]; label: string }[] = [
  { value: "once", label: "Once" }, { value: "day", label: "Every day" }, { value: "weekday", label: "Every weekday" }, { value: "week", label: "Every week" }, { value: "month", label: "Every month" },
];

export interface StandingForm { ask: string; web: boolean; every: StandingRule["every"]; weekday: string; date: string; time: string; projectId: number | null; ai: string }
export const EMPTY_FORM: StandingForm = { ask: "", web: false, every: "week", weekday: "1", date: "1", time: "07:00", projectId: null, ai: "" };

/** Ways to begin. The first two need nothing filled in, and name nothing a note would hold: then the AI is told of all of them. */
export const STARTERS: { ask: string; line: string; form: Partial<StandingForm> }[] = [
  { ask: "What needs me this week, in all my projects?", line: "Every Monday at 07:00, from your notes", form: { every: "week", weekday: "1", time: "07:00" } },
  { ask: "What are my latest decisions, and what is outstanding?", line: "Every Friday at 16:00, from your notes", form: { every: "week", weekday: "5", time: "16:00" } },
  { ask: "What needs me today, and what should I look at first?", line: "Every weekday at 07:00, from your notes", form: { every: "weekday", time: "07:00" } },
  { ask: "What changed at these companies? Look at their news, prices and job adverts: ", line: "Every Monday at 07:00, from the web", form: { every: "week", weekday: "1", time: "07:00", web: true } },
];

/** The AIs that can do this kind of job. */
export const able = (ais: readonly StandingAi[], web: boolean): StandingAi[] => ais.filter((a) => (web ? a.web : a.notes));

/** The one chosen, or Chat's, or the first that can. Empty when none can. */
export function aiFor(view: Pick<StandingView, "ais" | "chat">, form: Pick<StandingForm, "web" | "ai">): string {
  const can = able(view.ais, form.web);
  return (can.find((a) => a.id === form.ai) ?? can.find((a) => a.id === view.chat) ?? can[0])?.id ?? "";
}

/** When something that is done once will be done. */
export function onceAt(form: StandingForm, now: Date): string | null {
  const rule = ruleOf(form);
  return form.every !== "once" || typeof rule === "string" ? null : `It is done ${whenWords(nextTime(rule, now).toISOString(), now)}, and what it writes waits for you on Today.`;
}
/** Why no AI can do this kind of job yet, or null. */
export function noneWords({ ais, canWeb }: Pick<StandingView, "ais" | "canWeb">, web: boolean): string | null {
  if (able(ais, web).length > 0) return null;
  return web ? `None of the AIs you connected can look at the web from here yet.${canWeb.length === 0 ? "" : ` ${canWeb.join(" or ")} can: connect it under Your AIs.`}` : "No AI may read your notes yet. Allow one under Your AIs, or set up one on your own computer.";
}

/** What is read, and by whom, said before it is made. */
export function readsWords(ais: readonly StandingAi[], id: string, web: boolean, once = false): string {
  const ai = ais.find((a) => a.id === id);
  if (ai === undefined) return "";
  if (web) return `${ai.name} searches the web and is given none of your notes.`;
  return ai.outside ? `${ai.name} is sent what bears on it in your notes${once ? "" : ", each time"}. Confidential notes are left out.` : "It reads your notes on this computer, and nothing leaves it.";
}

export interface StandingBody { ask: string; web: boolean; every: string; day: number | null; hour: number; minute: number; projectId: number | null; ai: string; /** The answer in Chat it is made from. */ from?: { chatId: string; turnId: number } }

/** One that is there, in the form it was made with. */
export function formOf(j: StandingJob): StandingForm {
  const two = (n: number): string => String(n).padStart(2, "0"), r = j.rule;
  return { ask: j.ask, web: j.web, projectId: j.project?.id ?? null, ai: j.ai, every: r?.every ?? "week", weekday: r?.every === "week" && r.day !== null ? String(r.day) : "1", date: r?.every === "month" && r.day !== null ? String(r.day) : "1", time: r === null ? "07:00" : `${two(r.hour)}:${two(r.minute)}` };
}
export const CHANGE_TITLE = "Change this job";

/** When the form says it runs, or what is missing. */
export function ruleOf(form: StandingForm): StandingRule | string {
  const [h, m] = form.time.split(":").map(Number);
  return readRule({ every: form.every, day: form.every === "week" ? Number(form.weekday) : Number(form.date), hour: form.time === "" ? undefined : h, minute: m });
}

export function bodyOf(form: StandingForm, ai: string): { ok: true; body: StandingBody } | { ok: false; field: "ask" | "time" | "ai"; words: string } {
  const ask = form.ask.trim();
  if (ask === "") return { ok: false, field: "ask", words: "Say what it should do." };
  if (/:$/.test(ask)) return { ok: false, field: "ask", words: "Finish the sentence, for example with the names." };
  const rule = ruleOf(form);
  if (typeof rule === "string") return { ok: false, field: "time", words: rule };
  if (ai === "") return { ok: false, field: "ai", words: "Choose an AI for it." };
  return { ok: true, body: { ask, web: form.web, ...rule, projectId: form.projectId, ai } };
}

/** "on Monday the 4th at 07:00" */
export const whenWords = (iso: string, now: Date): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000);
  const day = days === 0 ? "today" : days === 1 ? "tomorrow" : days === -1 ? "yesterday" : `on ${DAYS[(d.getDay() + 6) % 7]!.label} the ${ordinal(d.getDate())}`;
  return `${day} at ${clock(d)}`;
};

/** What comes after a run that did not work. */
function thenWords(j: StandingJob, now: Date): string {
  if (j.rule?.every === "once" && j.nextRunAt === null) return "Press Run now to try again.";
  if (j.nextRunAt === null) return "It does not run by itself until it has worked once. Press Run now to try again.";
  if (j.paused) return "It is paused, and does not run until you let it.";
  return Date.parse(j.nextRunAt) <= now.getTime() ? "AGNTI tries again as soon as it can." : `AGNTI tries again ${whenWords(j.nextRunAt, now)}.`;
}

/** How it stands, in one line, and whether that is bad news. */
export function stateWords(j: StandingJob, now: Date): { words: string; bad: boolean } {
  if (j.running) return { words: `${j.aiName} is working on it now.`, bad: false };
  if (j.problem !== null) return { words: `It did not work ${j.lastAt === null ? "" : whenWords(j.lastAt, now)}. ${j.problem} ${thenWords(j, now)}`.replace(" .", "."), bad: true };
  if (j.paused) return { words: "Paused. It does not run until you let it.", bad: false };
  if (j.rule?.every === "once") return { words: j.nextRunAt === null ? "Done. Read what it wrote, and it leaves this list." : Date.parse(j.nextRunAt) <= now.getTime() ? "It is done as soon as it can be." : `It is done ${whenWords(j.nextRunAt, now)}.`, bad: false };
  if (j.nextRunAt === null) return { words: "It has not run yet. Press Run now to start it.", bad: false };
  const last = `Last ran ${j.lastAt === null ? "" : whenWords(j.lastAt, now)}.`;
  // Its time has passed while another one was running, or while the computer was off.
  if (Date.parse(j.nextRunAt) <= now.getTime()) return { words: `${last} It was due ${whenWords(j.nextRunAt, now)}, and runs as soon as it can.`, bad: false };
  return { words: `${last} Next ${whenWords(j.nextRunAt, now)}.`, bad: false };
}

/** "Every Monday at 07:00, from the web" */
export const howWords = (j: StandingJob): string => `${j.when}, from ${j.web ? "the web" : "your notes"}`;
/** The same as `stateWords` for the list, where the line above says already when it runs. */
export function rowWords(j: StandingJob, now: Date): { words: string; bad: boolean } {
  const usual = !j.running && !j.paused && j.problem === null && j.lastAt !== null && j.nextRunAt !== null && Date.parse(j.nextRunAt) > now.getTime();
  return usual ? { words: `Last ran ${whenWords(j.lastAt!, now)}`, bad: false } : stateWords(j, now);
}
export const everyIs = (v: string): v is StandingRule["every"] => (EVERY as readonly string[]).includes(v);
