// The New task sheet's form, the task file preview, and what the server refuses.

export const NEW_TASK_LABEL = "New task";
export const SENT_TO_INBOX_WORDS = "Sent to the factory inbox";
export const INBOX_UNSET_WORDS = "The factory inbox is not set up.";
export const TASK_MAX_PATHS = 30;
export const TASK_MAX_DONE_WHEN = 8;
export const TASK_MAX_CHARACTERS = 6000;
export const TASK_MAX_DONE_LOOKS_LIKE = 1000;

export interface FactoryTaskForm {
  title: string;
  goal: string;
  doneLooksLike: string;
  mayTouch: string;
  newPaths: string[];
  doneWhen: string;
}

export interface FactoryTaskBody {
  title: string;
  goal: string;
  doneLooksLike: string[];
  mayTouch: string[];
  doneWhen: string[];
}

export type FactoryTaskField = "title" | "goal" | "doneLooksLike" | "mayTouch" | "doneWhen";
export type FactoryTaskErrors = Partial<Record<FactoryTaskField | "form", string>>;

export const EMPTY_FACTORY_TASK_FORM: FactoryTaskForm = {
  title: "",
  goal: "",
  doneLooksLike: "",
  mayTouch: "",
  newPaths: [],
  doneWhen: "",
};

const PATH_CHARS = /^[A-Za-z0-9._*/-]+$/;
const SINGLE_LINE_CONTROL = /[\u0000-\u001f\u007f]/;
const TEXT_MARKUP = /\*\*|`/;
const DONE_WHEN_FORBIDDEN = /[;|&><$`\r\n]/;
const DONE_WHEN_PATH = /^[A-Za-z0-9._*/-]+$/;

const CLOSED_DIRS = [
  "apps/helper",
  "apps/gateway",
  "packages/isolation",
  "packages/engines",
  "apps/server/src/jobs",
  "apps/server/src/auth",
  "tools/checks",
];
const CLOSED_FILES = [
  "apps/server/src/http/sessions.ts",
  "package.json",
  "apps/web/src/ui.tsx",
];

export const DONE_WHEN_HELP =
  "A Done-when line must be node --test <paths>, node tools/<name>.mjs [flags], test -f <path> or grep -q <quoted words> <path>, without ; | & > < $ or a backtick.";

/** The non-empty trimmed lines of a textarea, one entry per line. */
export function parseTaskLines(text: string): string[] {
  if (typeof text !== "string") return [];
  return text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== "");
}

function normalizeCheckPath(path: string): string {
  const out: string[] = [];
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    out.push(part);
  }
  return out.join("/");
}

function isClosedPath(path: string): boolean {
  const normalized = normalizeCheckPath(path);
  for (const dir of CLOSED_DIRS) {
    if (normalized === dir || normalized.startsWith(`${dir}/`)) return true;
  }
  for (const file of CLOSED_FILES) {
    if (normalized === file) return true;
  }
  if (
    normalized === "packs" ||
    (normalized.startsWith("packs/") &&
      normalized !== "packs/sample" &&
      !normalized.startsWith("packs/sample/"))
  ) {
    return true;
  }
  const base = normalized.slice(normalized.lastIndexOf("/") + 1);
  return base === "overlays.tsx" || base === "tokens.css";
}

