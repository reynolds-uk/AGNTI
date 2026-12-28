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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function own(record: Record<string, unknown>, key: string): unknown {
  try {
    return Object.hasOwn(record, key) ? record[key] : undefined;
  } catch {
    return undefined;
  }
}

function quietBrief(): Brief {
  return { headline: 'Nothing needs you this morning.', sections: [] };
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
  if (!Number.isFinite(ms)) return '';
  const when = new Date(ms);
  if (Number.isNaN(when.getTime())) return '';
  const parts = londonDateFormatter.formatToParts(when);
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
  if (!Number.isFinite(ms)) return iso;
  const when = new Date(ms);
  if (Number.isNaN(when.getTime())) return iso;
  const parts = londonTimeFormatter.formatToParts(when);
  let hour = '';
  let minute = '';
  for (const part of parts) {
    if (part.type === 'hour') hour = part.value;
    else if (part.type === 'minute') minute = part.value;
  }
  return `${hour}:${minute}`;
}

function dueDate(due: unknown): string | null {
  if (typeof due !== 'string') return null;
  const trimmed = due.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const ms = Date.parse(`${trimmed}T00:00:00Z`);
    if (!Number.isFinite(ms)) return null;
    const date = new Date(ms);
    if (Number.isNaN(date.getTime())) return null;
    return date.toISOString().slice(0, 10) === trimmed ? trimmed : null;
  }
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return null;
  return londonDate(ms) || null;
}

function formatPence(pence: unknown): string | null {
  if (typeof pence !== 'number' || !Number.isFinite(pence)) return null;
  const sign = pence < 0 ? '-' : '';
  const absolute = Math.abs(Math.trunc(pence));
  const pounds = Math.floor(absolute / 100);
  const remainder = absolute % 100;
  return `${sign}£${pounds}.${String(remainder).padStart(2, '0')}`;
}

function statusWords(status: unknown): string {
  const value = (typeof status === 'string' ? status : '').trim();
  const lower = value.toLowerCase();
  if (lower === 'passed' || lower === 'pass' || lower === 'succeeded' || lower === 'success') {
    return 'passed';
  }
  if (lower === 'failed' || lower === 'fail' || lower === 'failure') {
    return 'failed';
  }
  return value;
}

function jobLine(title: string, statusText: string, verdictText: string): string {
  const status = statusText.trim().toLowerCase();
  const verdict = verdictText.trim();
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
    return `${title}: passed`;
  }

  let reason = verdict ? verdict.split('; ')[0].trim() : '';
  if (/^failed(?:\s*[:\-]\s*)/i.test(reason)) {
    reason = reason.replace(/^failed(?:\s*[:\-]\s*)/i, '').trim();
  }
  // A job the owner refused or stopped did not fail: Work calls it stopped, and so does the brief.
  const word = status === 'stopped' ? 'stopped' : 'failed';
  reason = reason.replace(/^Not approved/, 'not approved');
  return reason ? `${title}: ${word}, ${reason}` : `${title}: ${word}`;
}

