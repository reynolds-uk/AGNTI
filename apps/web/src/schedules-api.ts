import { signedOut } from './signed-out.ts';
import { plainReason, statusReason } from './went-wrong.ts';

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

const UNREADABLE = 'The answer from AGNTI could not be read. Try again.';
const UNREACHABLE = 'The request could not be sent. Check your connection and try again.';

const MAX_TITLE = 120;
const MAX_ASK = 4000;
const MAX_RULE = 40;
const MAX_BUDGET_PENCE = 5000;
const LANES = new Set(['research', 'build']);

function isRecord(value: unknown): value is Record<string, unknown> {
  try {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  } catch {
    return false;
  }
}

function hasOwn(record: Record<string, unknown>, key: string): boolean {
  try {
    return Object.prototype.hasOwnProperty.call(record, key);
  } catch {
    return false;
  }
}

function own(record: Record<string, unknown>, key: string): unknown {
  if (!hasOwn(record, key)) return undefined;
  try {
    return record[key];
  } catch {
    return undefined;
  }
}

function textLengthWithin(value: unknown, min: number, max: number): boolean {
  if (typeof value !== 'string') return false;
  const length = Array.from(value.trim()).length;
  return length >= min && length <= max;
}

function readScheduleRow(value: unknown): ScheduleRow | null {
  if (!isRecord(value)) return null;
  if (
    !hasOwn(value, 'id') ||
    !hasOwn(value, 'title') ||
    !hasOwn(value, 'lane') ||
    !hasOwn(value, 'ask') ||
    !hasOwn(value, 'budgetPence') ||
    !hasOwn(value, 'rule') ||
    !hasOwn(value, 'nextRunAt') ||
    !hasOwn(value, 'lastJobId') ||
    !hasOwn(value, 'paused') ||
    !hasOwn(value, 'createdAt') ||
    !hasOwn(value, 'endedAt')
  ) {
    return null;
  }

  const id = own(value, 'id');
  const title = own(value, 'title');
  const lane = own(value, 'lane');
  const ask = own(value, 'ask');
  const budgetPence = own(value, 'budgetPence');
  const rule = own(value, 'rule');
  const nextRunAt = own(value, 'nextRunAt');
  const lastJobId = own(value, 'lastJobId');
  const paused = own(value, 'paused');
  const createdAt = own(value, 'createdAt');
  const endedAt = own(value, 'endedAt');

  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 0) return null;
  if (!textLengthWithin(title, 1, MAX_TITLE)) return null;
  if (typeof lane !== 'string' || !LANES.has(lane)) return null;
  if (!textLengthWithin(ask, 1, MAX_ASK)) return null;
  if (
    typeof budgetPence !== 'number' ||
    !Number.isInteger(budgetPence) ||
    budgetPence < 0 ||
    budgetPence > MAX_BUDGET_PENCE
  ) {
    return null;
  }
  if (!textLengthWithin(rule, 1, MAX_RULE)) return null;
  if (typeof nextRunAt !== 'string' || nextRunAt.length === 0) return null;
  if (lastJobId !== null && typeof lastJobId !== 'string') return null;
  if (typeof paused !== 'boolean') return null;
  if (typeof createdAt !== 'string' || createdAt.length === 0) return null;
  if (endedAt !== null && typeof endedAt !== 'string') return null;

  return {
    id,
    title: title as string,
    lane: lane as ScheduleRow['lane'],
    ask: ask as string,
    budgetPence,
    rule: rule as string,
    nextRunAt,
    lastJobId,
    paused,
    createdAt,
    endedAt,
  };
}

function readScheduleList(value: unknown): ScheduleRow[] | null {
  if (!isRecord(value) || !hasOwn(value, 'schedules')) return null;
  const rows = own(value, 'schedules');
  if (!Array.isArray(rows)) return null;
  try {
    const scheduleRows: ScheduleRow[] = [];
    for (const item of rows) {
      const row = readScheduleRow(item);
      if (row === null) return null;
      scheduleRows.push(row);
    }
    return scheduleRows;
  } catch {
    return null;
  }
}

function readSchedule(value: unknown): ScheduleRow | null {
  if (!isRecord(value) || !hasOwn(value, 'schedule')) return null;
  return readScheduleRow(own(value, 'schedule'));
}

async function serverError(res: Response): Promise<string> {
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  try {
    if (isRecord(data) && hasOwn(data, 'error')) {
      const error = own(data, 'error');
      if (typeof error === 'string' && error.trim().length > 0) {
        return plainReason(error);
      }
    }
  } catch {
    // A reply whose fields cannot be read uses the plain status words.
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
  let res: Response;
  try {
    res = await fetchFn(path, init);
  } catch (error) {
    if (error instanceof Error && error.message.length > 0) throw error;
    throw new Error(UNREACHABLE);
  }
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

function wellFormed(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += text[i]! + text[i + 1]!;
        i += 1;
      } else {
        out += '\ufffd';
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      out += '\ufffd';
    } else {
      out += text[i]!;
    }
  }
  return out;
}

function schedulePath(id: number, action: 'pause' | 'end'): string {
  let text: string;
  try {
    text = String(id);
  } catch {
    text = '';
  }
  return `/api/schedules/${encodeURIComponent(wellFormed(text))}/${action}`;
}

export async function listSchedules(fetchFn: FetchLike = fetch): Promise<ScheduleRow[]> {
  const res = await send(fetchFn, '/api/schedules', 'GET');
  const data = await readReply(res);
  const rows = readScheduleList(data);
  if (rows === null) {
    throw new Error(UNREADABLE);
  }
  return rows;
}

export async function addSchedule(
  body: AddScheduleBody,
  fetchFn: FetchLike = fetch,
): Promise<ScheduleRow> {
  const res = await send(fetchFn, '/api/schedules', 'POST', body);
  const data = await readReply(res);
  const schedule = readSchedule(data);
  if (schedule === null) {
    throw new Error(UNREADABLE);
  }
  return schedule;
}

// POST /api/schedules/:id/pause and .../end also send back { schedule };
// these calls only need to know the change was saved.
export async function pauseSchedule(
  id: number,
  paused: boolean,
  fetchFn: FetchLike = fetch,
): Promise<void> {
  await send(fetchFn, schedulePath(id, 'pause'), 'POST', { paused });
}

export async function endSchedule(id: number, fetchFn: FetchLike = fetch): Promise<void> {
  await send(fetchFn, schedulePath(id, 'end'), 'POST');
}
