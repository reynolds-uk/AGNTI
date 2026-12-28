import { money } from './dates.ts';
import type { ModelRule, ModelRules } from './rules-api.ts';

function ruleLine(rule: ModelRule): string {
  if (rule.lane === 'research') {
    const under = rule.maxPence !== null ? ` under ${money(rule.maxPence)}` : '';
    return `Research jobs${under} use ${rule.model}`;
  }
  if (rule.lane === 'build') {
    return `Build jobs use ${rule.model}`;
  }
  return `Any job uses ${rule.model}`;
}

export function rulesLines(r: ModelRules): string[] {
  if (r.errors.length > 0) {
    return ['The rules file has a problem, so no rules are in use:', ...r.errors];
  }
  if (!r.set) {
    return ['No model rules: each job uses the first allowed model.'];
  }
  const lines = r.rules.map(ruleLine);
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
  | { kind: 'one'; lines: string[] }
  | { kind: 'many'; lines: string[] };

function problemReason(errors: string[]): string {
  const detail = errors.join(' ').trim();
  if (detail === '') return RULES_PROBLEM_REASON;
  const reason = `${RULES_PROBLEM_REASON.slice(0, -1)}: ${detail}`;
  return /[.!?]$/.test(reason) ? reason : `${reason}.`;
}

/** Which designed state the model rules section is in for any input. Offline wins over all else. */
export function rulesSurface(input: RulesSurfaceInput): RulesSurfaceState {
  if (!input.online) {
    return {
      kind: 'offline',
      title: RULES_OFFLINE_TITLE,
      body: RULES_OFFLINE_BODY,
      why: RULES_OFFLINE_WHY,
    };
  }
  if (input.error !== null) {
    return {
      kind: 'error',
      title: RULES_ERROR_TITLE,
      reason: input.error.trim() === '' ? RULES_ERROR_REASON : input.error,
    };
  }
  if (input.loading || input.rules === null) {
    return { kind: 'loading', label: RULES_LOADING_LABEL };
  }
  if (input.rules.errors.length > 0) {
    return { kind: 'error', title: RULES_PROBLEM_TITLE, reason: problemReason(input.rules.errors) };
  }
  if (!input.rules.set) {
    return { kind: 'empty', title: RULES_EMPTY_TITLE, body: RULES_EMPTY_BODY };
  }
  const lines = rulesLines(input.rules);
  return lines.length === 1 ? { kind: 'one', lines } : { kind: 'many', lines };
}

/** What the live region says when the model rules section changes state. */
export function rulesAnnouncement(state: RulesSurfaceState): string {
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
