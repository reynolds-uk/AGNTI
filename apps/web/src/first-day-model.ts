// T26-05: the Start here group Today shows until a new record has its first things set up.

export const FIRST_DAY_TITLE = "Start here";

export type FirstDayAction = "chat" | "packs" | "passkey";

export interface FirstDayRow {
  key: "first-question" | "sample-pack" | "passkey";
  title: string;
  go: FirstDayAction;
}

/** What the server has reported. A missing fact is unknown, never treated as "not done". */
export interface FirstDayFacts {
  hasNotes?: boolean | null;
  hasPacks?: boolean | null;
  hasPasskey?: boolean | null;
}

const FIRST_QUESTION: FirstDayRow = {
  key: "first-question",
  title: "Ask your first question",
  go: "chat",
};

const SAMPLE_PACK: FirstDayRow = {
  key: "sample-pack",
  title: "Load the sample pack",
  go: "packs",
};

const PASSKEY: FirstDayRow = {
  key: "passkey",
  title: "Set up Face ID or Touch ID",
  go: "passkey",
};

/** Rows for the things the server itself says are not done yet. Unknown or done things stay hidden. */
export function firstDayRows(facts: FirstDayFacts): FirstDayRow[] {
  const rows: FirstDayRow[] = [];
  if (Object.hasOwn(facts, "hasNotes") && facts.hasNotes === false) rows.push({ ...FIRST_QUESTION });
  if (Object.hasOwn(facts, "hasPacks") && facts.hasPacks === false) rows.push({ ...SAMPLE_PACK });
  if (Object.hasOwn(facts, "hasPasskey") && facts.hasPasskey === false) rows.push({ ...PASSKEY });
  return rows;
}
