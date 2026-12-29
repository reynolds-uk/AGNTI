// What a job may be given from the record, checked against the record itself.
//
// A research job can be given items to read. Their words leave the Record machine for the Workshop,
// so every item is checked here first, twice: when the job is made (so the owner is told at once),
// and again at the moment it is sent (so nothing that changed in between slips through). The second
// check is the one that counts: the words sent are read from the record then, never kept from before.
//
// The record knows two levels today: confidential, and not. Only the owner knows whether an item
// that is not confidential is public, so the owner says so when making the job (start.ts) and this
// file refuses everything the record itself can see is wrong:
//   - an item that is not in the record
//   - a confidential item (it never leaves this machine)
//   - an item taken back, or replaced by a newer version
//   - words the Workshop's own limits would refuse
// Each refusal names the item by its number and never by its words.
import { checkInputFiles, MAX_FILE_CHARS, MAX_TOTAL_CHARS } from "../../../../packages/engines/src/files-research.ts";
import type { InputFile } from "../../../../packages/engines/src/files-research.ts";
import type { Item, RecordStore } from "../record/record.ts";

export type GivenFiles =
  | { ok: true; files: InputFile[]; items: Item[] }
  | { ok: false; error: string };

/** The Workshop's rule for a file's text: no control characters other than tab, newline and return. */
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

const thousands = (n: number): string => n.toLocaleString("en-GB");

/** The name an item travels under. The answer names its sources by it, so each one leads back to an item. */
export function fileNameFor(itemId: number): string {
  return `item-${itemId}.md`;
}

/** The item number in a file name made by fileNameFor, or null for any other name. */
export function itemOfFileName(name: string): number | null {
  const m = /^item-([1-9]\d{0,15})\.md$/.exec(name);
  return m ? Number(m[1]) : null;
}

/**
 * The files for a job, read from the record now, or the first reason one of them may not be sent.
 * Nothing is returned for sending unless every item passed.
 */
export function givenFiles(record: RecordStore, ids: number[]): GivenFiles {
  const files: InputFile[] = [];
  const items: Item[] = [];
  let total = 0;
  for (const id of ids) {
    const item = record.get(id);
    if (!item) return { ok: false, error: `item ${id} is not in the record` };
    // The level first: whatever else is true of it, a confidential item is refused as confidential.
    if (item.confidential !== false) {
      return { ok: false, error: `item ${id} is confidential: a confidential item never leaves this machine` };
    }
    if (item.retractedAt !== null) return { ok: false, error: `item ${id} was taken back: it cannot be sent` };
    if (item.supersededBy !== null) {
      return { ok: false, error: `item ${id} has been replaced by a newer version: choose the current one` };
    }
    if (item.text.length === 0 || item.text.length > MAX_FILE_CHARS) {
      return { ok: false, error: `item ${id} is too long to send: the most is ${thousands(MAX_FILE_CHARS)} characters` };
    }
    if (CONTROL.test(item.text)) return { ok: false, error: `item ${id} holds characters that cannot be sent` };
    total += item.text.length;
    files.push({ name: fileNameFor(id), text: item.text });
    items.push(item);
  }
  if (total > MAX_TOTAL_CHARS) {
    return {
      ok: false,
      error: `these items are ${thousands(total)} characters together: the most that can be sent is ${thousands(MAX_TOTAL_CHARS)}`,
    };
  }
  // The Workshop's own check, run here with the same code, so a job it would refuse is never sent.
  const checked = checkInputFiles(files);
  if (!checked.ok) return { ok: false, error: `these items cannot be sent: ${checked.problem}` };
  return { ok: true, files: checked.files, items };
}

/** The step kept on a job when it is made: what the owner chose and said. Numbers only, never words. */
export function givenLine(ids: number[]): string {
  const what = ids.length === 1 ? "1 item you said is public" : `${ids.length} items you said are public`;
  return `Given ${what}: ${ids.join(", ")}`;
}

/** The steps kept on a job that reads the web: what the owner chose, and what left this machine. */
export const WEB_CHOSEN_LINE = "You chose the web for this job to read";
export const WEB_SENT_LINE = "Sent your question to search the web. Nothing from your record goes with it, and it may spend nothing";

/** The step kept on a job when it is sent: what left this machine and under which rules. */
export function sentLine(ids: number[]): string {
  const what = ids.length === 1 ? "1 item" : `${ids.length} items`;
  return `Sent to the job runner: ${what}, no web, no tools, may spend £0.00`;
}
