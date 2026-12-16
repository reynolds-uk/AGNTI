// Checks a build job's spec with plain software.
// Pure: no imports, so it can run anywhere.

export interface BuildSpec {
  specVersion: 1;
  jobId: string;
  title: string;
  goal: string;
  mayTouch: string[];
  frozenTests: string[];
  doneWhen: string[];
  timeLimitSeconds: number;
  budgetMinor: number;
}

const ALLOWED_KEYS = [
  "specVersion",
  "jobId",
  "title",
  "goal",
  "mayTouch",
  "frozenTests",
  "doneWhen",
  "timeLimitSeconds",
  "budgetMinor",
] as const;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function hasKey(x: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(x, key);
}

function checkPath(value: unknown, label: string, errors: string[]): string | null {
  if (typeof value !== "string") {
    errors.push(`${label} must be text`);
    return null;
  }
  if (value.length === 0) {
    errors.push(`${label} is empty`);
  }
  if (value.length > 200) {
    errors.push(`${label} is longer than 200 characters`);
  }
  if (value.startsWith("/")) {
    errors.push(`${label} must be relative, not start with /`);
  }
  if (value.includes("\\")) {
    errors.push(`${label} must use / and contain no \\`);
  }
  if (value.includes("*")) {
    errors.push(`${label} must not contain *`);
  }
  if (value.split("/").includes("..")) {
    errors.push(`${label} must not contain a .. part`);
  }
  return value;
}

function checkPathList(
  value: unknown,
  field: string,
  min: number,
  max: number,
  errors: string[],
): string[] {
  if (!Array.isArray(value)) {
    errors.push(`${field} must be a list of paths`);
    return [];
  }
  if (value.length < min || value.length > max) {
    errors.push(`${field} must have between ${min} and ${max} paths`);
  }
  const paths: string[] = [];
  for (let i = 0; i < value.length; i++) {
    const path = checkPath(value[i], `${field}[${i}]`, errors);
    if (path !== null) paths.push(path);
  }
  return paths;
}

function checkCommandList(value: unknown, errors: string[]): void {
  if (!Array.isArray(value)) {
    errors.push("doneWhen must be a list of commands");
    return;
  }
  if (value.length < 1 || value.length > 20) {
    errors.push("doneWhen must have between 1 and 20 commands");
  }
  for (let i = 0; i < value.length; i++) {
    const command = value[i];
    if (typeof command !== "string") {
      errors.push(`doneWhen[${i}] must be text`);
      continue;
    }
    if (command.length < 1 || command.length > 500) {
      errors.push(`doneWhen[${i}] must be 1 to 500 characters`);
    }
    if (/[\r\n]/.test(command)) {
      errors.push(`doneWhen[${i}] must not contain a newline`);
    }
  }
}

export function checkBuildSpec(x: unknown): { ok: true; spec: BuildSpec } | { ok: false; errors: string[] } {
  if (!isRecord(x)) {
    return { ok: false, errors: ["the build spec must be an object"] };
  }

  const errors: string[] = [];
  const allowed = new Set<string>(ALLOWED_KEYS);

  for (const key of Object.keys(x)) {
    if (!allowed.has(key)) errors.push(`unexpected key: ${key}`);
  }
  for (const key of ALLOWED_KEYS) {
    if (!hasKey(x, key)) errors.push(`missing ${key}`);
  }

  if (hasKey(x, "specVersion") && x.specVersion !== 1) {
    errors.push("specVersion must be 1");
  }

  if (hasKey(x, "jobId")) {
    if (typeof x.jobId !== "string") {
      errors.push("jobId must be text");
    } else if (!/^[a-z0-9-]{3,64}$/.test(x.jobId)) {
      errors.push("jobId must be 3 to 64 lower-case letters, digits or dashes");
    }
  }

  if (hasKey(x, "title")) {
    if (typeof x.title !== "string") {
      errors.push("title must be text");
    } else if (x.title.length < 1 || x.title.length > 120) {
      errors.push("title must be 1 to 120 characters");
    }
  }

  if (hasKey(x, "goal")) {
    if (typeof x.goal !== "string") {
      errors.push("goal must be text");
    } else if (x.goal.length < 1 || x.goal.length > 4000) {
      errors.push("goal must be 1 to 4000 characters");
    }
  }

  const mayTouch = hasKey(x, "mayTouch") ? checkPathList(x.mayTouch, "mayTouch", 1, 50, errors) : [];
  const frozenTests = hasKey(x, "frozenTests")
    ? checkPathList(x.frozenTests, "frozenTests", 0, 50, errors)
    : [];

  const frozenSet = new Set(frozenTests);
  const reportedOverlap = new Set<string>();
  for (const path of mayTouch) {
    if (frozenSet.has(path) && !reportedOverlap.has(path)) {
      reportedOverlap.add(path);
      errors.push(`a frozen test cannot also be in May touch: ${path}`);
    }
  }

  if (hasKey(x, "doneWhen")) {
    checkCommandList(x.doneWhen, errors);
  }

  if (hasKey(x, "timeLimitSeconds")) {
    const v = x.timeLimitSeconds;
    if (typeof v !== "number" || !Number.isInteger(v) || v < 60 || v > 7200) {
      errors.push("timeLimitSeconds must be a whole number from 60 to 7200");
    }
  }

  if (hasKey(x, "budgetMinor")) {
    const v = x.budgetMinor;
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 100000) {
      errors.push("budgetMinor must be a whole number from 0 to 100000");
    }
  }

  return errors.length === 0 ? { ok: true, spec: x as unknown as BuildSpec } : { ok: false, errors };
}
