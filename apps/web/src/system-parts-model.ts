// T46-05: the System screen's "How this is put together" rows in plain words.
import type { PartState, StatusTone, SystemPart } from "./system-model.ts";

export const SYSTEM_PARTS_TITLE = "How this is put together";

export const SYSTEM_PART_STATE_WORDS: Record<PartState, string> = {
  on: "On",
  off: "Off",
  "not set up": "Not set up",
  "not known": "Not known",
};

const STATE_TONES: Record<PartState, StatusTone> = {
  on: "good",
  off: "off",
  "not set up": "off",
  "not known": "unknown",
};

export interface SystemPartRow {
  key: string;
  role: string;
  state: PartState;
  stateWords: string;
  tone: StatusTone;
  line: string;
  builtOn: string;
  adds: string;
}

/** The plain words for one part's state. */
export function partStateWords(state: PartState): string {
  return SYSTEM_PART_STATE_WORDS[state] ?? SYSTEM_PART_STATE_WORDS["not known"];
}

/** The status tone for one part's state. */
export function partStateTone(state: PartState): StatusTone {
  return STATE_TONES[state] ?? "unknown";
}

/** Turns the server's parts into the rows the System screen shows. */
export function partsView(parts: readonly SystemPart[]): SystemPartRow[] {
  return parts.map((part, index) => ({
    key: `${part.role}:${index}`,
    role: part.role,
    state: part.state,
    stateWords: partStateWords(part.state),
    tone: partStateTone(part.state),
    line: part.does,
    builtOn: part.builtOn,
    adds: part.adds,
  }));
}

export const systemPartsView = partsView;
