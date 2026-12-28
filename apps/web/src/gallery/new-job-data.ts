// The New job sheet in every state, with made-up jobs and replies.
import { JOB_STARTERS, starterForm } from "../job-starters.ts";
import { NOTES_MISSING, NOTES_NOT_PUBLIC, NOTES_UNSENDABLE, noteFromHit, notesFromGiven } from "../job-notes-model.ts";
import type { ChosenNote } from "../job-notes-model.ts";
import { QUESTION_ONE_LINE, checkNewJob, titleFromQuestion } from "../new-job-model.ts";
import { BOILER_HITS, starts as chooseStarts } from "./choose-notes-data.ts";
import type { NewJobErrors, NewJobForm, NewJobStart } from "../new-job-model.ts";

interface GalleryReply {
  status: number;
  body: unknown;
}

type Reply = GalleryReply | { fail: true } | { wait: true };

interface GalleryState {
  surface: string;
  state: string;
  note?: string;
  lead?: boolean;
  replies: Record<string, Reply>;
}

interface JobReply {
  id: string;
  title: string;
  lane: "research" | "build";
  status: "queued" | "needs-you";
  projectId: number | null;
  model: string | null;
  ask: string;
  budgetPence: number;
  spentPence: number;
  lastStep: string | null;
  verdict: string | null;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
}

// Made-up dates sit near the 20th of December 2026, written as ISO strings.
const CREATED_AT = "2026-12-20T09:30:00.000Z";

function madeUpJob(input: {
  id: string;
  title: string;
  lane: "research" | "build";
  ask: string;
  budgetPence: number;
  waitsForYes: boolean;
}): JobReply {
  return {
    id: input.id,
    title: input.title,
    lane: input.lane,
    status: input.waitsForYes ? "needs-you" : "queued",
    projectId: null,
    model: null,
    ask: input.ask,
    budgetPence: input.budgetPence,
    spentPence: 0,
    lastStep: input.waitsForYes ? "Waiting for your yes to spend" : null,
    verdict: null,
    createdAt: CREATED_AT,
    startedAt: null,
    endedAt: null,
  };
}

const EMPTY_FORM: NewJobForm = {
  title: "",
  ask: "",
  lane: "research",
  pounds: "",
};

const STARTER_FORM: NewJobForm = starterForm(JOB_STARTERS[0]);

const THREE_NOTES: ChosenNote[] = BOILER_HITS.slice(0, 3).map(noteFromHit);
const QUESTION = "What do my notes say about the boiler, and what is still to be done?";

function research(ask: string, notes: ChosenNote[]): NewJobForm {
  return { title: "", ask, lane: "research", pounds: "0", notes };
}

const READY_FORM: NewJobForm = research(QUESTION, THREE_NOTES);
const NOT_SAID_FORM: NewJobForm = research("What did the engineer say about the boiler?", THREE_NOTES);
const REFUSED_SWITCH_FORM: NewJobForm = research("When does the boiler guarantee end?", THREE_NOTES);
const CHANGED_FORM: NewJobForm = research("Which boiler quote has the longer guarantee?", BOILER_HITS.map(noteFromHit));
const NO_NOTES_FORM: NewJobForm = research("What do my notes say about the garden wall?", []);
const TEN_NOTES_FORM: NewJobForm = research("What have I decided about the kitchen refit?", chooseStarts["Ten chosen"].chosen);
const LONG_QUESTION_FORM: NewJobForm = research(
  `${"What do my notes say about the boiler, its service, its guarantee and the quotes for a new one? ".repeat(5)}And what is the next thing to do?`,
  THREE_NOTES,
);
const REPLACED_FORM: NewJobForm = research("What is wrong with the boiler?", THREE_NOTES.slice(0, 2));
const AGAIN_FORM: NewJobForm = research(QUESTION, notesFromGiven([
  { id: 412, name: "item-412.md", kind: "fact", title: "The boiler was fitted in 2014 and its guarantee ended in 2024.", current: true },
  { id: 398, name: "item-398.md", kind: "note", title: "The engineer said the boiler pressure drops because the expansion vessel is worn.", current: false },
  { id: 207, name: "item-207.md", kind: null, title: null, current: false },
]));

const BUILD_FORM: NewJobForm = {
  title: "Draft the oak flooring order for the hallway",
  ask: "Set out the order for the oak boards, with the sizes, the delivery date and the cost for the hallway.",
  lane: "build",
  pounds: "18",
};

const LONG_TITLE_FORM: NewJobForm = {
  title: "Compare three quotes for repairing the garden wall, replacing the gate and repainting the shed",
  ask: "Read the three quotes for the garden wall and gate, list what each one leaves out, and say which one is the best value for the work.",
  lane: "build",
  pounds: "35",
};

