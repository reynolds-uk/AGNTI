// The kinds a person can add to the record, in the order they are offered, with their words.
import type { Kind } from "./api.ts";

export type AddableKind = "note" | "decision" | "fact" | "promise";

export interface AddableKindOption {
  value: AddableKind;
  label: string;
  /** The kind the record stores for this choice. */
  record: Kind;
}

export const ADDABLE_KINDS: readonly AddableKindOption[] = [
  { value: "note", label: "Note", record: "note" },
  { value: "decision", label: "Decision", record: "decision" },
  { value: "fact", label: "Fact", record: "fact" },
  { value: "promise", label: "Promise", record: "commitment" },
];

const RECORD_KINDS = new Map<AddableKind, Kind>(
  ADDABLE_KINDS.map((item) => [item.value, item.record]),
);

/** The kind the record stores for an addable kind; unknown values fall back to a note. */
export function recordKind(value: AddableKind): Kind {
  return RECORD_KINDS.get(value) ?? "note";
}

/** The words for each kind the record stores, used on kept turns, toasts and tags in Chat. */
export const KIND_LABEL: Record<Kind, string> = Object.fromEntries(
  ADDABLE_KINDS.map((item) => [item.record, item.label]),
) as Record<Kind, string>;
