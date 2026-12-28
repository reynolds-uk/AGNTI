// The New job sheet in every state, with made-up jobs and replies.
import { JOB_STARTERS, starterForm } from "../job-starters.ts";
import { checkNewJob } from "../new-job-model.ts";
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

const CHOSEN_STARTER = JOB_STARTERS[0];
const STARTER_FORM: NewJobForm = starterForm(CHOSEN_STARTER);
const STARTER_PENCE = Math.round(Number(STARTER_FORM.pounds) * 100);

const READY_FORM: NewJobForm = {
  title: "Price the oak flooring for the hallway",
  ask: "Find two local suppliers for the oak boards, compare the delivery dates and set out the cost for the hallway.",
  lane: "research",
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
  lane: "research",
  pounds: "0",
};

const ONE_ITEM_FORM: NewJobForm = {
  title: "Check the plan",
  ask: "Summarise the open questions.",
  lane: "research",
  pounds: "0",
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
  lane: "research",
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
    note: "The form filled in from a starter, with the blank in the ask ready to type over.",
    replies: {
      "POST /api/jobs": {
        status: 201,
        body: {
          job: madeUpJob({
            id: "job-research-notes",
            title: STARTER_FORM.title,
            lane: STARTER_FORM.lane,
            ask: STARTER_FORM.ask,
            budgetPence: STARTER_PENCE,
            waitsForYes: true,
          }),
          approvalId: "job-research-notes-spend",
        },
      },
    },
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
    note: "A filled-in job about the oak flooring for a small building firm.",
    replies: {
      "POST /api/jobs": {
        status: 201,
        body: {
          job: madeUpJob({
            id: "job-oak-flooring",
            title: READY_FORM.title,
            lane: READY_FORM.lane,
            ask: READY_FORM.ask,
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
    note: "One short ask with the default research kind and no spend.",
    replies: {
      "POST /api/jobs": {
        status: 201,
        body: {
          job: madeUpJob({
            id: "job-one-item",
            title: ONE_ITEM_FORM.title,
            lane: ONE_ITEM_FORM.lane,
            ask: ONE_ITEM_FORM.ask,
            budgetPence: 0,
            waitsForYes: false,
          }),
          approvalId: null,
        },
      },
    },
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
