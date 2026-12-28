// Reads which release and record schema the server is running.
import { signedOut } from "./signed-out.ts";
import { isAboutReply } from "./about-model.ts";
import type { AboutReply } from "./about-model.ts";

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;
export type { AboutReply } from "./about-model.ts";

const UNREADABLE = "The reply could not be read.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function serverError(res: Response): Promise<string> {
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (isRecord(data) && typeof data.error === "string" && data.error.length > 0) {
    return data.error;
  }
  return `Something went wrong (${res.status}).`;
}

export async function getAbout(fetchFn: FetchLike = fetch): Promise<AboutReply> {
  const res = await fetchFn("/api/about", { method: "GET", credentials: "same-origin" });
  if (res.status === 401) {
    signedOut();
    throw new Error(await serverError(res));
  }
  if (!res.ok) {
    throw new Error(await serverError(res));
  }
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new Error(UNREADABLE);
  }
  if (!isAboutReply(data)) {
    throw new Error(UNREADABLE);
  }
  return { release: data.release, schema: data.schema };
}