const TITLE_OVER_LIMIT_FORM: NewJobForm = {
  title: "Compare the quotes for repairing the garden wall, replacing the gate, repainting the shed, clearing the ivy from the back fence and fitting a new latch to the side door",
  ask: "Compare the three quotes and list what each one leaves out.",
  lane: "build",
  pounds: "30",
};

const MISSING_ASK_FORM: NewJobForm = {
  title: "Ring the tiler about the start date",
  ask: "   ",
  lane: "build",
  pounds: "0",
};

const ONE_ITEM_FORM: NewJobForm = {
  ...research("How often should the boiler be serviced?", BOILER_HITS.slice(2, 3).map(noteFromHit)),
  title: "Boiler service",
};

const SPACES_TITLE_FORM: NewJobForm = {
  title: "   ",
  ask: "Write a short note to the joiners about the Tuesday site visit.",
  lane: "build",
  pounds: "0",
};

const OVER_LIMIT_FORM: NewJobForm = {
  title: "Plan the family week around half term",
  ask: "Put the dentist, the boiler visit and two days out into one week, with a plan for wet weather.",
  lane: "build",
  pounds: "50.01",
};

const SENDING_FORM: NewJobForm = {
  title: "Compare the quotes for the garden wall",
  ask: "Read the three quotes for the garden wall, note what each one leaves out and say which is the best value.",
  lane: "build",
  pounds: "24",
};

const REFUSED_FORM: NewJobForm = {
  title: "Book the scaffold slot for Thursday",
  ask: "Find a scaffold firm that can deliver on Thursday morning and book the earliest slot.",
  lane: "build",
  pounds: "15",
};

const OFFLINE_FORM: NewJobForm = {
  title: "Sort the family week around the boiler visit",
  ask: "Move the school run and the swimming lesson around the boiler visit, keeping Friday afternoon free.",
  lane: "research",
  pounds: "0",
};

/** The made-up form fields each state's sheet is showing. */
export const forms: Record<string, NewJobForm> = {
  "Choosing a starter": EMPTY_FORM,
  "Starter chosen": STARTER_FORM,
  Empty: EMPTY_FORM,
  "Filled in and ready": READY_FORM,
  "Notes chosen, not said public": NOT_SAID_FORM,
  "Refused, not said public": REFUSED_SWITCH_FORM,
  "Refused, no notes": NO_NOTES_FORM,
  "Notes changed, switch off again": CHANGED_FORM,
  "Ten notes chosen": TEN_NOTES_FORM,
  "Question over the limit": LONG_QUESTION_FORM,
  "Refused, a note was replaced": REPLACED_FORM,
  "Started again": AGAIN_FORM,
  "Build job with a spend cap": BUILD_FORM,
  "Long titles": LONG_TITLE_FORM,
  "Title over the limit": TITLE_OVER_LIMIT_FORM,
  "One item": ONE_ITEM_FORM,
  "Title of only spaces": SPACES_TITLE_FORM,
  "Missing what to do": MISSING_ASK_FORM,
  "Budget over the limit": OVER_LIMIT_FORM,
  Sending: SENDING_FORM,
  "Refused by the server": REFUSED_FORM,
  Offline: OFFLINE_FORM,
};

export type GalleryPress = "say-public" | "take-out-first";

/**
 * What the gallery presses once a state's sheet is drawn. Nothing can open the sheet with the switch on,
 * not even the gallery, so a picture of it on is made the way a person makes it: by pressing On.
 */
export const presses: Record<string, GalleryPress[]> = {
  "Filled in and ready": ["say-public"],
  "One item": ["say-public"],
  "Question over the limit": ["say-public"],
  "Notes changed, switch off again": ["say-public", "take-out-first"],
};

/** The states drawn as a finished job started again. */
export const againStates: ReadonlySet<string> = new Set(["Started again"]);

/** The server names a note by its number, never by its words, and starts in lower case. */
const REPLACED_REASON = "item 398 has been replaced by a newer version: choose the current one";
const REFUSED_REASON = "20 jobs are already waiting. Let some finish or stop them first.";

function errorsFor(form: NewJobForm): NewJobErrors {
  const checked = checkNewJob(form);
  return checked.ok ? {} : checked.errors;
}

