export type AnswerView =
  | { kind: "thinking"; words: string }   // writing, no text yet
  | { kind: "writing"; words: null }      // writing, text arriving
  | { kind: "error"; words: string }      // error set
  | { kind: "empty"; words: string }      // finished, no error, no text
  | { kind: "done"; words: null };

export function answerView(a: { text: string; writing: boolean; error?: string | null }): AnswerView {
  if (a.error) return { kind: "error", words: a.error };
  if (a.writing && !a.text.trim()) return { kind: "thinking", words: "Thinking…" };
  if (a.writing) return { kind: "writing", words: null };
  if (!a.text.trim()) return { kind: "empty", words: "The model sent back an empty answer. Try again." };
  return { kind: "done", words: null };
}

export const ANSWER_LOADING_LABEL = "Writing the answer";
export const ANSWER_EMPTY_TITLE = "No answer came back";
export const ANSWER_EMPTY_BODY = "The model sent back an empty answer.";
export const ANSWER_ERROR_TITLE = "Couldn't get an answer";
export const ANSWER_OFFLINE_TITLE = "You're offline";
export const ANSWER_OFFLINE_BODY = "Answers can't be asked for until you're back online.";
/** The line went while it was being written: AGNTI does not stop for that. */
export const ANSWER_OFFLINE_WRITING = "If your question got through, AGNTI goes on with the answer and shows it when you're back online.";
export const ANSWER_OFFLINE_WHY = "You're offline";

export interface AnswerSurfaceSource {
  n: number;
}

export interface AnswerSurfaceInput {
  online: boolean;
  text: string;
  sources: AnswerSurfaceSource[];
  used: number[];
  writing: boolean;
  error?: string | null;
}

export type AnswerSurfaceState =
  | {
    kind: "offline";
    title: string;
    body: string;
    why: string;
    view: AnswerView;
    sourceCount: number;
  }
  | { kind: "loading"; label: string; view: AnswerView }
  | { kind: "error"; title: string; reason: string }
  | { kind: "empty"; title: string; body: string }
  | { kind: "one"; view: AnswerView; sourceCount: number }
  | { kind: "many"; view: AnswerView; sourceCount: number };

/** How many used sources the answer actually has: unique numbers that match a source. */
export function usedSourceCount(sources: AnswerSurfaceSource[], used: number[]): number {
  const wanted = new Set(used);
  const seen = new Set<number>();
  for (const source of sources) {
    if (wanted.has(source.n)) seen.add(source.n);
  }
  return seen.size;
}

/** Which designed state the answer surface is in for any input. */
export function answerSurface(input: AnswerSurfaceInput): AnswerSurfaceState {
  const view = answerView({ text: input.text, writing: input.writing, error: input.error });
  const sourceCount = usedSourceCount(input.sources, input.used);
  if (!input.online) {
    return {
      kind: "offline",
      title: ANSWER_OFFLINE_TITLE,
      body: input.writing ? ANSWER_OFFLINE_WRITING : ANSWER_OFFLINE_BODY,
      why: ANSWER_OFFLINE_WHY,
      view,
      sourceCount,
    };
  }
  switch (view.kind) {
    case "thinking":
    case "writing":
      return { kind: "loading", label: ANSWER_LOADING_LABEL, view };
    case "error":
      return { kind: "error", title: ANSWER_ERROR_TITLE, reason: view.words };
    case "empty":
      return { kind: "empty", title: ANSWER_EMPTY_TITLE, body: ANSWER_EMPTY_BODY };
    case "done":
      return sourceCount >= 2
        ? { kind: "many", view, sourceCount }
        : { kind: "one", view, sourceCount };
  }
}

/** What the live region says when the answer surface changes state. Errors are alerts. */
export function answerAnnouncement(state: AnswerSurfaceState): string {
  switch (state.kind) {
    case "loading":
      return state.label;
    case "offline":
      return "You're offline.";
    case "empty":
      return `${state.title}.`;
    case "one":
    case "many":
      return "Answer ready.";
    case "error":
      return "";
  }
}
