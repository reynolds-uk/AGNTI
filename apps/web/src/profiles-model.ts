import { profileLine } from '../../../packages/shared/src/worker-profile.ts';
import type { WorkerProfile } from '../../../packages/shared/src/worker-profile.ts';

export type WorkerRow = {
  key: string;
  title: string;
  line: string;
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

function rowFromProfile(p: WorkerProfile): WorkerRow {
  const parts = profileLine(p).split(' · ');
  const rest = parts.slice(2).join(' · ');
  const minutes = Math.round(p.timeLimitSeconds / 60);
  return {
    key: p.id,
    title: p.role,
    line: `${rest} · ${minutes} min`,
  };
}

export function workerRows(r: WorkersReply): WorkerRows {
  const research = r.profiles
    .filter((p) => p.lane === 'research')
    .sort((a, b) => a.role.localeCompare(b.role))
    .map(rowFromProfile);
  const build = r.profiles
    .filter((p) => p.lane === 'build')
    .sort((a, b) => a.role.localeCompare(b.role))
    .map(rowFromProfile);
  const problems = r.errors.map((e) => `Not loaded: ${e}`);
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
  if (!input.online) {
    return {
      kind: 'offline',
      title: WORKERS_OFFLINE_TITLE,
      body: WORKERS_OFFLINE_BODY,
      why: WORKERS_OFFLINE_WHY,
    };
  }
  if (input.error !== null) {
    return {
      kind: 'error',
      title: WORKERS_ERROR_TITLE,
      reason: input.error.trim() === '' ? WORKERS_ERROR_REASON : input.error,
    };
  }
  if (input.loading || input.reply === null) {
    return { kind: 'loading', label: WORKERS_LOADING_LABEL };
  }
  const rows = workerRows(input.reply);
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
