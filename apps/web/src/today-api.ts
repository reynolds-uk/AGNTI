import { recordChanged } from './record-changed.ts';
import { signedOut } from './signed-out.ts';
import type { Brief } from './brief-model.ts';
import { getFactories, getFactory } from './factory-api.ts';
import type { FactoriesReply } from './factories-model.ts';
import type { FactoryReply } from './factory-model.ts';
import { plainReason, statusReason } from './went-wrong.ts';

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export type TodayApproval = {
  id: string;
  jobTitle: string;
  amountPence: number;
  expiresAt: string;
};

export type TodayJob = {
  id: string;
  title: string;
};

export type TodayFailedJob = {
  id: string;
  title: string;
  endedAt: string;
};

export type TodayCommitment = {
  id: number;
  text: string;
  due?: string | null;
};

export type TodayStuck = {
  id: string;
  title: string;
  minutes: number;
};

export type Today = {
  approvals: TodayApproval[];
  needsYou: TodayJob[];
  failed: TodayFailedJob[];
  running: TodayJob[];
  stuck: TodayStuck[];
  commitments: TodayCommitment[];
  /** How many promises are open beside these. */
  more?: number;
  /** The time zone of the computer that AGNTI runs on. */
  zone?: string;
};

export type ActivityKind =
  | "added"
  | "imported"
  | "job-finished"
  | "job-stopped"
  | "approval-asked"
  | "backup";

export type ActivityEvent = {
  at: string;
  kind: ActivityKind;
  title: string;
  project: string | null;
  opens: string | null;
};

export type Activity = {
  events: ActivityEvent[];
};

const UNREADABLE = 'The answer from AGNTI could not be read. Try again.';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function serverError(res: Response): Promise<string> {
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (isRecord(data) && typeof data.error === 'string' && data.error.length > 0) {
    return plainReason(data.error);
  }
  return statusReason(res.status);
}

async function send(
  fetchFn: FetchLike,
  path: string,
  method: 'GET' | 'POST',
  body?: unknown,
): Promise<Response> {
  const init: RequestInit = { method, credentials: 'same-origin' };
  if (method === 'POST') {
    init.headers = { 'X-AGNTI': '1', 'Content-Type': 'application/json' };
    if (body !== undefined) {
      init.body = JSON.stringify(body);
    }
  }
  const res = await fetchFn(path, init);
  if (res.status === 401) {
    signedOut();
    throw new Error(await serverError(res));
  }
  if (!res.ok) {
    throw new Error(await serverError(res));
  }
  if (method !== 'GET') recordChanged();
  return res;
}

async function readReply(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    throw new Error(UNREADABLE);
  }
}

export async function getToday(fetchFn: FetchLike = fetch): Promise<Today> {
  const res = await send(fetchFn, '/api/today', 'GET');
  const data = await readReply(res);
  return data as Today;
}

export type TodayFactoryLoaded =
  | { kind: "none" }
  | { kind: "one"; reply: FactoryReply }
  | { kind: "many"; reply: FactoriesReply };

/**
 * Reads what Today's factory row should speak for: the list once with two or more factories,
 * otherwise the single factory reply Today has always read. A reply of the wrong shape gives none.
 */
export async function getTodayFactory(fetchFn: FetchLike = fetch): Promise<TodayFactoryLoaded> {
  let list: FactoriesReply | null = null;
  try {
    list = await getFactories(fetchFn);
  } catch (cause) {
    if (cause instanceof Error && cause.message === UNREADABLE) return { kind: "none" };
    list = null;
  }
  if (list !== null && list.factories.length >= 2) return { kind: "many", reply: list };
  try {
    return { kind: "one", reply: await getFactory(fetchFn) };
  } catch {
    return { kind: "none" };
  }
}

export const getTodayFactories = getTodayFactory;

export async function getBrief(fetchFn: FetchLike = fetch): Promise<Brief> {
  const res = await send(fetchFn, '/api/brief', 'GET');
  const data = await readReply(res);
  return data as Brief;
}

export async function getActivity(fetchFn: FetchLike = fetch, since: string | null = null): Promise<Activity> {
  const path = since === null
    ? '/api/activity'
    : `/api/activity?since=${encodeURIComponent(since)}`;
  const res = await send(fetchFn, path, 'GET');
  const data = await readReply(res);
  return data as Activity;
}

export type PromiseActionReply = {
  item: { id: number; kind: string; text: string };
  undoUntil: string;
  due?: string;
};

export type PromiseDueRequest =
  | { when: "tomorrow" | "next-week" }
  | { due: string };

function isPromiseActionReply(value: unknown): value is PromiseActionReply {
  return isRecord(value)
    && isRecord(value.item)
    && typeof value.item.id === "number"
    && Number.isSafeInteger(value.item.id)
    && value.item.id >= 1
    && typeof value.item.kind === "string"
    && typeof value.item.text === "string"
    && typeof value.undoUntil === "string"
    && (value.due === undefined || typeof value.due === "string");
}

function recordNumber(id: unknown): number {
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1) {
    throw new Error('Record number must be a whole number.');
  }
  return id;
}

export async function markPromiseDone(
  id: number,
  fetchFn: FetchLike = fetch,
): Promise<PromiseActionReply> {
  const recordId = recordNumber(id);
  const res = await send(fetchFn, `/api/records/${encodeURIComponent(String(recordId))}/done`, 'POST');
  const data = await readReply(res);
  if (!isPromiseActionReply(data)) throw new Error(UNREADABLE);
  return data;
}

export async function movePromiseDue(
  id: number,
  request: PromiseDueRequest,
  fetchFn: FetchLike = fetch,
): Promise<PromiseActionReply> {
  const recordId = recordNumber(id);
  const res = await send(
    fetchFn,
    `/api/records/${encodeURIComponent(String(recordId))}/due`,
    'POST',
    request,
  );
  const data = await readReply(res);
  if (!isPromiseActionReply(data)) throw new Error(UNREADABLE);
  return data;
}
