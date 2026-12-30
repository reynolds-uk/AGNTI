// How much the AIs were used, and by what: the shape of the answer and the words on Your AIs. No React here.
import { clock, theDay } from "./dates.ts";

export type Purpose = "you" | "jobs" | "summaries" | "building";
export interface AiUse { id: string; name: string; asked: number; failed: number; today: number; by: Record<Purpose, number>; rest: { since: string; until: string } | null }
export interface JobUse { id: number; title: string; chatId: string; took: number; unread: number }
export interface UseView { share: number; shares: number[]; ais: AiUse[]; jobs: JobUse[]; advice: string[] }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const whole = (v: unknown): number => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : 0);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function readUse(v: unknown): UseView | null {
  if (!isObj(v) || whole(v.share) === 0 || !Array.isArray(v.ais)) return null;
  return {
    share: whole(v.share), shares: list(v.shares).map(whole).filter((n) => n > 0), advice: list(v.advice).filter((a): a is string => typeof a === "string"),
    ais: v.ais.flatMap((a) => (isObj(a) && typeof a.id === "string" && typeof a.name === "string" && isObj(a.by) ? [{
      id: a.id, name: a.name, asked: whole(a.asked), failed: whole(a.failed), today: whole(a.today), by: { you: whole(a.by.you), jobs: whole(a.by.jobs), summaries: whole(a.by.summaries), building: whole(a.by.building) },
      rest: isObj(a.rest) && Number.isFinite(Date.parse(String(a.rest.until))) ? { since: String(a.rest.since), until: String(a.rest.until) } : null,
    }] : [])),
    jobs: list(v.jobs).flatMap((j) => (isObj(j) && typeof j.title === "string" && typeof j.chatId === "string" ? [{ id: whole(j.id), title: j.title, chatId: j.chatId, took: whole(j.took), unread: whole(j.unread) }] : [])),
  };
}

export const USE_TITLE = "Use in the last seven days";
export const USE_NONE = "Nothing yet. What your AIs are used for is counted here, so that a plan is never worn out without you knowing.";
export const USE_WHAT = "One question is about what an ordinary question to Chat takes. A long answer, or a change to a project's code, counts as more.";
export const SHARE_TITLE = "What AGNTI may use by itself";
export const SHARE_WHAT = "Standing jobs and new summaries stop for the day when they have taken this much from one AI. What you ask is never held back.";
const WHAT: Record<Purpose, string> = { you: "your questions", jobs: "standing jobs", summaries: "summaries", building: "changes to projects" };

export const questionsWords = (n: number): string => (n === 1 ? "1 question" : `${n.toLocaleString("en-GB")} questions`);
export const useTotal = (a: AiUse): number => a.by.you + a.by.jobs + a.by.summaries + a.by.building;
/** "30 for your questions, 8 for standing jobs", the largest first. */
export function useLine(a: AiUse): string {
  const parts = (Object.keys(WHAT) as Purpose[]).filter((p) => a.by[p] > 0).sort((x, y) => a.by[y] - a.by[x]);
  if (parts.length === 1) return `All for ${WHAT[parts[0]!]}`;
  return parts.map((p) => `${a.by[p]} for ${WHAT[p]}`).join(", ").replace(/^./, (c) => c.toUpperCase());
}
export function restWords(rest: { until: string }, now = new Date()): string {
  const d = new Date(rest.until), next = new Date(now);
  next.setDate(next.getDate() + 1);
  return `Its limit is reached. AGNTI leaves it alone until ${d.toDateString() === now.toDateString() ? "" : `${d.toDateString() === next.toDateString() ? "tomorrow" : theDay(d)} at `}${clock(d)}`;
}
export const shareWords = (n: number): string => `${n} questions a day from each AI`;
/** Only those that were used or are left alone now, the most used first. */
export const usedAis = (v: UseView): AiUse[] => v.ais.filter((a) => a.asked > 0 || a.rest !== null).sort((a, b) => useTotal(b) - useTotal(a) || a.name.localeCompare(b.name, "en"));
