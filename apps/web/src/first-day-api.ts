// Reads the first-day facts the server keeps: whether a note was added and whether a passkey is set up.
import { signedOut } from "./signed-out.ts";
import { firstDayFactsFromReply } from "./first-day-model.ts";
import type { FirstDayFacts } from "./first-day-model.ts";

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/**
 * GET /api/first-day. A missing, failed, late or wrong-shaped reply gives null
 * and never throws, so a screen can leave its steps as they were and show no error.
 */
export async function getFirstDay(fetchFn: FetchLike = fetch): Promise<FirstDayFacts | null> {
  let res: Response;
  try {
    res = await fetchFn("/api/first-day", { method: "GET", credentials: "same-origin" });
  } catch {
    return null;
  }
  try {
    if (res.status === 401) {
      signedOut();
      return null;
    }
    if (!res.ok) return null;
    let data: unknown;
    try {
      data = await res.json();
    } catch {
      return null;
    }
    return firstDayFactsFromReply(data);
  } catch {
    return null;
  }
}

export const getFirstDayFacts = getFirstDay;
export const fetchFirstDay = getFirstDay;
