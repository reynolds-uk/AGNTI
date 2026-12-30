import { signedOut } from './signed-out.ts';
import { plainReason, statusReason } from './went-wrong.ts';

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export type RuleLane = 'research' | 'build' | 'any';

export type ModelRule = {
  lane: RuleLane;
  maxPence: number | null;
  model: string;
};

export type ModelRules = {
  set: boolean;
  rules: ModelRule[];
  errors: string[];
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
  return res;
}

async function readReply(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    throw new Error(UNREADABLE);
  }
}

function isRule(value: unknown): value is ModelRule {
  if (!isRecord(value)) return false;
  const laneOk = value.lane === 'research' || value.lane === 'build' || value.lane === 'any';
  const maxOk =
    value.maxPence === null || (typeof value.maxPence === 'number' && Number.isFinite(value.maxPence));
  return laneOk && maxOk && typeof value.model === 'string';
}

export async function getRules(fetchFn: FetchLike = fetch): Promise<ModelRules> {
  const res = await send(fetchFn, '/api/rules', 'GET');
  const data = await readReply(res);
  if (
    !isRecord(data) ||
    typeof data.set !== 'boolean' ||
    !Array.isArray(data.rules) ||
    !data.rules.every(isRule) ||
    !Array.isArray(data.errors) ||
    !data.errors.every((e): e is string => typeof e === 'string')
  ) {
    throw new Error(UNREADABLE);
  }
  return { set: data.set, rules: data.rules, errors: data.errors };
}
