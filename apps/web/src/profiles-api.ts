import { signedOut } from './signed-out.ts';
import type { WorkerProfile } from '../../../packages/shared/src/worker-profile.ts';
import { plainReason, statusReason } from './went-wrong.ts';

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export type WorkersReply = {
  profiles: WorkerProfile[];
  errors: string[];
};

// GET /api/workers also sends `set` (false when no folder is set, true when one is);
// this app reads only profiles and errors.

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
  return res;
}

async function readReply(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    throw new Error(UNREADABLE);
  }
}

export async function getWorkers(fetchFn: FetchLike = fetch): Promise<WorkersReply> {
  const res = await send(fetchFn, '/api/workers', 'GET');
  const data = await readReply(res);
  if (
    !isRecord(data) ||
    !Array.isArray(data.profiles) ||
    !Array.isArray(data.errors) ||
    !data.errors.every((e) => typeof e === 'string')
  ) {
    throw new Error(UNREADABLE);
  }
  return { profiles: data.profiles as WorkerProfile[], errors: data.errors as string[] };
}
