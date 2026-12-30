// Keeping a job's checked answer in the record.
//
// Only one kind of answer is kept: the answer of a job that read items from the record, or the web, when the
// Workshop's check said passed. It is saved as one item with a source of its own that names the job,
// so the record always says where the words came from. A failed job's answer is never saved in the record: what it
// wrote stands on the job alone (keepUnpassed), to be read beside the reason it did not pass.
//
// The answer is a model's writing. The check outside the agent proved that each quote in it is
// really in the item or the page it names; it did not prove the claims. So the item's origin is "inferred",
// never "said" and never "checked".
import type { DatabaseSync } from "node:sqlite";
import { withoutNull } from "../record/record.ts";
import type { Item, RecordStore } from "../record/record.ts";
import type { JobStore } from "./jobs.ts";

/** The most characters the record keeps in one item. */
export const MAX_ANSWER_CHARS = 20_000;

export const ANSWER_EMPTY = "the job runner sent no answer to keep";
export const ANSWER_OVERSPENT = "the job runner says the job spent more than it was allowed";
export const ANSWER_TOO_LONG = "the answer is longer than the record keeps (20,000 characters)";

/** Control characters other than tab, newline and return; an answer is plain text. */
const CONTROL = /[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/** Where a job's answer names the job, in its source's locator. */
export function answerLocator(jobId: string): string {
  return `job:${jobId}`;
}

function answerIdOf(db: DatabaseSync, jobId: string): number | null {
  const row = db.prepare(`
    SELECT r.id AS id FROM records r JOIN sources s ON s.id = r.source_id
    WHERE s.kind = 'job' AND s.locator = ? ORDER BY r.id ASC LIMIT 1
  `).get(answerLocator(jobId)) as { id?: unknown } | undefined;
  return row && typeof row.id === "number" ? row.id : null;
}

/** The item a job's answer was kept as, or null when none was kept. */
export function answerOf(record: RecordStore, jobId: string): Item | null {
  const id = answerIdOf(record.db, jobId);
  return id === null ? null : record.get(id);
}

/**
 * Keeps what a job wrote when its check did not pass, on the job and nowhere else, so that the owner can see what was
 * turned down. Nothing is kept for a job that was given neither items nor the web, or when what came back is no answer
 * to read (nothing at all, too long, or the engine's own notation). Never throws: a job that failed has failed already.
 */
export function keepUnpassedAnswer(jobs: JobStore, jobId: string, output: unknown): boolean {
  if (typeof output !== "string") return false;
  try {
    if (jobs.givenItems(jobId) === null && !jobs.readsWeb(jobId)) return false;
    const text = withoutNull(output).replace(CONTROL, "").trim();
    if (text.length === 0 || [...text].length > MAX_ANSWER_CHARS || /^[{[`]/.test(text)) return false;
    jobs.keepUnpassed(jobId, text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Keeps a passed job's answer as an item and returns its number. Returns null, and keeps nothing,
 * for a job that was given neither items nor the web: no check this server knows of stands behind such an answer.
 * Called again for the same job it keeps nothing new and returns the first item's number.
 * Throws, in plain words, when the answer cannot be kept; the caller then does not call the job passed.
 */
export function keepAnswer(record: RecordStore, jobs: JobStore, jobId: string, output: unknown): number | null {
  const job = jobs.get(jobId);
  if (!job) throw new Error(`no job ${jobId}`);
  if (jobs.givenItems(jobId) === null && !jobs.readsWeb(jobId)) return null;

  const already = answerIdOf(record.db, jobId);
  if (already !== null) return already;

  if (job.spentPence > job.budgetPence) throw new Error(ANSWER_OVERSPENT);
  if (typeof output !== "string") throw new Error(ANSWER_EMPTY);
  const text = withoutNull(output).replace(CONTROL, "").trim();
  if (text.length === 0) throw new Error(ANSWER_EMPTY);
  if ([...text].length > MAX_ANSWER_CHARS) throw new Error(ANSWER_TOO_LONG);

  const db = record.db;
  db.exec("BEGIN IMMEDIATE");
  try {
    const sourceId = record.addSource({
      kind: "job",
      title: `Job: ${job.title}`.slice(0, 500),
      locator: answerLocator(jobId),
      content: text,
    });
    const item = record.save({
      kind: "note",
      text,
      origin: "inferred",
      sourceId,
      projectId: job.projectId ?? undefined,
      confidential: false,
    });
    db.exec("COMMIT");
    return item.id;
  } catch (e) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw e;
  }
}
