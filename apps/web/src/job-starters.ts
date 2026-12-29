// The starters the New job sheet opens on: plain data for a few good places to begin.
// Research reads the notes the person chooses, or the web, and spends nothing, so every research starter has a cap of 0.
import { money } from "./dates.ts";
import { MAX_QUESTION } from "./new-job-model.ts";
import type { NewJobForm } from "./new-job-model.ts";

/** The blank in a starter's ask that the person fills in. */
export const STARTER_BLANK = "___";

export interface JobStarter {
  id: string;
  name: string;
  /** One line on what comes back. */
  comesBack: string;
  lane: NewJobForm["lane"];
  /** Research only: it reads the web. Left out, it reads the notes the person chooses. */
  reads?: "web";
  /** The spend cap, in pounds as the form's field takes it. */
  pounds: string;
  /** What to do, with STARTER_BLANK where the person's words go. */
  ask: string;
}

export const JOB_STARTERS: readonly JobStarter[] = [
  {
    id: "research-notes",
    name: "Research from my notes",
    comesBack: "A short answer with a source for each point.",
    lane: "research",
    pounds: "0",
    ask: "What do my notes say about ___?",
  },
  {
    id: "research-web",
    name: "Research the web",
    comesBack: "A short answer with the page and the words each point rests on.",
    lane: "research",
    reads: "web",
    pounds: "0",
    ask: "What is known about ___?",
  },
  {
    id: "summarise-project",
    name: "Summarise a project",
    comesBack: "A short summary of a project and what is still open.",
    lane: "research",
    pounds: "0",
    ask: "Summarise the project ___ in a few lines and list what is still open.",
  },
  {
    id: "compare-options",
    name: "Compare options",
    comesBack: "The options side by side, with costs and trade-offs.",
    lane: "research",
    pounds: "0",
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
    pounds: "0",
    ask: "Check the document ___ against my notes and list every place they differ.",
  },
];

function penceFromPounds(pounds: string): number {
  const [whole, fraction = ""] = pounds.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

/** The starter's cap in plain money and what it means: "stops at £2.00", or "spends nothing" at 0. */
export function starterCapWords(starter: Pick<JobStarter, "pounds">): string {
  const pence = penceFromPounds(starter.pounds);
  return pence === 0 ? "spends nothing" : `stops at ${money(pence)}`;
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

/** The blank in an ask, ready to type over; with no blank, null. */
export function blankIn(ask: string): { start: number; end: number } | null {
  const at = ask.indexOf(STARTER_BLANK);
  return at === -1 ? null : { start: at, end: at + STARTER_BLANK.length };
}

/** The form a starter fills in, and the blank in its ask. */
export function starterFill(starter: JobStarter): StarterFill {
  return {
    form: {
      // A research job takes its title from the question, so a list of jobs says what each one asked.
      title: starter.lane === "research" ? "" : starter.name,
      ask: starter.ask,
      lane: starter.lane,
      pounds: starter.pounds,
      ...(starter.reads === "web" ? { reads: "web" as const } : {}),
    },
    blank: blankIn(starter.ask) ?? { start: 0, end: 0 },
  };
}

/** Just the form a starter fills in. */
export function starterForm(starter: JobStarter): NewJobForm {
  return starterFill(starter).form;
}

/** The form a new job opened from a project's page starts with: the project summary, with the name in its blank. */
export function projectSummaryForm(projectName: string): NewJobForm {
  const starter = JOB_STARTERS.find((item) => item.id === "summarise-project") ?? JOB_STARTERS[0];
  const form = starterForm(starter);
  return { ...form, ask: form.ask.replace(STARTER_BLANK, () => projectName) };
}

/** The form for a question from Chat that the record did not settle: the same words, to be looked up on the web. */
export function webQuestionForm(question: string): NewJobForm {
  const ask = [...question.replace(/\s+/g, " ").trim()].slice(0, MAX_QUESTION).join("").trim();
  return { title: "", ask, lane: "research", pounds: "0", reads: "web" };
}

export const STARTERS_LINE = "Pick a starter to fill in the form. You can change anything before you start.";
export const STARTERS_LABEL = "Starters";
export const STARTER_NOTHING_LABEL = "Start from nothing";
