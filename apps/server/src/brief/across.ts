// Every project on one page: where each one stands in a line or two, out of the brief that an AI wrote of it, with what is
// due. Read from the record; no model is asked here.
import type { RecordStore } from "../record/record.ts";
import { attentionWithPromiseActions } from "../record/promise-actions.ts";
import { newSince, readBrief } from "./project-brief.ts";
import type { BriefPart } from "./project-brief.ts";

export interface Stand {
  id: number;
  /** What it is for, what is going on, what is stuck and what comes next: the first line of each. */
  goal: string | null; now: string | null; stuck: string | null; next: string | null;
  /** The first pair of notes that do not agree. */
  clash: string | null;
  /** Promises whose day is here or gone. */
  due: number;
  /** When a note was last kept in it, or it was last talked about. */
  lastChanged: string | null;
  /** When its brief was written, and how much was kept or said since. */
  madeAt: string | null; since: number;
  /** Whether there is anything in it to read. */
  readable: boolean;
}

type Row = Record<string, unknown>;
const dayOf = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function across(store: RecordStore, now: Date): Stand[] {
  const { db } = store;
  const dueIn = new Map<number, number>();
  const today = dayOf(now);
  const due = attentionWithPromiseActions(db, now.toISOString()).commitments.filter((c) => c.due !== null && c.due <= today).map((c) => c.id);
  for (const r of db.prepare("SELECT r.project_id AS p FROM json_each(?) j JOIN records r ON r.id = j.value WHERE r.project_id IS NOT NULL").all(JSON.stringify(due)) as Row[]) {
    dueIn.set(Number(r.p), (dueIn.get(Number(r.p)) ?? 0) + 1);
  }
  const latest = new Map<number, string>();
  for (const sql of [
    "SELECT project_id AS p, MAX(imported_at) AS at FROM records WHERE project_id IS NOT NULL AND retracted_at IS NULL AND confidential = 0 GROUP BY project_id",
    "SELECT project_id AS p, MAX(asked_at) AS at FROM chat_turns WHERE project_id IS NOT NULL GROUP BY project_id",
  ]) for (const r of db.prepare(sql).all() as Row[]) {
    const at = String(r.at);
    if (at > (latest.get(Number(r.p)) ?? "")) latest.set(Number(r.p), at);
  }
  return store.listProjects().map(({ id }) => {
    const brief = readBrief(store, id);
    const first = (part: BriefPart): string | null => brief?.lines.find((l) => l.part === part)?.text ?? null;
    return {
      id, goal: first("goal"), now: first("now"), stuck: first("stuck"), next: first("next"), clash: first("clash"),
      due: dueIn.get(id) ?? 0, lastChanged: latest.get(id) ?? null,
      madeAt: brief?.madeAt ?? null, since: brief === null ? 0 : newSince(db, brief),
      readable: newSince(db, { projectId: id, uptoItem: 0, uptoTurn: 0 }) > 0,
    };
  });
}
