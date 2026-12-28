// Sends the app's "this was wrong" feedback to the server.

import { signedOut } from "./signed-out.ts";

export type FeedbackKind = "answer" | "job" | "screen";

export type FeedbackBody = {
  kind: FeedbackKind;
  about?: string;
  note?: string;
};

type FetchFn = (input: string, init: RequestInit) => Promise<Response>;

// POST /api/feedback answers 201 with { id }; sending only reports whether the note was kept.
export async function sendFeedback(
  body: FeedbackBody,
  fetchFn: FetchFn = fetch,
): Promise<void> {
  if (body.about !== undefined && body.about.length > 120) {
    throw new Error("Keep the about under 120 characters.");
  }
  if (body.note !== undefined && body.note.length > 500) {
    throw new Error("Keep the note under 500 characters.");
  }

  const response = await fetchFn("/api/feedback", {
    method: "POST",
    headers: {
      "X-AGNTI": "1",
      "Content-Type": "application/json",
    },
    credentials: "same-origin",
    body: JSON.stringify(body),
  });

  if (response.status === 401) {
    signedOut();
    throw new Error("You are signed out.");
  }

  if (!response.ok) {
    let words = "";
    try {
      const data: unknown = await response.json();
      if (
        data !== null &&
        typeof data === "object" &&
        "error" in data &&
        typeof (data as { error: unknown }).error === "string"
      ) {
        words = (data as { error: string }).error;
      }
    } catch {
      // A reply that is not JSON leaves us with the fallback words.
    }
    throw new Error(words || "Could not send that.");
  }
}