function checkPath(value: string): string | null {
  if (value.trim() === "") return "A path must not be empty.";
  if (value !== value.trim()) return "A path must not start or end with spaces.";
  if (value.startsWith("/") || /^[A-Za-z]:[\\/]/.test(value)) {
    return "A path must be relative, not absolute.";
  }
  if (value.includes("..")) return "A path must not contain ..";
  if (/[`\r\n]/.test(value)) return "A path must not contain a backtick or a newline.";
  if (!PATH_CHARS.test(value)) {
    return "A path may use only letters, digits, dots, dashes, underscores, slashes and stars.";
  }
  if (isClosedPath(value)) return "A path may not touch a closed place.";
  return null;
}

function validDoneWhenPath(path: string): boolean {
  if (path === "" || path.startsWith("/") || path.startsWith("-")) return false;
  if (!DONE_WHEN_PATH.test(path)) return false;
  return !path.split("/").includes("..");
}

function validDoneWhenLine(line: string): boolean {
  if (line === "" || DONE_WHEN_FORBIDDEN.test(line)) return false;

  const testPaths = /^node --test (.+)$/.exec(line);
  if (testPaths !== null) {
    const paths = testPaths[1].split(/\s+/).filter(Boolean);
    return paths.length > 0 && paths.every(validDoneWhenPath);
  }

  const tool = /^node (tools\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\.mjs)(?: (.+))?$/.exec(line);
  if (tool !== null) {
    const rest = tool[2];
    if (rest === undefined) return true;
    const flags = rest.split(/\s+/).filter(Boolean);
    return (
      flags.length > 0 &&
      flags.every(
        (flag) =>
          /^[A-Za-z0-9._/=-]+$/.test(flag) &&
          !flag.startsWith("/") &&
          !flag.split("/").includes(".."),
      )
    );
  }

  const oneFile = /^test -f (\S+)$/.exec(line);
  if (oneFile !== null) return validDoneWhenPath(oneFile[1]);

  const grep = /^grep -q (?:"([^"]*)"|'([^']*)') (\S+)$/.exec(line);
  if (grep !== null) {
    const words = grep[1] ?? grep[2] ?? "";
    if (words.trim() === "" || words.includes("\\")) return false;
    return validDoneWhenPath(grep[3]);
  }

  return false;
}

function characterCount(text: string): number {
  return Array.from(text).length;
}

function singleLine(value: string, label: string): string | null {
  const clean = value.trim();
  if (clean === "") return `${label} must not be empty.`;
  if (SINGLE_LINE_CONTROL.test(clean)) return `${label} must be one line of plain text.`;
  if (TEXT_MARKUP.test(clean)) {
    return `${label} must be plain words, without two stars together or a backtick.`;
  }
  return null;
}

function collectErrors(form: FactoryTaskForm): { errors: FactoryTaskErrors; body: FactoryTaskBody | null } {
  const errors: FactoryTaskErrors = {};
  const title = typeof form.title === "string" ? form.title.trim() : "";
  const goal = typeof form.goal === "string" ? form.goal.trim() : "";
  const doneLooksLike = parseTaskLines(form.doneLooksLike ?? "");
  const mayTouch = parseTaskLines(form.mayTouch ?? "");
  const doneWhen = parseTaskLines(form.doneWhen ?? "");

  const titleError = singleLine(title, "Title");
  if (titleError !== null) errors.title = titleError;
  const goalError = singleLine(goal, "Goal");
  if (goalError !== null) errors.goal = goalError;

  if (doneLooksLike.length < 1) {
    errors.doneLooksLike = "Done looks like must have at least 1 line.";
  } else if (doneLooksLike.length > TASK_MAX_DONE_LOOKS_LIKE) {
    errors.doneLooksLike = `Done looks like must have at most ${TASK_MAX_DONE_LOOKS_LIKE} lines.`;
  } else {
    for (const item of doneLooksLike) {
      if (item === "") {
        errors.doneLooksLike = "Done looks like must not be empty.";
        break;
      }
      if (SINGLE_LINE_CONTROL.test(item)) {
        errors.doneLooksLike = "Done looks like must be one line of plain text.";
        break;
      }
      if (TEXT_MARKUP.test(item)) {
        errors.doneLooksLike = "Done looks like must be plain words, without two stars together or a backtick.";
        break;
      }
    }
  }

  if (mayTouch.length > TASK_MAX_PATHS) {
    errors.mayTouch = "A task may touch at most 30 paths.";
  } else if (mayTouch.length < 1) {
    errors.mayTouch = "A task must touch at least 1 path.";
  } else {
    for (const path of mayTouch) {
      const problem = checkPath(path);
      if (problem !== null) {
        errors.mayTouch = problem;
        break;
      }
    }
  }

  if (doneWhen.length < 1) {
    errors.doneWhen = "Done when must have at least 1 line.";
  } else if (doneWhen.length > TASK_MAX_DONE_WHEN) {
    errors.doneWhen = "A task may have at most 8 Done-when lines.";
  } else {
    for (const line of doneWhen) {
      if (/[\u0000-\u001f\u007f]/.test(line)) {
        errors.doneWhen = "A Done-when line must be one plain shell line.";
        break;
      }
      if (!validDoneWhenLine(line)) {
        errors.doneWhen = DONE_WHEN_HELP;
        break;
      }
    }
  }

  let total = characterCount(title) + characterCount(goal);
  for (const item of doneLooksLike) total += characterCount(item);
  for (const path of mayTouch) total += characterCount(path);
  for (const line of doneWhen) total += characterCount(line);
  if (total > TASK_MAX_CHARACTERS && errors.form === undefined) {
    errors.form = "A task may have at most 6,000 characters in all.";
  }

  if (Object.keys(errors).length > 0) return { errors, body: null };
  return {
    errors,
    body: { title, goal, doneLooksLike, mayTouch, doneWhen },
  };
}

export function checkFactoryTask(
  form: FactoryTaskForm,
): { ok: true; body: FactoryTaskBody } | { ok: false; errors: FactoryTaskErrors } {
  const safe: FactoryTaskForm = {
    title: typeof form?.title === "string" ? form.title : "",
    goal: typeof form?.goal === "string" ? form.goal : "",
    doneLooksLike: typeof form?.doneLooksLike === "string" ? form.doneLooksLike : "",
    mayTouch: typeof form?.mayTouch === "string" ? form.mayTouch : "",
    newPaths: Array.isArray(form?.newPaths) ? form.newPaths.filter((item) => typeof item === "string") : [],
    doneWhen: typeof form?.doneWhen === "string" ? form.doneWhen : "",
  };
  const checked = collectErrors(safe);
  if (checked.body === null) return { ok: false, errors: checked.errors };
  return { ok: true, body: checked.body };
}

function dateStamp(date: Date): string {
  const year = String(date.getUTCFullYear()).padStart(4, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}${month}${day}`;
}

/** The next task id for the server's UTC date, from the names already in the inbox. */
export function nextTaskId(names: readonly string[], now: Date): string {
  const stamp = dateStamp(now);
  let max = 0;
  for (const name of names) {
    const base = name.startsWith("HOLD-") ? name.slice("HOLD-".length) : name;
    const match = /^TA-(\d{8})-(\d{3})-/.exec(base);
    if (match === null || match[1] !== stamp) continue;
    const number = Number(match[2]);
    if (Number.isSafeInteger(number) && number > max) max = number;
  }
  const next = max + 1;
  const digits = next <= 999 ? String(next).padStart(3, "0") : String(max).padStart(3, "0");
  return `TA-${stamp}-${digits}`;
}

/** The task file exactly as the inbox writes it, for a given id. */
export function taskFileText(
  body: FactoryTaskBody,
  id: string,
  newPaths: readonly string[] = [],
): string {
  const fresh = new Set(newPaths);
  const touched = body.mayTouch
    .map((path) => `\`${path}\`${fresh.has(path) ? " (new)" : ""}`)
    .join(", ");
  const lines = [
    `# ${id}: ${body.title}`,
    "",
    body.goal,
    "",
    ...body.doneLooksLike.map((item, index) => `${index + 1}. ${item}`),
    "",
    touched === "" ? "**May touch:**" : `**May touch:** ${touched}`,
    "",
    "**Done when:**",
    "```",
    ...body.doneWhen,
    "```",
  ];
  return `${lines.join("\n")}\n`;
}

/** The live preview from the form as it stands, using the next id for the inbox. */
export function previewTaskFile(
  form: FactoryTaskForm,
  now: Date,
  existingNames: readonly string[] = [],
): string {
  const safe: FactoryTaskForm = {
    title: typeof form?.title === "string" ? form.title.trim() : "",
    goal: typeof form?.goal === "string" ? form.goal.trim() : "",
    doneLooksLike: typeof form?.doneLooksLike === "string" ? form.doneLooksLike : "",
    mayTouch: typeof form?.mayTouch === "string" ? form.mayTouch : "",
    newPaths: Array.isArray(form?.newPaths) ? form.newPaths.filter((item) => typeof item === "string") : [],
    doneWhen: typeof form?.doneWhen === "string" ? form.doneWhen : "",
  };
  const body: FactoryTaskBody = {
    title: safe.title,
    goal: safe.goal,
    doneLooksLike: parseTaskLines(safe.doneLooksLike),
    mayTouch: parseTaskLines(safe.mayTouch),
    doneWhen: parseTaskLines(safe.doneWhen),
  };
  return taskFileText(body, nextTaskId(existingNames, now), safe.newPaths);
}

/** Which field a refusal from the server belongs beside. */
export function taskErrorField(message: string): FactoryTaskField | "form" {
  const text = typeof message === "string" ? message.trim() : "";
  if (text.startsWith("Title") || text === "title is required.") return "title";
  if (text.startsWith("Goal") || text === "goal is required.") return "goal";
  if (text.startsWith("Done looks like") || text === "doneLooksLike is required.") return "doneLooksLike";
  if (
    text.startsWith("May touch") ||
    text.startsWith("A path") ||
    text.startsWith("A task may touch") ||
    text.startsWith("A task must touch") ||
    text === "mayTouch is required."
  ) {
    return "mayTouch";
  }
  if (
    text.startsWith("Done when") ||
    text.startsWith("A Done-when") ||
    text.startsWith("A task may have at most 8") ||
    text === "doneWhen is required."
  ) {
    return "doneWhen";
  }
  return "form";
}

export function taskErrorsFromServer(message: string): FactoryTaskErrors {
  const text = typeof message === "string" && message.trim() !== ""
    ? message.trim()
    : "The task could not be sent.";
  const field = taskErrorField(text);
  return field === "form" ? { form: text } : { [field]: text };
}
