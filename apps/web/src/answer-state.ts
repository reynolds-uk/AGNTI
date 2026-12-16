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
