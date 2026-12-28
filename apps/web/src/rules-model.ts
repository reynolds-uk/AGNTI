import { money } from './dates.ts';
import type { ModelRules } from './rules-api.ts';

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

function errorLines(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map(plainText).filter((line) => line.length > 0);
}

function hasErrors(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0;
}

function ruleLine(rule: unknown): string | null {
  if (!isRecord(rule)) return null;
  const model = plainText(own(rule, 'model'));
  const lane = own(rule, 'lane');
  if (lane === 'research') {
    const maxPence = own(rule, 'maxPence');
    const under =
      typeof maxPence === 'number' && Number.isFinite(maxPence)
        ? ` under ${money(maxPence)}`
        : '';
    return `Research jobs${under} use ${model}`;
  }
  if (lane === 'build') {
    return `Build jobs use ${model}`;
  }
  return `Any job uses ${model}`;
}

export function rulesLines(r: ModelRules): string[] {
  const value: unknown = r;
  const record: PlainRecord = isRecord(value) ? value : {};
  const rawErrors = own(record, 'errors');
  const errors = errorLines(rawErrors);
  if (hasErrors(rawErrors)) {
    return ['The rules file has a problem, so no rules are in use:', ...errors];
  }
  if (!own(record, 'set')) {
    return ['No model rules: each job uses the first allowed model.'];
  }
  const rawRules = own(record, 'rules');
  const lines = (Array.isArray(rawRules) ? rawRules : [])
    .map(ruleLine)
    .filter((line): line is string => line !== null);
  lines.push('Otherwise: the first allowed model.');
  return lines;
}

export const RULES_LOADING_LABEL = 'Loading model rules';
export const RULES_ERROR_TITLE = "Couldn't load the model rules";
export const RULES_ERROR_REASON = 'The model rules could not be loaded.';
export const RULES_PROBLEM_TITLE = "Couldn't use the model rules";
export const RULES_PROBLEM_REASON = 'The rules file has a problem, so no rules are in use.';
export const RULES_EMPTY_TITLE = 'No model rules: each job uses the first allowed model.';
export const RULES_EMPTY_BODY = 'Change the rules file on the Record machine to set them up.';
export const RULES_OFFLINE_TITLE = "You're offline";
export const RULES_OFFLINE_BODY = "Model rules can't be reloaded until you're back online.";
export const RULES_OFFLINE_WHY = "You're offline";
export const RULES_RETRY_LABEL = 'Try again';

export interface RulesSurfaceInput {
  online: boolean;
  loading: boolean;
  error: string | null;
  rules: ModelRules | null;
}

export type RulesSurfaceState =
  | { kind: 'offline'; title: string; body: string; why: string }
  | { kind: 'loading'; label: string }
  | { kind: 'error'; title: string; reason: string }
  | { kind: 'empty'; title: string; body: string }
  | { kind: 'one'; lines: string[]; rules: string[]; otherwise: string }
  | { kind: 'many'; lines: string[]; rules: string[]; otherwise: string };

function problemReason(errors: string[]): string {
  const detail = errors.join(' ').trim();
  if (detail === '') return RULES_PROBLEM_REASON;
  const reason = `${RULES_PROBLEM_REASON.slice(0, -1)}: ${detail}`;
  return /[.!?]$/.test(reason) ? reason : `${reason}.`;
}

/** Which designed state the model rules section is in for any input. Offline wins over all else. */
export function rulesSurface(input: RulesSurfaceInput): RulesSurfaceState {
  const value: unknown = input;
  if (!isRecord(value)) {
    return { kind: 'error', title: RULES_ERROR_TITLE, reason: RULES_ERROR_REASON };
  }
  if (!value.online) {
    return {
      kind: 'offline',
      title: RULES_OFFLINE_TITLE,
      body: RULES_OFFLINE_BODY,
      why: RULES_OFFLINE_WHY,
    };
  }
  if (value.error != null) {
    const reason =
      typeof value.error === 'string' && value.error.trim() !== ''
        ? value.error
        : RULES_ERROR_REASON;
    return {
      kind: 'error',
      title: RULES_ERROR_TITLE,
      reason,
    };
  }
  if (value.loading || value.rules == null) {
    return { kind: 'loading', label: RULES_LOADING_LABEL };
  }
  if (!isRecord(value.rules)) {
    return { kind: 'error', title: RULES_PROBLEM_TITLE, reason: RULES_PROBLEM_REASON };
  }
  const rawErrors = own(value.rules, 'errors');
  const errors = errorLines(rawErrors);
  if (hasErrors(rawErrors)) {
    return { kind: 'error', title: RULES_PROBLEM_TITLE, reason: problemReason(errors) };
  }
  if (!own(value.rules, 'set')) {
    return { kind: 'empty', title: RULES_EMPTY_TITLE, body: RULES_EMPTY_BODY };
  }
  const lines = rulesLines(value.rules as unknown as ModelRules);
  const otherwise = lines.length > 0 ? lines[lines.length - 1] : 'Otherwise: the first allowed model.';
  const rules = lines.slice(0, -1);
  return lines.length === 1
    ? { kind: 'one', lines, rules, otherwise }
    : { kind: 'many', lines, rules, otherwise };
}

/** What the live region says when the model rules section changes state. */
export function rulesAnnouncement(state: RulesSurfaceState): string {
  if (!state || typeof state !== 'object') return '';
  switch (state.kind) {
    case 'loading':
      return state.label;
    case 'offline':
      return "You're offline.";
    case 'empty':
    case 'one':
    case 'many':
      return 'Model rules loaded.';
    case 'error':
      return '';
  }
}
