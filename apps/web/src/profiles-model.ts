import type { WorkerProfile } from '../../../packages/shared/src/worker-profile.ts';
import { money } from './dates.ts';

type PlainRecord = Record<string, unknown>;

function isRecord(value: unknown): value is PlainRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function own(record: PlainRecord, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}

function plainText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return String(value);
  return '';
}

function roleTitle(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value as unknown as string;
  return '';
}

function roleKey(p: PlainRecord): string {
  const role = own(p, 'role');
  if (typeof role === 'string') return role;
  if (typeof role === 'number' && Number.isFinite(role)) return String(role);
  return '';
}

export type WorkerRow = {
  key: string;
  title: string;
  line: string;
  detail: string;
};

export type WorkerRows = {
  research: WorkerRow[];
  build: WorkerRow[];
  problems: string[];
};

export type WorkersReply = {
  profiles: WorkerProfile[];
  errors: string[];
};

function rowFromProfile(p: PlainRecord): WorkerRow {
  const id = own(p, 'id');
  const key = typeof id === 'string' ? id : typeof id === 'number' && Number.isFinite(id) ? String(id) : '';
  const rawModel = own(p, 'model');
  const model =
    rawModel === null || rawModel === undefined
      ? 'model by rule'
      : typeof rawModel === 'string'
        ? rawModel
        : 'model by rule';
  const rawBudget = own(p, 'budgetPence');
  const budget = typeof rawBudget === 'number' && Number.isFinite(rawBudget) ? rawBudget : 0;
  const rawSeconds = own(p, 'timeLimitSeconds');
  const seconds = typeof rawSeconds === 'number' && Number.isFinite(rawSeconds) ? rawSeconds : 0;
  const minutes = Math.max(0, Math.round(seconds / 60));
  const pounds = money(budget);
  return {
    key,
    title: roleTitle(own(p, 'role')),
    line: `${model} · up to ${pounds} · ${minutes} min`,
    detail: `${model} · budget up to ${pounds} · time limit ${minutes} min`,
  };
}

export function workerRows(r: WorkersReply): WorkerRows {
  const reply: PlainRecord = isRecord(r) ? r : {};
  const rawProfiles = own(reply, 'profiles');
  const profiles = (Array.isArray(rawProfiles) ? rawProfiles : []).filter(isRecord);
  const research = profiles
    .filter((p) => own(p, 'lane') === 'research')
    .sort((a, b) => roleKey(a).localeCompare(roleKey(b)))
    .map(rowFromProfile);
  const build = profiles
    .filter((p) => own(p, 'lane') === 'build')
    .sort((a, b) => roleKey(a).localeCompare(roleKey(b)))
    .map(rowFromProfile);
  const rawErrors = own(reply, 'errors');
  const problems = (Array.isArray(rawErrors) ? rawErrors : []).map((e) => `Not loaded: ${plainText(e)}`);
  return { research, build, problems };
}

export const WORKERS_LOADING_LABEL = 'Loading workers';
export const WORKERS_ERROR_TITLE = "Couldn't load the workers";
export const WORKERS_ERROR_REASON = 'The workers could not be loaded.';
export const WORKERS_PROBLEM_TITLE = "Couldn't read some workers";
export const WORKERS_PROBLEM_REASON = 'A worker profile could not be read.';
export const WORKERS_EMPTY_TITLE = 'No workers set up.';
export const WORKERS_EMPTY_BODY =
  'Add worker profiles to the folder on the Record machine to set them up.';
export const WORKERS_OFFLINE_TITLE = "You're offline";
export const WORKERS_OFFLINE_BODY = "Workers can't be reloaded until you're back online.";
export const WORKERS_OFFLINE_WHY = "You're offline";
export const WORKERS_RETRY_LABEL = 'Try again';

export interface WorkersSurfaceInput {
  online: boolean;
  loading: boolean;
  error: string | null;
  reply: WorkersReply | null;
}

export type WorkersSurfaceState =
  | { kind: 'offline'; title: string; body: string; why: string }
  | { kind: 'loading'; label: string }
  | { kind: 'error'; title: string; reason: string }
  | { kind: 'empty'; title: string; body: string }
  | { kind: 'one'; research: WorkerRow[]; build: WorkerRow[]; problems: string[]; count: number }
  | { kind: 'many'; research: WorkerRow[]; build: WorkerRow[]; problems: string[]; count: number };

function problemsReason(problems: string[]): string {
  const detail = problems.filter((problem) => problem.trim().length > 0).join(' ').trim();
  return detail === '' ? WORKERS_PROBLEM_REASON : detail;
}

/** Which designed state the workers section is in for any input. Offline wins over all else. */
export function workersSurface(input: WorkersSurfaceInput): WorkersSurfaceState {
  const value: unknown = input;
  if (!isRecord(value)) {
    return {
      kind: 'error',
      title: WORKERS_ERROR_TITLE,
      reason: WORKERS_ERROR_REASON,
    };
  }
  if (!value.online) {
    return {
      kind: 'offline',
      title: WORKERS_OFFLINE_TITLE,
      body: WORKERS_OFFLINE_BODY,
      why: WORKERS_OFFLINE_WHY,
    };
  }
  if (value.error != null) {
    const reason =
      typeof value.error === 'string' && value.error.trim() !== ''
        ? value.error
        : WORKERS_ERROR_REASON;
    return {
      kind: 'error',
      title: WORKERS_ERROR_TITLE,
      reason,
    };
  }
  if (value.loading || value.reply == null) {
    return { kind: 'loading', label: WORKERS_LOADING_LABEL };
  }
  const rows = workerRows(value.reply as WorkersReply);
  const count = rows.research.length + rows.build.length;
  if (count === 0) {
    if (rows.problems.length > 0) {
      return { kind: 'error', title: WORKERS_PROBLEM_TITLE, reason: problemsReason(rows.problems) };
    }
    return { kind: 'empty', title: WORKERS_EMPTY_TITLE, body: WORKERS_EMPTY_BODY };
  }
  const view = {
    research: rows.research,
    build: rows.build,
    problems: rows.problems,
    count,
  };
  return count === 1 ? { kind: 'one', ...view } : { kind: 'many', ...view };
}

/** What the live region says when the workers section changes state. */
export function workersAnnouncement(state: WorkersSurfaceState): string {
  if (!state || typeof state !== 'object') return '';
  switch (state.kind) {
    case 'loading':
      return state.label;
    case 'offline':
      return "You're offline.";
    case 'empty':
    case 'one':
    case 'many':
      return 'Workers loaded.';
    case 'error':
      return '';
  }
}
