// What the AIs were used for, for the page Your AIs, and the share that AGNTI may take by itself. The advice is worked out
// here in plain code from the counts. No AI is asked how the AIs are doing.
import { TOOL_PREFIX } from "./answerer.ts";
import type { AiStore } from "./store.ts";
import { SHARES, UNREAD_MOST } from "./use.ts";
import type { Purpose, UseBook } from "./use.ts";
import type { StandingStore } from "../standing/store.ts";

export interface UseRouteDeps { use: UseBook; ais: AiStore; standing: StandingStore }

export interface UseView {
  /** Questions a day. */
  share: number; shares: readonly number[];
  ais: { id: string; name: string; asked: number; failed: number; /** By itself today. */ today: number; by: Record<Purpose, number>; rest: { since: string; until: string } | null }[];
  jobs: { id: number; title: string; chatId: string; took: number; unread: number }[];
  advice: string[];
}

const total = (by: Record<Purpose, number>): number => by.you + by.jobs + by.summaries + by.building;

export function useView(d: UseRouteDeps): UseView {
  const { tools, keyed } = d.ais.get();
  const all = [...Object.entries(tools).map(([id, t]) => ({ id: `${TOOL_PREFIX}${id}`, name: t.name })), ...keyed.map((k) => ({ id: k.id, name: k.name }))];
  const ais = all.map((a) => ({ ...a, ...d.use.week(a.id), rest: d.use.rest(a.id) }));
  const jobs = d.standing.list().filter((j) => !j.paused).map((j) => ({ id: j.id, title: j.title, chatId: j.chatId, took: d.use.ofJob(j.id), unread: d.standing.unread(j.id) }))
    .filter((j) => j.took > 0 || j.unread >= UNREAD_MOST).sort((a, b) => b.took - a.took || a.id - b.id);
  const advice: string[] = [];
  for (const j of jobs) if (j.unread >= UNREAD_MOST) advice.push(`“${j.title}” waits, because its last ${UNREAD_MOST} answers have not been read. Read one to go on, or end it if you don't need it.`);
  const jobsTook = jobs.reduce((n, j) => n + j.took, 0), top = jobs[0];
  if (top !== undefined && jobs.length > 1 && top.unread < UNREAD_MOST && top.took >= 20 && top.took * 2 > jobsTook) advice.push(`“${top.title}” took ${top.took} of the ${jobsTook} questions that your standing jobs took in 30 days. If you don't need it that often, run it less.`);
  for (const a of ais) if (a.failed >= 3 && a.failed * 3 >= a.asked) advice.push(`${a.failed} of the ${a.asked} times ${a.name} was asked in seven days came to nothing. Try it under Your AIs, or choose another.`);
  for (const a of ais) if (a.by.building >= 50 && a.by.building * 2 > total(a.by)) advice.push(`Changes to your projects took most of ${a.name}. Smaller requests take less, and a smaller model is often enough for words and colours.`);
  return { share: d.use.share, shares: SHARES, ais, jobs: jobs.slice(0, 10), advice: advice.slice(0, 5) };
}

export async function useRoute(d: UseRouteDeps, method: string, path: string, body: () => Promise<Record<string, unknown> | string>): Promise<{ status: number; body: unknown } | null> {
  if (path !== "/api/use" || (method !== "GET" && method !== "PUT")) return null;
  if (method === "PUT") {
    const b = await body();
    if (typeof b === "string") return { status: 400, body: { error: b } };
    if (!SHARES.includes(b.share as 50)) return { status: 400, body: { error: `The share is one of ${SHARES.join(", ")} questions a day.` } };
    d.use.setShare(b.share as number);
  }
  return { status: 200, body: useView(d) };
}
