import { signedOut } from './signed-out.ts';
import type { Brief } from './brief-model.ts';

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

const UNREADABLE = 'The reply could not be read.';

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
    return data.error;
  }
  return `Something went wrong (${res.status}).`;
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
