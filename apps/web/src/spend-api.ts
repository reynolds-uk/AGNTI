// Reads GET /api/spend for the Work screen's quiet monthly line.
import { signedOut } from "./signed-out.ts";
import { parseSpend } from "./spend-model.ts";
import type { SpendMonth } from "./spend-model.ts";
import { plainReason, statusReason } from "./went-wrong.ts";

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

const UNREADABLE = "The answer from AGNTI could not be read. Try again.";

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
    return plainReason(data.error);
  }
  return statusReason(res.status);
}

export async function getSpend(fetchFn: FetchLike = fetch): Promise<SpendMonth> {
  const res = await fetchFn("/api/spend", { method: "GET", credentials: "same-origin" });
  if (res.status === 401) {
    signedOut();
    throw new Error(await serverError(res));
  }
  if (!res.ok) throw new Error(await serverError(res));
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new Error(UNREADABLE);
  }
  const spend = parseSpend(data);
  if (spend === null) throw new Error(UNREADABLE);
  return spend;
}

export async function setSpendLimit(limitPence: number, fetchFn: FetchLike = fetch): Promise<SpendMonth> {
  const res = await fetchFn("/api/spend", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json", "X-AGNTI": "1" }, body: JSON.stringify({ limitPence }) });
  if (res.status === 401) signedOut();
  if (!res.ok) throw new Error(await serverError(res));
  const spend = parseSpend(await res.json().catch(() => null));
  if (spend === null) throw new Error(UNREADABLE);
  return spend;
}
