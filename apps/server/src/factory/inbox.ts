// T52-02: the factory inbox writes one task file and lists, holds or releases tasks.
// The folder is named by AGNTI_FACTORY_INBOX. The server never deletes a task file.
import {
  closeSync,
  constants,
  existsSync,
  fchmodSync,
  linkSync,
  lstatSync,
  openSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const INBOX_UNSET = "The factory inbox is not set up.";
export const MAX_PATHS = 30;
export const MAX_DONE_WHEN = 8;
export const MAX_CHARACTERS = 6000;
export const MAX_WAITING = 20;
export const TASK_FILE_PATTERN = /^TA-(\d{8})-(\d{3})-([a-z0-9]+(?:-[a-z0-9]+)*)\.md$/;

const REPO_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));

const TASK_KEYS = ["title", "goal", "doneLooksLike", "mayTouch", "doneWhen"] as const;
const PATH_CHARS = /^[A-Za-z0-9._*/-]+$/;
const SINGLE_LINE_CONTROL = /[\u0000-\u001f\u007f]/;
// A task file is read by its marker lines (the May-touch line, the Done-when line, a fenced block).
// Words a person types must never stand in for a marker, so free text carries no bold mark and no backtick.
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

export interface InboxTask {
  name: string;
  title: string;
  writtenAt: string;
  held: boolean;
}

type Reply = { status: number; body: object };

