// The starters the New job sheet opens on: plain data for a few good places to begin.
import { money } from "./dates.ts";
import type { NewJobForm } from "./new-job-model.ts";

/** The blank in a starter's ask that the person fills in. */
export const STARTER_BLANK = "___";

export interface JobStarter {
  id: string;
  name: string;
  /** One line on what comes back. */
  comesBack: string;
  lane: NewJobForm["lane"];
  /** The spend cap, in pounds as the form's field takes it. */
  pounds: string;
  /** What to do, with STARTER_BLANK where the person's words go. */
  ask: string;
}

export const JOB_STARTERS: readonly JobStarter[] = [
  {
    id: "research-notes",
    name: "Research from my notes",
    comesBack: "A short brief with a source for each point.",
    lane: "research",
    pounds: "2.00",
    ask: "Read my notes about ___ and set out what they say, with a source for each point.",
  },
  {
    id: "summarise-project",
    name: "Summarise a project",
    comesBack: "A short summary of a project and what is still open.",
    lane: "research",
    pounds: "1.50",
    ask: "Summarise the project ___ in a few lines and list what is still open.",
  },
  {
    id: "compare-options",
    name: "Compare options",
    comesBack: "The options side by side, with costs and trade-offs.",
    lane: "research",
    pounds: "2.50",
    ask: "Compare ___ and set out the cost, the pros and the cons of each option.",
  },
  {
    id: "draft-reply",
    name: "Draft a reply",
    comesBack: "A short draft reply, ready to edit and send.",
    lane: "build",
    pounds: "1.00",
    ask: "Draft a reply to ___ that says yes to the date and keeps it short.",
  },
  {
    id: "check-document",
    name: "Check a document against my notes",
    comesBack: "The places where a document and your notes differ.",
    lane: "research",
    pounds: "3.00",
    ask: "Check the document ___ against my notes and list every place they differ.",
  },
];

function penceFromPounds(pounds: string): number {
  const [whole, fraction = ""] = pounds.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

/** The starter's cap in plain money and what it means: "stops at £2.00". */
export function starterCapWords(starter: Pick<JobStarter, "pounds">): string {
  return `stops at ${money(penceFromPounds(starter.pounds))}`;
}

/** The short line under a starter's name: what comes back, its kind and its cap. */
export function starterLine(starter: JobStarter): string {
  const lane = starter.lane === "build" ? "Build" : "Research";
  return `${starter.comesBack} ${lane} · ${starterCapWords(starter)}.`;
}

export interface StarterFill {
  form: NewJobForm;
  /** Where the blank sits in the ask, ready for the cursor or a selection. */
  blank: { start: number; end: number };
}

/** The form a starter fills in, and the blank in its ask. */
export function starterFill(starter: JobStarter): StarterFill {
  const at = starter.ask.indexOf(STARTER_BLANK);
  return {
    form: {
      title: starter.name,
      ask: starter.ask,
      lane: starter.lane,
      pounds: starter.pounds,
    },
    blank: at === -1
      ? { start: 0, end: 0 }
      : { start: at, end: at + STARTER_BLANK.length },
  };
}

/** Just the form a starter fills in. */
export function starterForm(starter: JobStarter): NewJobForm {
  return starterFill(starter).form;
}

export const STARTERS_LINE = "Pick a starter to fill in the form. You can change anything before you start.";
export const STARTERS_LABEL = "Starters";
export const STARTER_NOTHING_LABEL = "Start from nothing";
