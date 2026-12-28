export interface Rule {
  lane: "research" | "build" | "any";
  maxPence: number | null;
  model: string;
}

const sentence =
  /^(research|build|any)\s+jobs\s+(?:under\s+£(\d+(?:\.\d{2})?)\s+)?use\s+([A-Za-z0-9._:/-]{1,80})$/i;

/** The amount in pence, or null when it is too large to count exactly. */
function toPence(amount: string): number | null {
  const [whole, fraction = ""] = amount.split(".");
  const pence = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(pence) ? pence : null;
}

export function parseRules(
  text: string,
): { ok: true; rules: Rule[] } | { ok: false; errors: string[] } {
  const rules: Rule[] = [];
  const errors: string[] = [];
  const lines = text.split(/\r?\n/);

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].trim();
    if (line === "" || line.startsWith("#")) continue;

    const withoutStop = line.endsWith(".") ? line.slice(0, -1) : line;
    const match = sentence.exec(withoutStop);

    if (!match) {
      errors.push(
        `line ${index + 1}: ${line} is not a rule I understand.`,
      );
      continue;
    }

    const lane = match[1].toLowerCase() as Rule["lane"];
    const maxPence = match[2] === undefined ? null : toPence(match[2]);
    // T99-05: null means no cap at all, so an amount that cannot be counted never becomes one.
    if (match[2] !== undefined && maxPence === null) {
      errors.push(`line ${index + 1}: the amount is too large to use as a limit.`);
      continue;
    }
    rules.push({ lane, maxPence, model: match[3] });
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, rules };
}

export function modelFor(
  rules: Rule[],
  job: { lane: "research" | "build"; budgetPence: number },
): string | null {
  for (const rule of rules) {
    if (rule.lane !== "any" && rule.lane !== job.lane) continue;
    if (rule.maxPence !== null && job.budgetPence >= rule.maxPence) continue;
    return rule.model;
  }
  return null;
}
