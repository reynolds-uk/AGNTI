export interface BriefInput {
  now: string;
  approvals: { jobTitle: string; amountPence: number; expiresAt: string }[];
  jobs: { title: string; status: string; endedAt: string | null; verdict: string | null }[];
  commitments: { text: string; due: string | null }[];
  scheduled?: { title: string; status: string }[];
}

export interface Brief {
  headline: string;
  sections: { title: string; lines: string[] }[];
}

const londonDateFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const londonTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function londonDate(ms: number): string {
  const parts = londonDateFormatter.formatToParts(new Date(ms));
  let year = '';
  let month = '';
  let day = '';
  for (const part of parts) {
    if (part.type === 'year') year = part.value;
    else if (part.type === 'month') month = part.value;
    else if (part.type === 'day') day = part.value;
  }
  return `${year}-${month}-${day}`;
}

function londonTime(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  const parts = londonTimeFormatter.formatToParts(new Date(ms));
  let hour = '';
  let minute = '';
  for (const part of parts) {
    if (part.type === 'hour') hour = part.value;
    else if (part.type === 'minute') minute = part.value;
  }
  return `${hour}:${minute}`;
}

function dueDate(due: string): string | null {
  const trimmed = due.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) return null;
  return londonDate(ms);
}

function formatPence(pence: number): string {
  const sign = pence < 0 ? '-' : '';
  const absolute = Math.abs(Math.trunc(pence));
  const pounds = Math.floor(absolute / 100);
  const remainder = absolute % 100;
  return `${sign}£${pounds}.${String(remainder).padStart(2, '0')}`;
}

function statusWords(status: string): string {
  const value = (status ?? '').trim();
  const lower = value.toLowerCase();
  if (lower === 'passed' || lower === 'pass' || lower === 'succeeded' || lower === 'success') {
    return 'passed';
  }
  if (lower === 'failed' || lower === 'fail' || lower === 'failure') {
    return 'failed';
  }
  return value;
}

function jobLine(job: BriefInput['jobs'][number]): string {
  const status = (job.status ?? '').trim().toLowerCase();
  const verdict = (job.verdict ?? '').trim();
  const lowerVerdict = verdict.toLowerCase();

  const verdictPassed =
    lowerVerdict === 'passed' ||
    lowerVerdict.startsWith('passed;') ||
    lowerVerdict.startsWith('passed:') ||
    lowerVerdict.startsWith('passed ');

  const statusPassed =
    status === 'passed' ||
    status === 'pass' ||
    status === 'succeeded' ||
    status === 'success';

  const statusUndecided =
    status === '' ||
    status === 'done' ||
    status === 'completed' ||
    status === 'finished';

  if (statusPassed || (statusUndecided && verdictPassed)) {
    return `${job.title}: passed`;
  }

  let reason = verdict ? verdict.split('; ')[0].trim() : '';
  if (/^failed(?:\s*[:\-]\s*)/i.test(reason)) {
    reason = reason.replace(/^failed(?:\s*[:\-]\s*)/i, '').trim();
  }
  return reason ? `${job.title}: failed, ${reason}` : `${job.title}: failed`;
}

export function morningBrief(i: BriefInput): Brief {
  const sections: { title: string; lines: string[] }[] = [];

  const approvalLines = i.approvals.map(
    (approval) =>
      `${formatPence(approval.amountPence)} for ${approval.jobTitle}, by ${londonTime(approval.expiresAt)}`,
  );
  if (approvalLines.length > 0) {
    sections.push({ title: 'Needs your yes', lines: approvalLines });
  }

  const nowMs = Date.parse(i.now);
  const cutoff = nowMs - 24 * 60 * 60 * 1000;
  const finishedLines: string[] = [];
  for (const job of i.jobs) {
    if (!job.endedAt) continue;
    const endedMs = Date.parse(job.endedAt);
    if (Number.isNaN(endedMs)) continue;
    if (endedMs < cutoff || endedMs > nowMs) continue;
    finishedLines.push(jobLine(job));
  }
  if (finishedLines.length > 0) {
    sections.push({ title: 'Finished since yesterday', lines: finishedLines });
  }

  const scheduled = i.scheduled ?? [];
  if (scheduled.length > 0) {
    sections.push({
      title: 'Ran by schedule',
      lines: scheduled.map((run) => `${run.title}: ${statusWords(run.status)}`),
    });
  }

  const today = londonDate(nowMs);
  const dueLines: string[] = [];
  const overdueLines: string[] = [];
  for (const commitment of i.commitments) {
    if (!commitment.due) continue;
    const date = dueDate(commitment.due);
    if (!date) continue;
    if (date === today) dueLines.push(commitment.text);
    else if (date < today) overdueLines.push(commitment.text);
  }
  if (dueLines.length > 0) {
    sections.push({ title: 'Due today', lines: dueLines });
  }
  if (overdueLines.length > 0) {
    sections.push({ title: 'Overdue', lines: overdueLines });
  }

  const count = i.approvals.length + dueLines.length + overdueLines.length;
  let headline: string;
  if (count === 0) {
    headline = 'Nothing needs you this morning.';
  } else if (count === 1) {
    headline = '1 thing needs you this morning.';
  } else {
    headline = `${count} things need you this morning.`;
  }

  return { headline, sections };
}
