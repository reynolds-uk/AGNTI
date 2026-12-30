// "Your notes are yours to take", at the foot of System's Status page: everything as one file, or with a command.
import { guide } from "./guide.ts";

export const RECORD_OUT_TITLE = "Your notes are yours to take";
export const RECORD_OUT_LEAD =
  "Everything you keep in AGNTI, as plain files in one .zip file. Any phone or computer can open it, without AGNTI.";
export const RECORD_OUT_IN =
  "Your projects, notes, decisions, promises and conversations, with earlier versions and the pictures you added.";
export const RECORD_OUT_NOT_IN = "Your keys, calendars and mail.";
export const RECORD_OUT_CLOSED_OFF = "The file leaves out your confidential notes, and the answers that rest on them.";
export const RECORD_OUT_CLOSED_ON =
  "The file holds your confidential notes too. Anyone who gets the file can read them.";
export const RECORD_OUT_LABEL = "Download everything";
export const RECORD_OUT_SAVE_LABEL = "Save the file";
export const RECORD_OUT_STOP_LABEL = "Stop";
export const RECORD_OUT_FAILED = "The file could not be saved. Try again.";

export const RECORD_OUT_COMMAND_TITLE = "Or with a command";
export const RECORD_OUT_COMMAND_LEAD =
  "Run this in AGNTI's folder, on the computer it runs on. With --as notes it writes the same files into a folder.";
export const RECORD_OUT_CONFIDENTIAL =
  "Confidential notes are left out, unless you add --include-confidential.";
export const RECORD_OUT_COMMAND =
  "AGNTI_DATA_DIR=<data folder> node apps/server/src/record/export-all-cli.ts --to <folder> [--as notes] [--include-confidential]";

export const RECORD_OUT_DOCS_HREF = guide("export");
export const RECORD_OUT_DOCS_LABEL = "How to take everything out";

/** What the server says is in the file. */
export interface Holds { notes: number; chats: number; /** Confidential notes. */ leftOut: number }
export interface TakenOut { file: Blob; name: string; holds: Holds | null }

export type RecordOutStep =
  | { is: "rest" }
  | { is: "making" }
  | { is: "coming"; got: number; all: number }
  /** It is here, and a second press saves it. `closed`: the phone's sheet was closed without a choice. */
  | { is: "ready"; out: TakenOut; closed: boolean }
  /** `shared`: by the phone's own sheet, and so not in the downloads. */
  | { is: "done"; out: TakenOut; shared: boolean }
  | { is: "failed"; words: string };

export function parseHolds(text: string | null): Holds | null {
  const whole = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
  try {
    const v = JSON.parse(text ?? "") as Partial<Record<keyof Holds, unknown>> | null;
    return v !== null && whole(v.notes) && whole(v.chats) && whole(v.leftOut) ? { notes: v.notes, chats: v.chats, leftOut: v.leftOut } : null;
  } catch {
    return null;
  }
}

const MB = 1024 * 1024;
/** Less than this is here before its size could be read. */
const WORTH_COUNTING = 4 * MB;

const many = (n: number, one: string, more: string): string => `${n.toLocaleString("en-GB")} ${n === 1 ? one : more}`;

export function sizeWords(bytes: number): string {
  if (bytes < MB) return `${Math.max(1, Math.ceil(bytes / 1024))} KB`;
  const mb = bytes / MB;
  return `${mb < 10 ? mb.toFixed(1).replace(/\.0$/, "") : Math.round(mb).toLocaleString("en-GB")} MB`;
}

function holdsWords({ file, holds }: TakenOut): string {
  if (holds === null) return `It is ${sizeWords(file.size)}.`;
  const chats = holds.chats === 0 ? "" : ` and ${many(holds.chats, "conversation", "conversations")}`;
  const out = holds.leftOut === 0 ? "" : ` ${many(holds.leftOut, "confidential note was", "confidential notes were")} left out.`;
  return `${sizeWords(file.size)}, with ${many(holds.notes, "note", "notes")}${chats}.${out}`;
}

/** The line under the button, or null when there is nothing to say. */
export function recordOutLine(step: RecordOutStep): string | null {
  switch (step.is) {
    case "rest": return null;
    case "making": return "Making the file. With many notes this takes a few seconds.";
    case "coming": return step.all < WORTH_COUNTING ? "Making the file. With many notes this takes a few seconds."
      : `Fetching it to this device: ${Math.floor(step.got / MB).toLocaleString("en-GB")} of ${sizeWords(step.all)}.`;
    case "ready": return step.closed
      ? `${step.out.name} is not saved yet. Press ${RECORD_OUT_SAVE_LABEL}, then choose Save to Files.`
      : `${step.out.name} is ready. Press ${RECORD_OUT_SAVE_LABEL}, then choose Save to Files.`;
    case "done": return `${step.shared ? `Done. ${step.out.name} is where you put it.` : `Done. Look for ${step.out.name} in your downloads.`} ${holdsWords(step.out)}`;
    case "failed": return step.words;
  }
}
