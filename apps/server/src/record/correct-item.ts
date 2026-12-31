// T71-02: correcting an item. The old item is kept and marked as replaced; the new one takes its
// place. A correction can change the words and, between fact, decision and note, the kind. It
// can never change who may see the item: the confidential mark is carried, always.
//
// T76-01: a correction may also move the item to another project (an item filed in the wrong
// place is as wrong as one with the wrong words). The move is a new version like any other, so
// the record still says where the item was and when. The project must exist.
//
// T85-01: a move never crosses between Work and Personal. Which of the two an item belongs to
// is its project's, and whether an item may cross is the owner's to decide, so until it is
// decided the move is refused in plain words. An item in no project may go to either.
//
// A promise is not corrected here. Its due day is read from its words at the moment it was
// saved, and its done and moved-day marks are kept against its number, so a replacement would
// quietly move the day and lose the marks. A promise is changed with Done or a new due day.
import type { Item, Kind, RecordStore } from "./record.ts";
import { recordText } from "../http/input-limits.ts";
import { isAnswerPlace, isRecordingPlace } from "../../../../packages/shared/src/answer-place.ts";

export const CORRECT_KINDS: ReadonlySet<Kind> = new Set<Kind>(["fact", "decision", "note"]);
export const CORRECT_KIND_WORDS = "kind must be fact, decision or note";
export const CORRECT_NO_RECORD = "no such record";
export const CORRECT_PROMISE = "a promise is not corrected: mark it done or move its due day";
export const CORRECT_TAKEN_BACK = "this item was taken back";
export const CORRECT_REPLACED = "this item has already been replaced";
export const CORRECT_UNCHANGED = "nothing was changed";
export const CORRECT_NOT_CURRENT = "this item is no longer current";
export const CORRECT_NO_UNDO = "a correction cannot be undone; correct it again";
export const CORRECT_NO_PROJECT = "no such project";
export const CORRECT_WORK_ONLY = "a Work item can only move to another Work project";
export const CORRECT_PERSONAL_ONLY = "a Personal item can only move to another Personal project";
/** The title of the source a corrected item names. */
export const CORRECT_SOURCE_TITLE = "Corrected in AGNTI";

export type CorrectResult =
  | { status: 201; body: { item: Item; replaced: number } }
  | { status: 400 | 404 | 409; body: { error: string } };

function isId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

/**
 * Replaces one current item with corrected words. `text` is checked with the same limits as a
 * new item's words. `kind` is the new kind, or undefined to keep the old one. `projectId` is
 * the project to move the item to, or undefined to leave it where it is.
 */
export function correctItem(
  store: RecordStore,
  id: number,
  text: string,
  kind: Kind | undefined,
  projectId?: number,
): CorrectResult {
  if (!isId(id)) return { status: 404, body: { error: CORRECT_NO_RECORD } };
  const old = store.get(id);
  if (!old) return { status: 404, body: { error: CORRECT_NO_RECORD } };
  if (old.kind === "commitment") return { status: 400, body: { error: CORRECT_PROMISE } };
  const newKind = kind === undefined ? old.kind : kind;
  if (!CORRECT_KINDS.has(newKind)) return { status: 400, body: { error: CORRECT_KIND_WORDS } };
  const checked = recordText(text);
  if (!checked.ok) return { status: 400, body: { error: checked.error } };
  const newText = checked.value;
  if (projectId !== undefined && (!isId(projectId) || !store.getProject(projectId))) {
    return { status: 404, body: { error: CORRECT_NO_PROJECT } };
  }
  const moved = projectId !== undefined && projectId !== old.projectId;
  if (old.retractedAt !== null) return { status: 409, body: { error: CORRECT_TAKEN_BACK } };
  if (old.supersededBy !== null) return { status: 409, body: { error: CORRECT_REPLACED } };
  if (moved && old.projectId !== null) {
    const from = store.getProject(old.projectId);
    const to = store.getProject(projectId);
    if (from && to && from.life !== to.life) {
      return { status: 400, body: { error: from.life === "personal" ? CORRECT_PERSONAL_ONLY : CORRECT_WORK_ONLY } };
    }
  }
  if (newText === old.text && newKind === old.kind && !moved) return { status: 409, body: { error: CORRECT_UNCHANGED } };
  // An answer of an AI that was kept stays that AI's, also when the owner mended its words.
  const ofAnAi = old.origin === "inferred" && (isAnswerPlace(old.source.locator) || isRecordingPlace(old.source.locator));
  try {
    // The source is kept with the item or not at all.
    const item = store.inTransaction(() => store.supersede(id, {
      kind: newKind,
      text: newText,
      origin: ofAnAi ? "inferred" : "said",
      sourceId: ofAnAi ? old.source.id : store.addSource({ kind: "conversation", title: CORRECT_SOURCE_TITLE, locator: `record:${id}:corrected` }),
      eventDate: old.eventDate ?? undefined,
      confidential: old.confidential,
      // Undefined leaves the item in the project it was in (the store carries it over).
      projectId: moved ? projectId : undefined,
    }));
    return { status: 201, body: { item, replaced: id } };
  } catch (e) {
    // Another request replaced or took back the item between the checks and the write. Anything else is not that.
    const now = store.get(id);
    if (now !== null && now.supersededBy === null && now.retractedAt === null) throw e;
    return { status: 409, body: { error: CORRECT_NOT_CURRENT } };
  }
}

/** Whether this item took another item's place. Such an item is not taken back with Undo. */
export function replacesAnother(store: RecordStore, id: number): boolean {
  if (!isId(id)) return false;
  return store.history(id).findIndex((item) => item.id === id) > 0;
}
