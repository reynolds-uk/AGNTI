import type { GivenNote } from './job-notes-model.ts';
import { signedOut } from './signed-out.ts';
import { recordChanged } from './record-changed.ts';
import { plainReason, statusReason } from './went-wrong.ts';

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export type StartJobBody = {
  title: string;
  lane: string;
  ask: string;
  budgetPence: number;
  // A research job is given notes from the record by number, once the person has said they are public.
  items?: number[];
  itemsPublic?: true;
};

export type ApprovalAnswer = 'approve' | 'decline';
export type ApprovalState = 'waiting' | 'approved' | 'declined' | 'expired';
export type ApprovalHow = 'session' | 'passkey';

// One approval row as the server sends it on a job's detail.
export type JobApproval = {
  id: string;
  jobId: string;
  kind: 'spend';
  amountPence: number;
  reason: string;
  state: ApprovalState;
  createdAt: string;
  expiresAt: string;
  answeredAt: string | null;
  answeredHow: ApprovalHow | null;
};

// GET /api/approvals adds the job's title. It lists waiting approvals only; the
// screen ignores the kind, state, answeredAt and answeredHow the server also sends.
export type Approval = {
  id: string;
  jobId: string;
  jobTitle: string;
  amountPence: number;
  reason: string;
  createdAt: string;
  expiresAt: string;
};

export type StartedJob = {
  job: Record<string, unknown>;
  approvalId: string | null;
};

export type JobDetail = {
  // The server also sends projectId and ask; the screen does not read them.
  job: {
    id: string;
    title: string;
    lane: string;
    status: string;
    model: string | null;
    budgetPence: number;
    spentPence: number;
    lastStep: string | null;
    verdict: string | null;
    createdAt: string;
    startedAt: string | null;
    endedAt: string | null;
  };
  approvals: JobApproval[];
  steps?: { at: string; line: string }[];
  // Only a job that was given notes has these two: what it was given, and the item its answer was kept as.
  given?: GivenNote[];
  /** The job reads the web. */
  web?: boolean;
  answerItemId?: number | null;
  /** What a failed job wrote: it did not pass its check and is in no record. */
  unpassed?: string | null;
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

function isApproval(value: unknown): value is Approval {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.jobId === 'string' &&
    typeof value.jobTitle === 'string' &&
    typeof value.amountPence === 'number' &&
    typeof value.reason === 'string' &&
    typeof value.createdAt === 'string' &&
    typeof value.expiresAt === 'string'
  );
}

export async function startJob(
  body: StartJobBody,
  fetchFn: FetchLike = fetch,
): Promise<StartedJob> {
  const res = await send(fetchFn, '/api/jobs', 'POST', body);
  const data = await readReply(res);
  if (
    !isRecord(data) ||
    !isRecord(data.job) ||
    (data.approvalId !== null && typeof data.approvalId !== 'string')
  ) {
    throw new Error(UNREADABLE);
  }
  return { job: data.job, approvalId: data.approvalId };
}

export async function listApprovals(fetchFn: FetchLike = fetch): Promise<Approval[]> {
  const res = await send(fetchFn, '/api/approvals', 'GET');
  const data = await readReply(res);
  if (!isRecord(data) || !Array.isArray(data.approvals) || !data.approvals.every(isApproval)) {
    throw new Error(UNREADABLE);
  }
  return data.approvals;
}

export async function answerApproval(
  id: string,
  answer: ApprovalAnswer,
  fetchFn: FetchLike = fetch,
): Promise<void> {
  await send(fetchFn, `/api/approvals/${encodeURIComponent(id)}`, 'POST', { answer });
}

export async function stopJob(id: string, fetchFn: FetchLike = fetch): Promise<void> {
  await send(fetchFn, `/api/jobs/${encodeURIComponent(id)}/stop`, 'POST');
}

export async function redirectJob(
  id: string,
  instruction: string,
  fetchFn: FetchLike = fetch,
): Promise<void> {
  await send(fetchFn, `/api/jobs/${encodeURIComponent(id)}/redirect`, 'POST', { instruction });
}

export async function getJob(id: string, fetchFn: FetchLike = fetch): Promise<JobDetail> {
  const res = await send(fetchFn, `/api/jobs/${encodeURIComponent(id)}`, 'GET');
  const data = await readReply(res);
  return data as JobDetail;
}
