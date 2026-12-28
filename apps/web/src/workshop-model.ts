// The words shown when no workshop, the part of AGNTI that runs jobs, is set up.

/** First on the New job sheet, before anything is filled in. */
export const NO_WORKSHOP_NEW_JOB =
  "Nothing is switched on to run jobs yet. You can write a job down here, and it will wait until a workshop, the part of AGNTI that runs jobs, is connected.";

/** On a queued job's card, on Work and in its detail sheet. */
export const NO_WORKSHOP_QUEUED = "It is waiting because nothing is switched on to run jobs yet.";

/** The line for the New job sheet, or null when a workshop is set up or that is not known. */
export function newJobWorkshopLine(setUp: boolean | null): string | null {
  return setUp === false ? NO_WORKSHOP_NEW_JOB : null;
}

/** The line for a job's card, or null when the job is not queued, a workshop is set up or that is not known. */
export function queuedWorkshopLine(status: string, setUp: boolean | null): string | null {
  return status === "queued" && setUp === false ? NO_WORKSHOP_QUEUED : null;
}

/** In the toast after Start job. A toast is one line, so this one is short; the job's card gives the reason. */
export const NO_WORKSHOP_STARTED = "The job is written down and waiting.";

/** The toast after Start job: "Started" only when something may run it, which includes when that is not known. */
export function startedToastLine(waitingForYes: boolean, setUp: boolean | null): string {
  if (waitingForYes) return "Waiting for your yes";
  return setUp === false ? NO_WORKSHOP_STARTED : "Started";
}
