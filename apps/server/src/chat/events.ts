// The chat reply's lines: one JSON object per line, read by the app as it streams.

export type ChatEvent =
  | { type: "sources"; sources: unknown[] }
  | { type: "delta"; text: string }
  | { type: "done"; used: number[] }
  | { type: "error"; kind: "off" | "unreachable" | "timeout" | "refused" | "bad-reply" | "busy"; message: string };

// One line: the event as JSON, then a newline. JSON.stringify escapes newlines
// and quotes inside strings, so a line never holds a raw newline of its own.
export function encodeEvent(e: ChatEvent): string {
  return JSON.stringify(e) + "\n";
}

// Plain words for the screen, one per error kind.
export const ERROR_WORDS: Record<Extract<ChatEvent, { type: "error" }>["kind"], string> = {
  off: "Chat is not set up on this machine yet.",
  unreachable: "The model is not running.",
  timeout: "The model took too long to answer.",
  refused: "The model refused the request.",
  "bad-reply": "The model's answer could not be read.",
  busy: "Another answer is still being written. Try again in a moment.",
};
