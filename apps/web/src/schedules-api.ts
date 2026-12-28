import { signedOut } from './signed-out.ts';

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export type ScheduleRow = {
  id: number;
  title: string;
  lane: 'research' | 'build';
  ask: string;
  budgetPence: number;
  rule: string;
  nextRunAt: string;
  lastJobId: string | null;
  paused: boolean;
  createdAt: string;
  endedAt: string | null;
};

export type AddScheduleBody = {
  title: string;
  lane: 'research' | 'build';
  ask: string;
  budgetPence: number;
  rule: string;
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

export async function listSchedules(fetchFn: FetchLike = fetch): Promise<ScheduleRow[]> {
  const res = await send(fetchFn, '/api/schedules', 'GET');
  const data = await readReply(res);
  if (!isRecord(data) || !Array.isArray(data.schedules)) {
    throw new Error(UNREADABLE);
  }
  return data.schedules as ScheduleRow[];
}

export async function addSchedule(
  body: AddScheduleBody,
  fetchFn: FetchLike = fetch,
): Promise<ScheduleRow> {
  const res = await send(fetchFn, '/api/schedules', 'POST', body);
  const data = await readReply(res);
  if (!isRecord(data) || !isRecord(data.schedule)) {
    throw new Error(UNREADABLE);
  }
  return data.schedule as ScheduleRow;
}

// POST /api/schedules/:id/pause and .../end also send back { schedule };
// these calls only need to know the change was saved.
export async function pauseSchedule(
  id: number,
  paused: boolean,
  fetchFn: FetchLike = fetch,
): Promise<void> {
  await send(fetchFn, `/api/schedules/${encodeURIComponent(String(id))}/pause`, 'POST', { paused });
}

export async function endSchedule(id: number, fetchFn: FetchLike = fetch): Promise<void> {
  await send(fetchFn, `/api/schedules/${encodeURIComponent(String(id))}/end`, 'POST');
}