/** Where each state's New job sheet starts: the starters or the form, with its own values and condition. */
export const starts: Record<string, NewJobStart> = {
  "Choosing a starter": { step: "choose", form: EMPTY_FORM },
  "Starter chosen": { step: "edit", form: STARTER_FORM },
  Empty: { step: "edit", form: EMPTY_FORM },
  "Filled in and ready": { step: "edit", form: READY_FORM },
  "Notes chosen, not said public": { step: "edit", form: NOT_SAID_FORM },
  "Refused, not said public": { step: "edit", form: REFUSED_SWITCH_FORM, errors: errorsFor(REFUSED_SWITCH_FORM) },
  "Refused, no notes": { step: "edit", form: NO_NOTES_FORM, errors: errorsFor(NO_NOTES_FORM) },
  "Notes changed, switch off again": { step: "edit", form: CHANGED_FORM },
  "Ten notes chosen": { step: "edit", form: TEN_NOTES_FORM },
  "Question over the limit": {
    step: "edit",
    form: LONG_QUESTION_FORM,
    errors: errorsFor({ ...LONG_QUESTION_FORM, notesPublic: true }),
  },
  "Refused, a note was replaced": { step: "edit", form: REPLACED_FORM, failure: REPLACED_REASON },
  "Started again": { step: "edit", form: AGAIN_FORM },
  "Build job with a spend cap": { step: "edit", form: BUILD_FORM },
  "Long titles": { step: "edit", form: LONG_TITLE_FORM },
  "Title over the limit": {
    step: "edit",
    form: TITLE_OVER_LIMIT_FORM,
    errors: errorsFor(TITLE_OVER_LIMIT_FORM),
  },
  "One item": { step: "edit", form: ONE_ITEM_FORM },
  "Title of only spaces": {
    step: "edit",
    form: SPACES_TITLE_FORM,
    errors: errorsFor(SPACES_TITLE_FORM),
  },
  "Missing what to do": {
    step: "edit",
    form: MISSING_ASK_FORM,
    errors: errorsFor(MISSING_ASK_FORM),
  },
  "Budget over the limit": {
    step: "edit",
    form: OVER_LIMIT_FORM,
    errors: errorsFor(OVER_LIMIT_FORM),
  },
  Sending: { step: "edit", form: SENDING_FORM, waiting: true },
  "Refused by the server": { step: "edit", form: REFUSED_FORM, failure: REFUSED_REASON },
  Offline: { step: "edit", form: OFFLINE_FORM },
};

/** The search behind Choose notes, so the whole path can be walked in the gallery. */
const SEARCH_REPLY: Record<string, Reply> = {
  "GET /api/search": { status: 200, body: { hits: BOILER_HITS } },
  ...Object.fromEntries(BOILER_HITS.map((hit) => [
    `GET /api/records/${hit.item.id}`,
    { status: 200, body: { item: { ...hit.item, projectId: null, confidential: false }, project: null, supersededBy: null, supersedes: null } },
  ])),
};

function refusedReply(error: string): Record<string, Reply> {
  return { "POST /api/jobs": { status: 400, body: { error } } };
}

function queuedReply(id: string, form: NewJobForm): Record<string, Reply> {
  return {
    "POST /api/jobs": {
      status: 201,
      body: {
        job: madeUpJob({
          id,
          title: form.title === "" ? titleFromQuestion(form.ask) : form.title,
          lane: form.lane,
          ask: form.ask,
          budgetPence: 0,
          waitsForYes: false,
        }),
        approvalId: null,
      },
    },
  };
}