export function morningBrief(i: BriefInput): Brief {
  if (!isRecord(i)) return quietBrief();
  const input = i as unknown as Record<string, unknown>;
  const sections: { title: string; lines: string[] }[] = [];

  const approvalLines: string[] = [];
  for (const entry of asArray(own(input, 'approvals'))) {
    if (!isRecord(entry)) continue;
    const jobTitle = asString(own(entry, 'jobTitle'));
    const expiresAt = asString(own(entry, 'expiresAt'));
    const amount = formatPence(own(entry, 'amountPence'));
    if (jobTitle === null || expiresAt === null || amount === null) continue;
    approvalLines.push(
      `${amount} for ${jobTitle}, by ${londonTime(expiresAt)}`,
    );
  }
  if (approvalLines.length > 0) {
    sections.push({ title: 'Needs your yes', lines: approvalLines });
  }

  const nowText = asString(own(input, 'now'));
  const nowMs = nowText === null ? Number.NaN : Date.parse(nowText);
  const nowValid = Number.isFinite(nowMs);
  const cutoff = nowValid ? nowMs - 24 * 60 * 60 * 1000 : Number.NaN;
  const finishedLines: string[] = [];
  if (nowValid) {
    for (const entry of asArray(own(input, 'jobs'))) {
      if (!isRecord(entry)) continue;
      const title = asString(own(entry, 'title'));
      const endedAt = asString(own(entry, 'endedAt'));
      const status = asString(own(entry, 'status'));
      if (title === null || endedAt === null || endedAt === '' || status === null) continue;
      const endedMs = Date.parse(endedAt);
      if (!Number.isFinite(endedMs)) continue;
      if (endedMs < cutoff || endedMs > nowMs) continue;
      const verdict = asString(own(entry, 'verdict')) ?? '';
      finishedLines.push(jobLine(title, status, verdict));
    }
  }
  if (finishedLines.length > 0) {
    sections.push({ title: 'Finished since yesterday', lines: finishedLines });
  }

  const scheduledLines: string[] = [];
  for (const entry of asArray(own(input, 'scheduled'))) {
    if (!isRecord(entry)) continue;
    const title = asString(own(entry, 'title'));
    const status = asString(own(entry, 'status'));
    if (title === null || status === null) continue;
    scheduledLines.push(`${title}: ${statusWords(status)}`);
  }
  if (scheduledLines.length > 0) {
    sections.push({ title: 'Ran by schedule', lines: scheduledLines });
  }

  const today = nowValid ? londonDate(nowMs) : '';
  const dueLines: string[] = [];
  const overdueLines: string[] = [];
  if (today !== '') {
    for (const entry of asArray(own(input, 'commitments'))) {
      if (!isRecord(entry)) continue;
      const text = asString(own(entry, 'text'));
      const due = asString(own(entry, 'due'));
      if (text === null || due === null || due === '') continue;
      const date = dueDate(due);
      if (!date) continue;
      if (date === today) dueLines.push(text);
      else if (date < today) overdueLines.push(text);
    }
  }
  if (dueLines.length > 0) {
    sections.push({ title: 'Due today', lines: dueLines });
  }
  if (overdueLines.length > 0) {
    sections.push({ title: 'Overdue', lines: overdueLines });
  }

  const count = approvalLines.length + dueLines.length + overdueLines.length;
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

/** A model that can write the brief's headline from the plain facts. It never sees confidential items. */
export interface BriefModelContext {
  now: string;
}

export type BriefModel = (
  brief: Brief,
  context: BriefModelContext,
) => unknown | Promise<unknown>;

export interface BriefWithModel {
  brief: Brief;
  usedModel: boolean;
}

function cleanHeadline(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const oneLine = value
    .replace(/<[^>]*>/g, " ")
    .replace(/[*_`#]+/g, "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (oneLine === "") return null;
  return oneLine.length > 300 ? `${oneLine.slice(0, 297)}...` : oneLine;
}

function headlineFromReply(reply: unknown): string | null {
  if (typeof reply === "string") return cleanHeadline(reply);
  if (!isRecord(reply)) return null;
  const headline = own(reply, "headline");
  return typeof headline === "string" ? cleanHeadline(headline) : null;
}

/**
 * Uses a model to write the brief's headline from the facts built from the record.
 * When the model fails, is unreachable or gives nothing usable, the brief is still
 * returned from the record alone and its headline says it was written without the model.
 */
export async function briefWithModel(
  base: Brief,
  model?: BriefModel | null,
  context: BriefModelContext = { now: "" },
): Promise<BriefWithModel> {
  const safeBase: Brief =
    isRecord(base) &&
    typeof own(base, "headline") === "string" &&
    Array.isArray(own(base, "sections"))
      ? base
      : quietBrief();

  if (typeof model !== "function") {
    return { brief: safeBase, usedModel: false };
  }

  try {
    const reply = await model(safeBase, context);
    const headline = headlineFromReply(reply);
    if (headline !== null) {
      return { brief: { ...safeBase, headline }, usedModel: true };
    }
  } catch {
    // The brief still arrives when the model cannot be reached.
  }

  return {
    brief: {
      ...safeBase,
      headline: `${safeBase.headline} Written without the model.`,
    },
    usedModel: false,
  };
}
