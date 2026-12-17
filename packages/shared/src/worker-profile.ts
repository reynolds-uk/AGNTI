export interface WorkerProfile {
  profileVersion: 1;
  id: string;
  role: string;
  lane: "research" | "build";
  adapter: string;
  model: string | null;
  budgetPence: number;
  timeLimitSeconds: number;
  mayAskFor: ("more-time" | "more-budget" | "a-decision")[];
}

const allowedKeys: readonly string[] = [
  "profileVersion",
  "id",
  "role",
  "lane",
  "adapter",
  "model",
  "budgetPence",
  "timeLimitSeconds",
  "mayAskFor",
];

const askChoices: readonly string[] = [
  "more-time",
  "more-budget",
  "a-decision",
];

const idPattern = /^[a-z0-9-]{3,40}$/;
const adapterPattern = /^[a-z0-9-]{1,40}$/;
const modelPattern = /^[A-Za-z0-9._:/-]{1,80}$/;
const lineBreakPattern = /[\r\n\u2028\u2029]/;

function hasKey(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

export function checkProfile(
  x: unknown,
): { ok: true; profile: WorkerProfile } | { ok: false; errors: string[] } {
  if (typeof x !== "object" || x === null || Array.isArray(x)) {
    return { ok: false, errors: ["profile must be an object"] };
  }

  const obj = x as Record<string, unknown>;
  const errors: string[] = [];

  if (!hasKey(obj, "profileVersion")) {
    errors.push("profileVersion is required");
  } else if (obj.profileVersion !== 1) {
    errors.push("profileVersion must be 1");
  }

  if (!hasKey(obj, "id")) {
    errors.push("id is required");
  } else if (
    typeof obj.id !== "string" ||
    !idPattern.test(obj.id)
  ) {
    errors.push("id must be 3 to 40 lower-case letters, digits and dashes");
  }

  if (!hasKey(obj, "role")) {
    errors.push("role is required");
  } else if (
    typeof obj.role !== "string" ||
    obj.role.length < 1 ||
    obj.role.length > 40 ||
    lineBreakPattern.test(obj.role)
  ) {
    errors.push("role must be 1 to 40 characters on one line");
  }

  if (!hasKey(obj, "lane")) {
    errors.push("lane is required");
  } else if (obj.lane !== "research" && obj.lane !== "build") {
    errors.push("lane must be research or build");
  }

  if (!hasKey(obj, "adapter")) {
    errors.push("adapter is required");
  } else if (
    typeof obj.adapter !== "string" ||
    !adapterPattern.test(obj.adapter)
  ) {
    errors.push(
      "adapter must be 1 to 40 lower-case letters, digits and dashes",
    );
  }

  if (!hasKey(obj, "model")) {
    errors.push("model is required");
  } else if (
    obj.model !== null &&
    (typeof obj.model !== "string" || !modelPattern.test(obj.model))
  ) {
    errors.push(
      "model must be null or 1 to 80 letters, digits and . _ : / -",
    );
  }

  if (!hasKey(obj, "budgetPence")) {
    errors.push("budgetPence is required");
  } else if (
    typeof obj.budgetPence !== "number" ||
    !Number.isInteger(obj.budgetPence) ||
    obj.budgetPence < 0 ||
    obj.budgetPence > 5000
  ) {
    errors.push("budgetPence must be a whole number from 0 to 5000");
  }

  if (!hasKey(obj, "timeLimitSeconds")) {
    errors.push("timeLimitSeconds is required");
  } else if (
    typeof obj.timeLimitSeconds !== "number" ||
    !Number.isInteger(obj.timeLimitSeconds) ||
    obj.timeLimitSeconds < 60 ||
    obj.timeLimitSeconds > 7200
  ) {
    errors.push("timeLimitSeconds must be a whole number from 60 to 7200");
  }

  if (!hasKey(obj, "mayAskFor")) {
    errors.push("mayAskFor is required");
  } else if (!Array.isArray(obj.mayAskFor)) {
    errors.push("mayAskFor must be a list");
  } else {
    const seen = new Set<string>();
    const repeated = new Set<string>();
    for (const item of obj.mayAskFor) {
      if (typeof item !== "string" || !askChoices.includes(item)) {
        errors.push(`mayAskFor contains an unknown request: ${String(item)}`);
        continue;
      }
      if (seen.has(item)) {
        repeated.add(item);
      }
      seen.add(item);
    }
    for (const item of repeated) {
      errors.push(`mayAskFor repeats: ${item}`);
    }
  }

  for (const key of Object.keys(obj)) {
    if (!allowedKeys.includes(key)) {
      errors.push(`unexpected key: ${key}`);
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, profile: x as WorkerProfile };
}

export function profileLine(p: WorkerProfile): string {
  const model = p.model === null ? "model by rule" : p.model;
  const pounds = (p.budgetPence / 100).toFixed(2);
  return `${p.role} · ${p.lane} · ${model} · up to £${pounds}`;
}
