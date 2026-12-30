// Sends the app's "this was wrong" feedback to the server.

import { signedOut } from "./signed-out.ts";
import { plainReason } from "./went-wrong.ts";

export type FeedbackKind = "answer" | "job" | "screen";

export type FeedbackBody = {
  kind: FeedbackKind;
  about?: string;
  note?: string;
};

export interface OpenFeedback {
  id: number;
  kind: FeedbackKind;
  about: string | null;
  note: string | null;
  createdAt: string;
}

type FetchFn = (input: string, init: RequestInit) => Promise<Response>;

const UNREADABLE = "The answer from AGNTI could not be read. Try again.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function serverWords(response: Response, fallback: string): Promise<string> {
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (isRecord(data) && typeof data.error === "string" && data.error.length > 0) {
    return plainReason(data.error);
  }
  return fallback;
}

/** GET /api/feedback: the open notes, newest first, as the server keeps them. */
export async function getOpenFeedback(
  fetchFn: FetchFn = fetch,
): Promise<OpenFeedback[]> {
  const response = await fetchFn("/api/feedback", {
    method: "GET",
    credentials: "same-origin",
  });

  if (response.status === 401) {
    signedOut();
    throw new Error("You are signed out.");
  }
  if (!response.ok) {
    throw new Error(await serverWords(response, "Could not load what you marked wrong."));
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new Error(UNREADABLE);
  }
  if (!isRecord(data) || !Array.isArray(data.open)) {
    throw new Error(UNREADABLE);
  }

  const notes: OpenFeedback[] = [];
  for (const value of data.open) {
    if (!isRecord(value)) throw new Error(UNREADABLE);
    const id = value.id;
    const kind = value.kind;
    const about = value.about ?? null;
    const note = value.note ?? null;
    const createdAt = value.createdAt;
    if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1) {
      throw new Error(UNREADABLE);
    }
    if (kind !== "answer" && kind !== "job" && kind !== "screen") {
      throw new Error(UNREADABLE);
    }
    if (about !== null && typeof about !== "string") throw new Error(UNREADABLE);
    if (note !== null && typeof note !== "string") throw new Error(UNREADABLE);
    if (typeof createdAt !== "string" || createdAt.length === 0) {
      throw new Error(UNREADABLE);
    }
    notes.push({ id, kind, about, note, createdAt });
  }
  return notes;
}

/** POST /api/feedback/<id>/close with an empty object: settle one open note. */
export async function closeFeedback(
  id: number,
  fetchFn: FetchFn = fetch,
): Promise<void> {
  const response = await fetchFn(`/api/feedback/${id}/close`, {
    method: "POST",
    headers: {
      "X-AGNTI": "1",
      "Content-Type": "application/json",
    },
    credentials: "same-origin",
    body: "{}",
  });

  if (response.status === 401) {
    signedOut();
    throw new Error("You are signed out.");
  }
  if (!response.ok) {
    throw new Error(await serverWords(response, "Could not settle that."));
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new Error(UNREADABLE);
  }
  if (!isRecord(data) || data.closed !== true) {
    throw new Error(UNREADABLE);
  }
}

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
        words = plainReason((data as { error: string }).error);
      }
    } catch {
      // A reply that is not JSON leaves us with the fallback words.
    }
    throw new Error(words || "Could not send that.");
  }
}
