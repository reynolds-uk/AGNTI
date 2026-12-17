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
