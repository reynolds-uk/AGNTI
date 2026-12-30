// Reads the loaded packs from apps/server; it only receives names and counts, never item text.
import { signedOut } from './signed-out.ts';
import type { PackSummary } from './packs-model.ts';
import { plainReason, statusReason } from './went-wrong.ts';

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

const UNREADABLE = 'The answer from AGNTI could not be read. Try again.';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isPack(value: unknown): value is PackSummary {
  return (
    isRecord(value) &&
    typeof value.name === 'string' &&
    isCount(value.files) &&
    isCount(value.items) &&
    typeof value.lastImported === 'string'
  );
}

function isPackList(value: unknown): value is PackSummary[] {
  if (!Array.isArray(value)) return false;
  for (let index = 0; index < value.length; index += 1) {
    if (!isPack(value[index])) return false;
  }
  return true;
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

async function send(fetchFn: FetchLike, path: string): Promise<Response> {
  const res = await fetchFn(path, { method: 'GET', credentials: 'same-origin' });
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

export async function getPacks(fetchFn: FetchLike = fetch): Promise<PackSummary[]> {
  const res = await send(fetchFn, '/api/packs');
  const data = await readReply(res);
  try {
    if (!isRecord(data) || !isPackList(data.packs)) {
      throw new Error(UNREADABLE);
    }
    const packs: PackSummary[] = [];
    for (const pack of data.packs) {
      packs.push({
        name: pack.name,
        files: pack.files,
        items: pack.items,
        lastImported: pack.lastImported,
      });
    }
    return packs;
  } catch {
    throw new Error(UNREADABLE);
  }
}
