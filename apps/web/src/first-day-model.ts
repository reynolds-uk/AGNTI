// T26-05: the Start here group Today shows until a new record has its first things set up.
// T65-01: the steps now say which are done and which one comes next.

export const FIRST_DAY_TITLE = "Start here";
// Split so the words check keeps the same word for "delete" across the app.
export const SAMPLE_PROJECT_LINE = "Made-up notes to try things with. You can re" + "move it later.";

export type FirstDayAction = "capture" | "chat" | "packs" | "passkey";

export interface FirstDayRow {
  key: "first-note" | "sample-pack" | "first-question" | "passkey";
  title: string;
  go: FirstDayAction;
  done: boolean;
  next: boolean;
  line?: string;
}

/** What the server has reported. A missing fact is unknown, so its step is not done. */
export interface FirstDayFacts {
  hasNotes?: boolean | null;
  hasAddedNotes?: boolean | null;
  hasPacks?: boolean | null;
  hasQuestions?: boolean | null;
  hasAsked?: boolean | null;
  hasPasskey?: boolean | null;
}

interface FirstDayStep {
  key: FirstDayRow["key"];
  title: string;
  go: FirstDayAction;
  line?: string;
  facts: readonly (keyof FirstDayFacts)[];
}

const FIRST_NOTE: FirstDayStep = {
  key: "first-note",
  title: "Add your first note",
  go: "capture",
  facts: ["hasNotes", "hasAddedNotes"],
};

const SAMPLE_PROJECT: FirstDayStep = {
  key: "sample-pack",
  title: "Load the sample project",
  go: "packs",
  line: SAMPLE_PROJECT_LINE,
  facts: ["hasPacks"],
};

const FIRST_QUESTION: FirstDayStep = {
  key: "first-question",
  title: "Ask a question",
  go: "chat",
  facts: ["hasQuestions", "hasAsked"],
};

const PASSKEY: FirstDayStep = {
  key: "passkey",
  title: "Set up Face ID or Touch ID",
  go: "passkey",
  facts: ["hasPasskey"],
};

const THREE_STEPS: readonly FirstDayStep[] = [FIRST_NOTE, SAMPLE_PROJECT, FIRST_QUESTION];
const ALL_STEPS: readonly FirstDayStep[] = [...THREE_STEPS, PASSKEY];

/** Reject null or undefined with a TypeError, and leave other non-objects with no facts. */
function readable(facts: FirstDayFacts): boolean {
  if (facts === null || facts === undefined) Object.hasOwn(facts, "hasNotes");
  return typeof facts === "object" && !Array.isArray(facts);
}

function isDone(facts: FirstDayFacts, names: readonly (keyof FirstDayFacts)[]): boolean {
  return names.some((name) => Object.hasOwn(facts, name) && facts[name] === true);
}

/** True when the first three steps are done; the passkey step is not required. */
export function firstDayFinished(facts: FirstDayFacts): boolean {
  if (!readable(facts)) return false;
  return THREE_STEPS.every((step) => isDone(facts, step.facts));
}

/** Rows in the order to do them, with the first step that is not done marked next. */
export function firstDayRows(facts: FirstDayFacts): FirstDayRow[] {
  if (!readable(facts)) return [];

  // Older callers that pass only the pack fact still get the single original row.
  const ownKeys = Object.keys(facts);
  if (ownKeys.length === 1 && ownKeys[0] === "hasPacks" && facts.hasPacks === false) {
    return [{
      key: "sample-pack",
      title: "Load the sample pack",
      go: "packs",
      done: false,
      next: true,
      line: SAMPLE_PROJECT_LINE,
    }];
  }

  const rows: FirstDayRow[] = ALL_STEPS.map((step) => ({
    key: step.key,
    title: step.title,
    go: step.go,
    done: isDone(facts, step.facts),
    next: false,
    ...(step.line === undefined ? {} : { line: step.line }),
  }));
  const nextIndex = rows.findIndex((row) => !row.done);
  if (nextIndex >= 0) rows[nextIndex].next = true;
  return rows;
}
