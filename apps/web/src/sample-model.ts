// The sample project's words, on the start, in Chat and on its own page. No React here.

export const SAMPLE_TITLE = "Look around with the sample";
export const SAMPLE_LINE = "A made-up garden project. You can take it out again.";
export const SAMPLE_LOADING_LINE = "Loading the sample";
export const SAMPLE_FAILED = "The sample project could not be loaded. Try again.";

export const SAMPLE_NOTICE_LABEL = "About this project";
export const SAMPLE_NOTICE_LINE = "This is the sample project. Everything in it is made up.";
export const SAMPLE_TAKE_OUT_LABEL = "Take it out";
export const SAMPLE_TAKE_OUT_TITLE = "Take the sample out?";
export const SAMPLE_TAKE_OUT_BODY =
  "Its made-up notes, facts, decisions and promises are taken back and stop showing anywhere. What you added yourself stays, and so does the project, which you can rename and use.";
export const SAMPLE_KEEP_LABEL = "Keep it";
export const SAMPLE_TAKEN_OUT = "The sample is out";
export const SAMPLE_TAKE_OUT_FAILED = "The sample could not be taken out. Try again.";

/** Whether a project's own reply says that it still holds the sample. */
export function holdsSample(reply: unknown): boolean {
  return typeof reply === "object" && reply !== null && !Array.isArray(reply)
    && (reply as { sample?: unknown }).sample === true;
}
