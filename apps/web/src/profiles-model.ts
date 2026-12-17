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
