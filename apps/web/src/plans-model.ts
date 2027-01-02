// What is left of the plans, and what happens when one runs out: the shape of the answer and the words on Your AIs. No React here.
import { whenWords } from "./dates.ts";

export type PlanLeft = { left: number; window: string | null; resets: string | null } | { until: string | null };
export interface Plans {
  routes: { on: boolean; reached: boolean; installed: boolean; installing: boolean; /** It comes with the first plan that is connected. */ waits: boolean; wrong: string | null; at: string | null; /** Why it gave no answer when it was last asked. */ silent: string | null; /** It is being asked now. */ asking: boolean };
  /** The AIs it can tell for today. */
  tells: string[]; keep: number; keeps: number[]; takeOver: boolean; left: Record<string, PlanLeft>;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const day = (v: unknown): string | null => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? v : null);

export function readPlans(v: unknown): Plans | null {
  if (!isObj(v) || !isObj(v.routes) || !isObj(v.left) || typeof v.keep !== "number" || !Array.isArray(v.keeps)) return null;
  const r = v.routes;
  const left: Plans["left"] = {};
  for (const [id, l] of Object.entries(v.left)) if (isObj(l)) left[id] = typeof l.left === "number" ? { left: l.left, window: text(l.window), resets: day(l.resets) } : { until: day(l.until) };
  return {
    routes: { on: r.on === true, reached: r.reached === true, installed: r.installed === true, installing: r.installing === true, waits: r.waits === true, wrong: text(r.wrong), at: day(r.at), silent: text(r.silent), asking: r.asking === true },
    tells: Array.isArray(v.tells) ? v.tells.filter((n): n is string => typeof n === "string") : [], keep: v.keep, keeps: v.keeps.filter((n): n is number => typeof n === "number"), takeOver: v.takeOver === true, left,
  };
}

export const PLANS_TITLE = "Routes";
export const ROUTES_LINE = "Knows what is left of each plan, when it starts again, and who goes on when one runs out.";
export const KEEP_SHORT = "Keep for me", OVER_SHORT = "When one runs out";
export const OVER_OPTIONS = { over: "Another takes over", wait: "It waits for me" };
export const LEFT_TITLE = "How Routes works here";
export const TAKE_OVER_TITLE = "Let another AI take over";
export const ROUTES_PAGE = "https://routes.sh";
export const ROUTES_WHAT = "Routes is a free, open program of its own. It asks the programs of the plans you are signed in to how much is left, and uses up none of a plan.";
/** "Today it can tell for A and B." */
export const tellsWords = (names: readonly string[]): string => (names.length === 0 ? "" : ` Today it can tell for ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`}.`);
export const ROUTES_GIVES = [
  "What is left stands beside each plan, before you need it.",
  "What AGNTI does by itself stops while there is still something left for you.",
  "If you wrote down in Routes which AI goes first, AGNTI goes by that when another one takes over.",
];
export const ROUTES_WITHOUT = "Without it AGNTI works as it does now, and learns of a limit when it meets one.";
export const ROUTES_INSTALL = "It is not on AGNTI's computer yet. AGNTI fetches it from routes.sh, and it goes in a folder of its own. It is not put into your AIs.";
/** Said on the first set-up, before anything is fetched. */
export const routesComes = (names: readonly string[]): string => `With ${names.length === 0 ? "your first plan" : names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`} comes Routes, a free program from routes.sh. It sees how much of your plan is left, so that jobs stop while there is still some for you.`;
export const ROUTES_LEFT_OUT = "Routes is left out. AGNTI learns of a limit when it meets one.";
export const ROUTES_LEAVE = "Leave it out", ROUTES_TAKE = "Use Routes";
export const ROUTES_AWAY = "The program that would ask Routes could not be reached. It runs beside AGNTI on its computer.";
/** Why there is no answer, and what holds until there is one. */
export const silentWords = (why: string): string => `Routes gave no answer: ${why.replace(/[.\s]+$/, "")}. Until it does, AGNTI learns of a limit when it meets one.`;
export const KEEP_TITLE = "What you keep for yourself";
export const KEEP_WHAT = "Standing jobs and new summaries wait when less than this is left of a plan. What you ask is never held back.";
export const TAKE_OVER_WHAT = [
  "In Chat, your question then goes on to the next AI when the one you chose is at its limit. The local AI comes last, because it is the smallest. Files, a mail, the web and code go to nobody but the AI you were told of.",
  "A standing job is done by another AI too, so it is there when you need it, if that one has passed the test for working by itself.",
  "It is only an AI that you connected, that may see the same as the first, and that adds to no bill. The answer says who wrote it.",
];
export const TAKE_OVER_YES = "Another one takes over", TAKE_OVER_NO = "It waits for me";

export const keepWords = (n: number): string => (n === 0 ? "Nothing. AGNTI may use it all" : `${n}% of each plan`);

/** "until 15:00", "until tomorrow at 09:00", "until the 4th of January at 09:00" */
const untilWords = (iso: string, now: Date): string => `until ${whenWords(iso, now).replace(/^(at|on) /, "")}`;
/** How full the bar beside a plan is, from 0 to 100. */
export const leftShare = (l: PlanLeft): number => ("left" in l ? Math.round(Math.max(0, Math.min(1, l.left)) * 100) : 0);
/** Under the name of a plan: "58% left until tomorrow at 09:00". */
export function leftWords(l: PlanLeft, now = new Date()): string {
  if (!("left" in l)) return `At its limit${l.until === null ? "" : `. It opens ${whenWords(l.until, now)}`}`;
  return `${Math.round(l.left * 100)}% left ${l.resets !== null ? untilWords(l.resets, now) : l.window === null ? "of the plan" : `of the ${l.window}`}`;
}
export function routesLine(p: Plans, now = new Date()): string {
  if (p.routes.installing) return "Routes is being put in";
  if (!p.routes.on) return "Routes is left out";
  if (p.routes.waits) return "Comes with your first plan";
  if (!p.routes.reached || !p.routes.installed) return "Routes could not be asked";
  if (p.routes.at === null && p.routes.asking) return "Routes is looking";
  if (p.routes.at === null) return p.routes.silent === null ? "Routes has not been asked yet" : "Routes gave no answer";
  return `Looked ${whenWords(p.routes.at, now)}`;
}