function fail(status: number, error: string): Reply {
  return { status, body: { error } };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function ownKeys(record: Record<string, unknown>): string[] | null {
  try {
    return Object.keys(record);
  } catch {
    return null;
  }
}

function own(record: Record<string, unknown>, key: string): unknown {
  try {
    return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
  } catch {
    return undefined;
  }
}

export type InboxCheck =
  | { ok: true; dir: string }
  | { ok: false; unset: true }
  | { ok: false; unset: false; reason: string };

function inboxFail(reason: string): InboxCheck {
  return { ok: false, unset: false, reason };
}

/** The inbox folder, checked: set, absolute, a real folder of this user. Also used for the marks file. */
export function checkInbox(setting: string | null): InboxCheck {
  const raw = typeof setting === "string" ? setting.trim() : "";
  if (raw === "") return { ok: false, unset: true };
  if (!isAbsolute(raw)) return inboxFail("the factory inbox path must be absolute");
  const dir = resolve(raw);
  let info;
  try {
    info = lstatSync(dir);
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    if (code === "ENOENT") return inboxFail("the factory inbox folder does not exist");
    return inboxFail("the factory inbox folder cannot be read");
  }
  if (info.isSymbolicLink()) {
    return inboxFail("the factory inbox folder is a link, not a real folder");
  }
  if (!info.isDirectory()) return inboxFail("the factory inbox is not a folder");
  const uid = typeof process.getuid === "function" ? process.getuid() : null;
  if (uid !== null && info.uid !== uid) {
    return inboxFail("the factory inbox folder is owned by another user");
  }
  return { ok: true, dir };
}

function replyForInbox(check: Extract<InboxCheck, { ok: false }>): Reply {
  if (check.unset) return fail(409, INBOX_UNSET);
  console.error(`factory inbox off: ${check.reason}`);
  return fail(409, INBOX_UNSET);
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
    if (normalized === dir || normalized.startsWith(dir + "/")) return true;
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

type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

function checkPath(value: unknown): Checked<string> {
  if (typeof value !== "string") return { ok: false, error: "A path must be text." };
  if (value.trim() === "") return { ok: false, error: "A path must not be empty." };
  if (value !== value.trim()) {
    return { ok: false, error: "A path must not start or end with spaces." };
  }
  if (value.startsWith("/") || isAbsolute(value)) {
    return { ok: false, error: "A path must be relative, not absolute." };
  }
  if (value.includes("..")) {
    return { ok: false, error: "A path must not contain .." };
  }
  if (/[`\r\n]/.test(value)) {
    return { ok: false, error: "A path must not contain a backtick or a newline." };
  }
  if (!PATH_CHARS.test(value)) {
    return {
      ok: false,
      error: "A path may use only letters, digits, dots, dashes, underscores, slashes and stars.",
    };
  }
  if (isClosedPath(value)) {
    return { ok: false, error: "A path may not touch a closed place." };
  }
  return { ok: true, value };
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

function checkText(value: unknown, label: string): Checked<string> {
  if (typeof value !== "string") return { ok: false, error: `${label} must be text.` };
  const clean = value.trim();
  if (clean === "") return { ok: false, error: `${label} must not be empty.` };
  if (SINGLE_LINE_CONTROL.test(clean)) {
    return { ok: false, error: `${label} must be one line of plain text.` };
  }
  if (TEXT_MARKUP.test(clean)) {
    return { ok: false, error: `${label} must be plain words, without two stars together or a backtick.` };
  }
  return { ok: true, value: clean };
}

function checkTextList(
  value: unknown,
  label: string,
  min: number,
  max: number,
): Checked<string[]> {
  if (!Array.isArray(value)) {
    return { ok: false, error: `${label} must be a list of text lines.` };
  }
  if (value.length < min) {
    return { ok: false, error: `${label} must have at least ${min} ${min === 1 ? "line" : "lines"}.` };
  }
  if (value.length > max) {
    return { ok: false, error: `${label} must have at most ${max} ${max === 1 ? "line" : "lines"}.` };
  }
  const kept: string[] = [];
  for (const item of value) {
    const checked = checkText(item, label);
    if (!checked.ok) return checked;
    kept.push(checked.value);
  }
  return { ok: true, value: kept };
}

interface TaskInput {
  title: string;
  goal: string;
  doneLooksLike: string[];
  mayTouch: string[];
  doneWhen: string[];
}

function checkTaskInput(body: unknown): Checked<TaskInput> {
  const input = asRecord(body);
  if (input === null) return { ok: false, error: "The request must be an object." };
  const keys = ownKeys(input);
  if (keys === null) return { ok: false, error: "The request must be an object." };
  for (const key of keys) {
    if (!(TASK_KEYS as readonly string[]).includes(key)) {
      return { ok: false, error: `Unexpected field: ${key}` };
    }
  }
  for (const key of TASK_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(input, key)) {
      return { ok: false, error: `${key} is required.` };
    }
  }

  const title = checkText(own(input, "title"), "Title");
  if (!title.ok) return title;
  const goal = checkText(own(input, "goal"), "Goal");
  if (!goal.ok) return goal;
  const doneLooksLike = checkTextList(own(input, "doneLooksLike"), "Done looks like", 1, 1000);
  if (!doneLooksLike.ok) return doneLooksLike;

  const rawMayTouch = own(input, "mayTouch");
  if (!Array.isArray(rawMayTouch)) {
    return { ok: false, error: "May touch must be a list of paths." };
  }
  if (rawMayTouch.length > MAX_PATHS) {
    return { ok: false, error: "A task may touch at most 30 paths." };
  }
  if (rawMayTouch.length < 1) {
    return { ok: false, error: "A task must touch at least 1 path." };
  }
  const mayTouch: string[] = [];
  for (const item of rawMayTouch) {
    const checked = checkPath(item);
    if (!checked.ok) return checked;
    mayTouch.push(checked.value);
  }

  const rawDoneWhen = own(input, "doneWhen");
  if (!Array.isArray(rawDoneWhen)) {
    return { ok: false, error: "Done when must be a list of shell lines." };
  }
  if (rawDoneWhen.length < 1) {
    return { ok: false, error: "Done when must have at least 1 line." };
  }
  if (rawDoneWhen.length > MAX_DONE_WHEN) {
    return { ok: false, error: "A task may have at most 8 Done-when lines." };
  }
  const doneWhen: string[] = [];
  for (const item of rawDoneWhen) {
    if (typeof item !== "string") {
      return { ok: false, error: "Done when must be a list of shell lines." };
    }
    if (/[\u0000-\u001f\u007f]/.test(item)) {
      return { ok: false, error: "A Done-when line must be one plain shell line." };
    }
    const line = item.trim();
    if (!validDoneWhenLine(line)) {
      return {
        ok: false,
        error:
          "A Done-when line must be node --test <paths>, node tools/<name>.mjs [flags], test -f <path> or grep -q <quoted words> <path>, without ; | & > < $ or a backtick.",
      };
    }
    doneWhen.push(line);
  }

  let total = characterCount(title.value) + characterCount(goal.value);
  for (const item of doneLooksLike.value) total += characterCount(item);
  for (const item of mayTouch) total += characterCount(item);
  for (const item of doneWhen) total += characterCount(item);
  if (total > MAX_CHARACTERS) {
    return { ok: false, error: "A task may have at most 6,000 characters in all." };
  }

  return {
    ok: true,
    value: {
      title: title.value,
      goal: goal.value,
      doneLooksLike: doneLooksLike.value,
      mayTouch,
      doneWhen,
    },
  };
}

function slugFromTitle(title: string): string {
  const plain = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  let slug = plain.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (slug.length > 60) slug = slug.slice(0, 60).replace(/-+$/g, "");
  return slug === "" ? "task" : slug;
}

function mayCreate(path: string): boolean {
  return !existsSync(join(REPO_ROOT, path));
}

function taskText(
  id: string,
  input: TaskInput,
): string {
  const touched = input.mayTouch
    .map((path) => `\`${path}\`${mayCreate(path) ? " (new)" : ""}`)
    .join(", ");
  const lines = [
    `# ${id}: ${input.title}`,
    "",
    input.goal,
    "",
    ...input.doneLooksLike.map((item, index) => `${index + 1}. ${item}`),
    "",
    touched === "" ? "**May touch:**" : `**May touch:** ${touched}`,
    "",
    "**Done when:**",
    "```",
    ...input.doneWhen,
    "```",
  ];
  return `${lines.join("\n")}\n`;
}

function parseTaskName(name: string): { date: string; number: string; slug: string } | null {
  const match = TASK_FILE_PATTERN.exec(name);
  if (match === null) return null;
  const date = match[1];
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(4, 6));
  const day = Number(date.slice(6, 8));
  if (month < 1 || month > 12) return null;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = month === 2 ? (leap ? 29 : 28) : [31, 0, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  if (day < 1 || day > days) return null;
  return { date, number: match[2], slug: match[3] };
}

function titleFromFile(file: string): string {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return "";
  }
  const first = (text.split(/\r?\n/, 1)[0] ?? "").trim();
  const match = /^#\s+[^:]+:\s*(.*)$/.exec(first);
  if (match !== null) return match[1].trim();
  return first.replace(/^#\s*/, "").trim();
}

function readEntries(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

function isRegularFile(file: string): boolean {
  try {
    const info = lstatSync(file);
    return info.isFile() && !info.isSymbolicLink();
  } catch {
    return false;
  }
}

function hasEntry(file: string): boolean {
  try {
    lstatSync(file);
    return true;
  } catch {
    return false;
  }
}

function waitingNames(dir: string): string[] {
  const names: string[] = [];
  for (const name of readEntries(dir)) {
    if (parseTaskName(name) === null) continue;
    if (isRegularFile(join(dir, name))) names.push(name);
  }
  return names;
}

function heldNames(dir: string): string[] {
  const names: string[] = [];
  for (const entry of readEntries(dir)) {
    if (!entry.startsWith("HOLD-")) continue;
    const base = entry.slice("HOLD-".length);
    if (parseTaskName(base) === null) continue;
    if (isRegularFile(join(dir, entry))) names.push(base);
  }
  return names;
}

function infosFor(dir: string): InboxTask[] {
  const entries: Array<{ base: string; actual: string; held: boolean }> = [];
  for (const name of waitingNames(dir)) entries.push({ base: name, actual: name, held: false });
  for (const name of heldNames(dir)) entries.push({ base: name, actual: `HOLD-${name}`, held: true });
  entries.sort((a, b) => (a.base < b.base ? -1 : a.base > b.base ? 1 : 0));
  const tasks: InboxTask[] = [];
  for (const entry of entries) {
    const full = join(dir, entry.actual);
    let writtenAt: string;
    try {
      writtenAt = lstatSync(full).mtime.toISOString();
    } catch {
      continue;
    }
    tasks.push({
      name: entry.base,
      title: titleFromFile(full),
      writtenAt,
      held: entry.held,
    });
  }
  return tasks;
}

function oneInfo(dir: string, name: string, held: boolean): InboxTask | null {
  const actual = held ? `HOLD-${name}` : name;
  const full = join(dir, actual);
  if (!isRegularFile(full)) return null;
  let writtenAt: string;
  try {
    writtenAt = lstatSync(full).mtime.toISOString();
  } catch {
    return null;
  }
  return {
    name,
    title: titleFromFile(full),
    writtenAt,
    held,
  };
}

function maxNumberForDate(dir: string, date: string): number {
  let max = 0;
  for (const name of readEntries(dir)) {
    const base = name.startsWith("HOLD-") ? name.slice("HOLD-".length) : name;
    const match = /^TA-(\d{8})-(\d{3})-/.exec(base);
    if (match === null || match[1] !== date) continue;
    const number = Number(match[2]);
    if (Number.isSafeInteger(number) && number > max) max = number;
  }
  return max;
}

function dateStamp(date: Date): string {
  const year = String(date.getUTCFullYear()).padStart(4, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}${month}${day}`;
}

/** The inbox folder a route should use, or null when the setting is unset. */
export function inboxSetting(opts: { factoryInbox?: string | null }): string | null {
  const raw = opts.factoryInbox !== undefined ? opts.factoryInbox : process.env.AGNTI_FACTORY_INBOX;
  return typeof raw === "string" && raw.trim() !== "" ? raw.trim() : null;
}

/** Writes one task file for a new task. */
export function queueTask(setting: string | null, body: unknown, now: string): Reply {
  const inbox = checkInbox(setting);
  if (!inbox.ok) return replyForInbox(inbox);
  const checked = checkTaskInput(body);
  if (!checked.ok) return fail(400, checked.error);
  const input = checked.value;

  let waiting: string[];
  try {
    waiting = waitingNames(inbox.dir);
  } catch {
    console.error("factory inbox off: the factory inbox folder cannot be read");
    return fail(409, INBOX_UNSET);
  }
  if (waiting.length >= MAX_WAITING) {
    return fail(409, "The factory inbox already has 20 tasks waiting.");
  }

  let when = new Date(Number.isNaN(Date.parse(now)) ? Date.now() : Date.parse(now));
  if (Number.isNaN(when.getTime())) when = new Date();
  const stamp = dateStamp(when);
  const slug = slugFromTitle(input.title);
  let number = maxNumberForDate(inbox.dir, stamp) + 1;
  if (number < 1) number = 1;

  while (number <= 999) {
    const digits = String(number).padStart(3, "0");
    const name = `TA-${stamp}-${digits}-${slug}.md`;
    const full = join(inbox.dir, name);
    const id = `TA-${stamp}-${digits}`;
    let fd: number | null = null;
    try {
      fd = openSync(
        full,
        constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL,
        0o644,
      );
      try {
        fchmodSync(fd, 0o644);
      } catch {
        // The mode is still the requested one on file systems without chmod.
      }
      writeFileSync(fd, taskText(id, input), "utf8");
      closeSync(fd);
      fd = null;
      try {
        utimesSync(full, when, when);
      } catch {
        // The file is written; its own time is used when it cannot be set.
      }
      const info = oneInfo(inbox.dir, name, false);
      return { status: 201, body: { task: info ?? { name, title: input.title, writtenAt: when.toISOString(), held: false } } };
    } catch (error) {
      if (fd !== null) {
        try {
          closeSync(fd);
        } catch {
          // Already closed or never opened.
        }
      }
      const code = (error as { code?: unknown } | null)?.code;
      if (code === "EEXIST") {
        number += 1;
        continue;
      }
      try {
        unlinkSync(full);
      } catch {
        // No partial file to remove.
      }
      return fail(500, "The task file could not be written.");
    }
  }
  return fail(409, "The factory inbox has no task number left for today.");
}

/** Lists the TA- task files in the inbox, held and waiting. */
export function listTasks(setting: string | null): Reply {
  const inbox = checkInbox(setting);
  if (!inbox.ok) return replyForInbox(inbox);
  try {
    return { status: 200, body: { tasks: infosFor(inbox.dir) } };
  } catch {
    return fail(500, "The factory inbox cannot be read.");
  }
}

function parseActionName(raw: string): string | null {
  let name: string;
  try {
    name = decodeURIComponent(raw);
  } catch {
    return null;
  }
  return parseTaskName(name) === null ? null : name;
}

function renameLink(source: string, destination: string): boolean {
  try {
    linkSync(source, destination);
  } catch {
    return false;
  }
  try {
    unlinkSync(source);
  } catch {
    try {
      unlinkSync(destination);
    } catch {
      // The original name is still there.
    }
    return false;
  }
  return true;
}

/** Renames TA-<name> to HOLD-TA-<name>. */
export function holdTask(setting: string | null, rawName: string): Reply {
  const inbox = checkInbox(setting);
  if (!inbox.ok) return replyForInbox(inbox);
  const name = parseActionName(rawName);
  if (name === null) {
    return fail(400, "A task name must match TA-<yyyymmdd>-<3 digits>-<slug>.md.");
  }
  const source = join(inbox.dir, name);
  const destination = join(inbox.dir, `HOLD-${name}`);
  const sourceExists = isRegularFile(source);
  const destinationExists = isRegularFile(destination);
  if (!sourceExists && destinationExists) {
    return fail(409, "That task is already held.");
  }
  if (!sourceExists) return fail(404, "That task is not in the inbox.");
  try {
    if (lstatSync(source).isSymbolicLink()) return fail(404, "That task is not in the inbox.");
  } catch {
    return fail(404, "That task is not in the inbox.");
  }
  if (hasEntry(destination)) {
    return fail(409, "A held file with that name is already there.");
  }
  if (!renameLink(source, destination)) {
    return fail(409, "The task could not be held.");
  }
  const task = oneInfo(inbox.dir, name, true);
  if (task === null) return fail(500, "The task file could not be read.");
  return { status: 200, body: { task } };
}

/** Renames HOLD-TA-<name> back to TA-<name>. */
export function releaseTask(setting: string | null, rawName: string): Reply {
  const inbox = checkInbox(setting);
  if (!inbox.ok) return replyForInbox(inbox);
  const name = parseActionName(rawName);
  if (name === null) {
    return fail(400, "A task name must match TA-<yyyymmdd>-<3 digits>-<slug>.md.");
  }
  const source = join(inbox.dir, `HOLD-${name}`);
  const destination = join(inbox.dir, name);
  const heldExists = isRegularFile(source);
  const activeExists = isRegularFile(destination);
  if (!heldExists && activeExists) {
    return fail(409, "That task is not held.");
  }
  if (!heldExists) return fail(404, "That task is not in the inbox.");
  try {
    if (lstatSync(source).isSymbolicLink()) return fail(404, "That task is not in the inbox.");
  } catch {
    return fail(404, "That task is not in the inbox.");
  }
  if (hasEntry(destination)) {
    return fail(409, "A task with that name is already in the inbox.");
  }
  if (!renameLink(source, destination)) {
    return fail(409, "The task could not be released.");
  }
  const task = oneInfo(inbox.dir, name, false);
  if (task === null) return fail(500, "The task file could not be read.");
  return { status: 200, body: { task } };
}
