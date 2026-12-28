// The marks on a waiting change, as the review sheet shows them and sends them.
import { putFactoryMark } from "./factory-api.ts";
import type { FactoryMarkReply, FetchLike } from "./factory-api.ts";
import { normalizeReviewMark, reviewMarkSend } from "./change-review-model.ts";
import type { ReviewMark } from "./change-review-model.ts";

export { putFactoryMark };

export const MARKS_UNSET_LINE = "Marks are not kept here yet.";
export const MARKS_SETTING_NAME = "AGNTI_FACTORY_INBOX";
export const MARKS_OFFLINE_WHY = "You're offline";
export const MARKS_NOT_FOUND_PROBLEM = "This change is no longer waiting.";
export const MARKS_FAILED_PROBLEM = "The mark could not be kept.";

export interface KeptReviewMark {
  mark: ReviewMark | null;
  note: string;
  markedAt: string | null;
}

export interface ReviewMarksState extends KeptReviewMark {
  kept: KeptReviewMark;
  saving: boolean;
  problem: string | null;
  unset: boolean;
}

/** The mark and note to show when the change opens, as the server kept them. */
export function initialReviewMarks(change: {
  mark?: ReviewMark | null;
  note?: string;
  markedAt?: string | null;
}): ReviewMarksState {
  const kept: KeptReviewMark = {
    mark: normalizeReviewMark(change.mark),
    note: typeof change.note === "string" ? change.note : "",
    markedAt: typeof change.markedAt === "string" ? change.markedAt : null,
  };
  return {
    ...kept,
    kept: { ...kept },
    saving: false,
    problem: null,
    unset: false,
  };
}

/** Show the chosen mark and note while the server keeps them. */
export function startReviewMark(
  state: ReviewMarksState,
  mark: ReviewMark | null,
  note: unknown,
): ReviewMarksState {
  if (state.saving || state.unset) return state;
  const send = reviewMarkSend(mark, note);
  return {
    ...state,
    mark: send.mark,
    note: send.note,
    saving: true,
    problem: null,
  };
}

function backToKept(
  state: ReviewMarksState,
  problem: string | null,
  unset: boolean = state.unset,
): ReviewMarksState {
  return {
    ...state,
    ...state.kept,
    saving: false,
    problem,
    unset,
  };
}

/** Apply the server's plain answer to the marks on screen. */
export function finishReviewMark(state: ReviewMarksState, reply: FactoryMarkReply): ReviewMarksState {
  switch (reply.kind) {
    case "kept": {
      const kept: KeptReviewMark = {
        mark: reply.mark,
        note: reply.note,
        markedAt: reply.markedAt,
      };
      return {
        ...state,
        ...kept,
        kept: { ...kept },
        saving: false,
        problem: null,
        unset: false,
      };
    }
    case "not-set-up":
      return backToKept(state, null, true);
    case "not-found":
      return backToKept(state, MARKS_NOT_FOUND_PROBLEM);
    case "offline":
      return backToKept(state, MARKS_OFFLINE_WHY);
    case "failed": {
      const reason = reply.reason.trim() !== "" ? reply.reason : MARKS_FAILED_PROBLEM;
      return backToKept(state, reason);
    }
  }
}

/** Send one mark and note, trimmed and cut to what the server keeps. */
export async function sendReviewMark(
  task: string,
  mark: ReviewMark | null,
  note: unknown,
  fetchFn: FetchLike = fetch,
): Promise<FactoryMarkReply> {
  const send = reviewMarkSend(mark, note);
  return await putFactoryMark(task, send.mark, send.note, fetchFn);
}