export const states: GalleryState[] = [
  {
    surface: "New job sheet",
    state: "Choosing a starter",
    note: "A new job sheet that has just opened on a short list of starters.",
    replies: {
      "POST /api/jobs": {
        status: 400,
        body: { error: "Pick a starter or start from nothing." },
      },
    },
  },
  {
    surface: "New job sheet",
    state: "Starter chosen",
    note: "Research from my notes, with the blank in the question ready to type over.",
    replies: { ...refusedReply("Fill in the blank in your question."), ...SEARCH_REPLY },
  },
  {
    surface: "New job sheet",
    state: "Empty",
    note: "A new job sheet with nothing filled in yet.",
    replies: {
      "POST /api/jobs": {
        status: 400,
        body: { error: "Give the job a title and say what to do." },
      },
    },
  },
  {
    surface: "New job sheet",
    state: "Filled in and ready",
    lead: true,
    note: "A question, three notes and the person's word that they are public, ready to start.",
    replies: { ...queuedReply("job-boiler", READY_FORM), ...SEARCH_REPLY },
  },
  {
    surface: "New job sheet",
    state: "Notes chosen, not said public",
    note: "Three notes chosen, with the switch still off as it always starts.",
    replies: { ...refusedReply(NOTES_NOT_PUBLIC), ...SEARCH_REPLY },
  },
  {
    surface: "New job sheet",
    state: "Refused, not said public",
    note: "Start was pressed with the switch off, so the reason sits under it.",
    replies: { ...refusedReply(NOTES_NOT_PUBLIC), ...SEARCH_REPLY },
  },
  {
    surface: "New job sheet",
    state: "Refused, no notes",
    note: "Start was pressed on research with no notes, which can't run yet.",
    replies: { ...refusedReply(NOTES_MISSING), ...SEARCH_REPLY },
  },
  {
    surface: "New job sheet",
    state: "Notes changed, switch off again",
    note: "A note was taken out after the switch was on, so the switch went off and says why.",
    replies: { ...refusedReply(NOTES_NOT_PUBLIC), ...SEARCH_REPLY },
  },
  {
    surface: "New job sheet",
    state: "Ten notes chosen",
    note: "Ten notes in the list, the most one job can read.",
    replies: { ...refusedReply(NOTES_NOT_PUBLIC), ...SEARCH_REPLY },
  },
  {
    surface: "New job sheet",
    state: "Question over the limit",
    note: "A question past 500 characters, with its length beside the label.",
    replies: { ...refusedReply(QUESTION_ONE_LINE), ...SEARCH_REPLY },
  },
  {
    surface: "New job sheet",
    state: "Refused, a note was replaced",
    note: "The Record machine refused a note by its number, which the note's row shows too.",
    replies: { ...refusedReply(REPLACED_REASON), ...SEARCH_REPLY },
  },
  {
    surface: "New job sheet",
    state: "Started again",
    note: "A failed job started again with the same notes and the switch off; two of them can no longer be sent.",
    replies: { ...refusedReply(NOTES_UNSENDABLE), ...SEARCH_REPLY },
  },
  {
    surface: "New job sheet",
    state: "Build job with a spend cap",
    note: "A build job about the oak flooring, with a cap that asks for a yes first.",
    replies: {
      "POST /api/jobs": {
        status: 201,
        body: {
          job: madeUpJob({
            id: "job-oak-flooring",
            title: BUILD_FORM.title,
            lane: BUILD_FORM.lane,
            ask: BUILD_FORM.ask,
            budgetPence: 1800,
            waitsForYes: true,
          }),
          approvalId: "job-oak-flooring-spend",
        },
      },
    },
  },
  {
    surface: "New job sheet",
    state: "Long titles",
    note: "A job with a long title and a long ask, so the text wraps without being cut.",
    replies: {
      "POST /api/jobs": {
        status: 201,
        body: {
          job: madeUpJob({
            id: "job-long-title",
            title: LONG_TITLE_FORM.title,
            lane: LONG_TITLE_FORM.lane,
            ask: LONG_TITLE_FORM.ask,
            budgetPence: 3500,
            waitsForYes: true,
          }),
          approvalId: "job-long-title-spend",
        },
      },
    },
  },
  {
    surface: "New job sheet",
    state: "Title over the limit",
    note: "A title past 120 characters, refused with the reason under the field.",
    replies: {
      "POST /api/jobs": {
        status: 400,
        body: { error: "Keep the title under 120 characters." },
      },
    },
  },
  {
    surface: "New job sheet",
    state: "One item",
    note: "One short question, one note and a title of its own.",
    replies: { ...queuedReply("job-one-item", ONE_ITEM_FORM), ...SEARCH_REPLY },
  },
  {
    surface: "New job sheet",
    state: "Title of only spaces",
    note: "A title of only spaces is refused with the reason under the field.",
    replies: {
      "POST /api/jobs": {
        status: 400,
        body: { error: "Give it a short title." },
      },
    },
  },
  {
    surface: "New job sheet",
    state: "Missing what to do",
    note: "A job with a title but nothing to do yet, so the ask has its plain reason.",
    replies: {
      "POST /api/jobs": {
        status: 400,
        body: { error: "Say what the job should do." },
      },
    },
  },
  {
    surface: "New job sheet",
    state: "Budget over the limit",
    note: "A budget above £50 is refused with the reason under the field.",
    replies: {
      "POST /api/jobs": {
        status: 400,
        body: { error: "Enter an amount from £0 to £50." },
      },
    },
  },
  {
    surface: "New job sheet",
    state: "Sending",
    note: "The sheet while the job is on its way to the Record machine.",
    replies: {
      "POST /api/jobs": { wait: true },
    },
  },
  {
    surface: "New job sheet",
    state: "Refused by the server",
    note: "The Record machine refused the job because twenty are already waiting.",
    replies: {
      "POST /api/jobs": {
        status: 400,
        body: { error: REFUSED_REASON },
      },
    },
  },
  {
    surface: "New job sheet",
    state: "Offline",
    note: "The sheet while the device has no connection.",
    replies: {
      "POST /api/jobs": { fail: true },
    },
  },
];
