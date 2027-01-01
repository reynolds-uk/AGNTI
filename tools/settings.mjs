#!/usr/bin/env node
// Lists, explains and checks the Record role's settings from the registry.
// Plain Node, no packages, and no connection.
//
//   node tools/settings.mjs list [--json]
//   node tools/settings.mjs explain <NAME>
//   node tools/settings.mjs check [--file <path>]
//   node tools/settings.mjs diagnostics
//   node tools/settings.mjs page > docs/SETTINGS.md
//
// list prints every setting in its group with its plain label, name, type,
// default and one line on what it does. explain prints one setting in full,
// starting with its plain label, with an example line for the configuration file. check reads the settings file (or the environment's
// AGNTI_ names) and exits 1 when anything is wrong. diagnostics prints the
// plain-text bug-report summary from the environment. page prints the page with
// every setting, which a test holds against the list. A secret's value is never
// printed; only whether it is set.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { quietNode } from "../apps/server/src/quiet-node.ts";

quietNode();

const { SETTINGS, settingByName, settingsFromEnv } = await import("../apps/server/src/settings/registry.ts");
const { diagnosticsSummary } = await import("../apps/server/src/settings/diagnostics.ts");

// The same group titles and order the System screen uses.
const GROUPS = [
  { group: "record", title: "Notes" },
  { group: "chat", title: "Chat" },
  { group: "jobs", title: "Jobs" },
  { group: "workshop", title: "Job runner" },
  { group: "notices", title: "Phone notices" },
  { group: "sign-in", title: "Sign-in" },
  { group: "limits", title: "Limits" },
  { group: "other", title: "Other" },
];

const GROUP_TITLE = new Map(GROUPS.map((entry) => [entry.group, entry.title]));

const REQUIRED_ALWAYS = ["AGNTI_DATA_DIR"];
const REQUIRED_WITH_HELPER = [
  "AGNTI_HELPER_TOKEN_PATH",
  "AGNTI_ENGINE_RESEARCH",
  "AGNTI_ENGINE_BUILD",
  "AGNTI_ENGINE_VERSION",
  "AGNTI_JOB_MODELS",
];
const HELPER_SWITCH = "AGNTI_HELPER_URL";

function groupTitle(group) {
  return GROUP_TITLE.get(group) ?? group;
}

function groupedSettings() {
  const out = [];
  for (const entry of GROUPS) {
    const settings = SETTINGS.filter((setting) => setting.group === entry.group);
    if (settings.length > 0) out.push({ ...entry, settings });
  }
  return out;
}

function defaultWords(value) {
  return value === null || value === undefined || value === "" ? "none" : value;
}

export function listSettings() {
  const lines = [];
  for (const [index, entry] of groupedSettings().entries()) {
    if (index > 0) lines.push("");
    lines.push(entry.title);
    for (const setting of entry.settings) {
      lines.push(
        `  ${setting.label}  ${setting.name}  ${setting.type}  default: ${defaultWords(setting.default)}  - ${setting.what}`,
      );
    }
  }
  return `${lines.join("\n")}\n`;
}

export function listSettingsJson() {
  const rows = [];
  for (const entry of groupedSettings()) {
    for (const setting of entry.settings) {
      rows.push({
        group: setting.group,
        name: setting.name,
        label: setting.label,
        type: setting.type,
        default: setting.default,
        what: setting.what,
      });
    }
  }
  return `${JSON.stringify(rows, null, 2)}\n`;
}

function exampleValue(setting) {
  if (setting.secret) {
    return setting.type === "path" ? "<path>" : "<value>";
  }
  if (setting.default !== null && setting.default !== "") return setting.default;
  if (setting.type === "number") {
    return setting.min !== null ? String(setting.min) : "1";
  }
  if (setting.type === "boolean") return "0";
  if (setting.type === "choice") {
    return setting.choices && setting.choices.length > 0 ? setting.choices[0] : "<choice>";
  }
  if (setting.type === "address") return "https://example.test";
  if (setting.type === "path") return "<path>";
  if (setting.type === "list") return "<comma-separated values>";
  return "<text>";
}

function limitsWords(setting) {
  if (setting.type === "number") {
    const unit = setting.unit ? ` ${setting.unit}` : "";
    if (setting.min !== null && setting.max !== null) {
      return `from ${setting.min} to ${setting.max}${unit}`;
    }
    if (setting.min !== null) return `${setting.min} or more${unit}`;
    if (setting.max !== null) return `${setting.max} or less${unit}`;
    return "any whole number";
  }
  if (setting.type === "choice" && setting.choices) {
    return `one of: ${setting.choices.join(", ")}`;
  }
  if (setting.type === "boolean") return "true, false, 1 or 0";
  if (setting.type === "list") return "comma-separated values";
  return "none";
}

function requiredWords(name) {
  if (REQUIRED_ALWAYS.includes(name)) return "yes";
  if (REQUIRED_WITH_HELPER.includes(name)) {
    return `yes, when ${HELPER_SWITCH} is set`;
  }
  return "no";
}

export function explainSetting(name) {
  const setting = settingByName(name);
  if (!setting) return null;
  const lines = [
    setting.label,
    setting.name,
    `  group: ${groupTitle(setting.group)} (${setting.group})`,
    `  type: ${setting.type}`,
    `  what: ${setting.what}`,
    `  default: ${defaultWords(setting.default)}`,
    `  limits: ${limitsWords(setting)}`,
    `  required: ${requiredWords(setting.name)}`,
    `  secret: ${setting.secret ? "yes" : "no"}`,
    `  editable: ${setting.editable ? "yes" : "no"}`,
    `  lives in: ${setting.livesIn === "app" ? "the app" : "the configuration file"}`,
    `  needs restart: ${setting.needsRestart ? "yes" : "no"}`,
    "  example:",
    `${setting.name}=${exampleValue(setting)}`,
  ];
  return `${lines.join("\n")}\n`;
}

const cell = (text) => String(text).replaceAll("|", "\\|").replaceAll("\n", " ");

/** The page docs/SETTINGS.md, whole. It is made from the list and never written by hand. */
export function settingsPage() {
  const lines = [
    "# Every setting",
    "",
    "AGNTI reads these when it starts. The set-up step writes the ones it needs into the file that starts AGNTI, so most people never open this page.",
    "",
    "| Where it is changed | How |",
    "|---|---|",
    "| **In the app** | Under **System**, **Settings**. It counts at once |",
    "| **Where AGNTI is started** | In the settings file or the environment, as `NAME=value`. Then start AGNTI again |",
    "",
    "What is set in the app goes before what is set where AGNTI is started. From a terminal, in the folder of AGNTI:",
    "",
    "```",
    "node tools/settings.mjs list",
    "node tools/settings.mjs explain AGNTI_DATA_DIR",
    "node tools/settings.mjs check --file deploy/record/record.env.example",
    "```",
    "",
    "The value of a setting marked **private** is never shown: not in the app, not in a log and not in the summary you can send with a question.",
  ];
  for (const entry of groupedSettings()) {
    lines.push("", `## ${entry.title}`, "", "| Setting | What it is for | Values | Changed |", "|---|---|---|---|");
    for (const s of entry.settings) {
      const limits = s.name === "AGNTI_MODEL" ? "a model that your model server has" : s.name === "AGNTI_MODEL_HEADERS" ? "pairs, with a semicolon between them" : s.type === "text" ? "text" : s.type === "address" ? "an address" : s.type === "path" ? "a path on this computer" : limitsWords(s);
      const needed = requiredWords(s.name);
      const values = [limits, s.default === null || s.default === "" ? "" : `\`${s.default}\` when it is not set`, needed === "yes" ? "**needed**" : needed === "no" ? "" : "needed when `AGNTI_HELPER_URL` is set", s.secret ? "**private**" : ""].filter((part) => part !== "").join("; ");
      lines.push(`| \`${s.name}\` | **${cell(s.label)}.** ${cell(s.what)} | ${cell(values)} | ${s.editable ? "In the app" : "Where AGNTI is started"} |`);
    }
  }
  return `${lines.join("\n")}\n`;
}

function distance(a, b) {
  const left = [...a];
  const right = [...b];
  let previous = Array.from({ length: right.length + 1 }, (_, i) => i);
  for (let i = 1; i <= left.length; i++) {
    const current = [i];
    for (let j = 1; j <= right.length; j++) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      current.push(Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + cost,
      ));
    }
    previous = current;
  }
  return previous[right.length];
}

export function nearestSetting(name) {
  const wanted = String(name).toUpperCase();
  let best = null;
  let bestDistance = Infinity;
  for (const setting of SETTINGS) {
    const d = distance(wanted, setting.name);
    if (d < bestDistance) {
      bestDistance = d;
      best = setting.name;
    }
  }
  return best;
}

function unknownWords(name) {
  const nearest = nearestSetting(name);
  return nearest ? `${name} is not a setting; did you mean ${nearest}?` : `${name} is not a setting`;
}

function parseEnvText(text) {
  const values = new Map();
  const problems = [];
  const lines = String(text).split(/\r?\n/);
  for (const [index, rawLine] of lines.entries()) {
    let line = rawLine.trim();
    if (line === "" || line.startsWith("#")) continue;
    const lineNumber = index + 1;
    if (line.startsWith("export ")) line = line.slice("export ".length).trimStart();
    const equals = line.indexOf("=");
    if (equals <= 0) {
      problems.push(`line ${lineNumber} is not NAME=value`);
      continue;
    }
    const name = line.slice(0, equals).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
      problems.push(`line ${lineNumber} has an invalid setting name`);
      continue;
    }
    let value = line.slice(equals + 1).trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    values.set(name, value);
  }
  return { values, problems };
}

function envValues(env) {
  const values = new Map();
  for (const [name, raw] of Object.entries(env ?? {})) {
    if (!name.startsWith("AGNTI_")) continue;
    if (typeof raw === "string") values.set(name, raw);
  }
  return values;
}

function rangeWords(setting) {
  const unit = setting.unit ? ` ${setting.unit}` : "";
  if (setting.min !== null && setting.max !== null) {
    return `from ${setting.min} to ${setting.max}${unit}`;
  }
  if (setting.min !== null) return `of ${setting.min} or more${unit}`;
  if (setting.max !== null) return `of ${setting.max} or less${unit}`;
  return "";
}

function checkValue(setting, raw) {
  const name = setting.name;
  if (setting.secret) {
    // Never repeat a secret's value, even in a complaint.
    if (raw.includes("\0")) return `${name} is not valid`;
    return null;
  }
  const text = raw.trim();
  if (text === "") return null;

  if (setting.type === "number") {
    const range = rangeWords(setting);
    const message = `${name} must be a whole number${range ? ` ${range}` : ""}`;
    if (!/^\d+$/.test(text) || text.length > 15) return `${message}, got: ${text}`;
    const value = Number(text);
    if (!Number.isSafeInteger(value)) return `${message}, got: ${text}`;
    if (setting.min !== null && value < setting.min) return `${message}, got: ${text}`;
    if (setting.max !== null && value > setting.max) return `${message}, got: ${text}`;
    return null;
  }

  if (setting.type === "boolean") {
    if (["1", "0", "true", "false"].includes(text.toLowerCase())) return null;
    return `${name} must be true, false, 1 or 0, got: ${text}`;
  }

  if (setting.type === "choice") {
    const choices = setting.choices ?? [];
    if (choices.includes(text)) return null;
    return `${name} must be one of: ${choices.join(", ")}, got: ${text}`;
  }

  if (setting.type === "address") {
    if (/\s/.test(text)) return `${name} must be one address with no spaces`;
    if (name === "AGNTI_HOST") {
      if (text.includes("://") || !/^[A-Za-z0-9._:[\]-]+$/.test(text)) {
        return `${name} is not a valid network address, got: ${text}`;
      }
      return null;
    }
    let parsed;
    try {
      parsed = new URL(text);
    } catch {
      return `${name} is not a valid web address, got: ${text}`;
    }
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      !parsed.hostname
    ) {
      return `${name} is not a valid web address, got: ${text}`;
    }
    return null;
  }

  if (setting.type === "path" || setting.type === "text" || setting.type === "list") {
    if (text.length > 4000) return `${name} is too long`;
    if (/[\0\r\n]/.test(raw) && setting.type !== "text") {
      return `${name} must be on one line`;
    }
    return null;
  }

  return null;
}

function hasNonEmpty(values, name) {
  return values.has(name) && String(values.get(name)).trim() !== "";
}

export function checkSettings({ values = new Map(), inputProblems = [] } = {}) {
  const problems = [...inputProblems];
  const known = new Set(SETTINGS.map((setting) => setting.name));

  for (const name of values.keys()) {
    if (!known.has(name)) problems.push(unknownWords(name));
  }
  for (const setting of SETTINGS) {
    if (!values.has(setting.name)) continue;
    const problem = checkValue(setting, String(values.get(setting.name)));
    if (problem) problems.push(problem);
  }

  for (const name of REQUIRED_ALWAYS) {
    if (!hasNonEmpty(values, name)) problems.push(`${name} is required`);
  }
  if (hasNonEmpty(values, HELPER_SWITCH)) {
    for (const name of REQUIRED_WITH_HELPER) {
      if (!hasNonEmpty(values, name)) {
        problems.push(`${name} is required when ${HELPER_SWITCH} is set`);
      }
    }
  }

  const secretLines = SETTINGS
    .filter((setting) => setting.secret)
    .map((setting) => {
      const isSet = hasNonEmpty(values, setting.name);
      return `${setting.name}: ${isSet ? "set" : "not set"}`;
    });

  return { problems, secretLines };
}

export function parseArgs(argv) {
  const [command, ...rest] = argv;
  if (command === "list") {
    if (rest.length === 0) return { command: "list", json: false };
    if (rest.length === 1 && rest[0] === "--json") return { command: "list", json: true };
    return null;
  }
  if (command === "explain") {
    if (rest.length !== 1 || rest[0].startsWith("--")) return null;
    return { command: "explain", name: rest[0] };
  }
  if (command === "check") {
    let file = null;
    for (let i = 0; i < rest.length; i++) {
      const arg = rest[i];
      if (arg === "--file") {
        const value = rest[i + 1];
        if (value === undefined || value.startsWith("--")) return null;
        file = value;
        i++;
      } else if (arg.startsWith("--file=")) {
        const value = arg.slice("--file=".length);
        if (!value) return null;
        file = value;
      } else {
        return null;
      }
    }
    return { command: "check", file };
  }
  if (command === "page") return rest.length > 0 ? null : { command };
  if (command === "diagnostics") {
    if (rest.length !== 0) return null;
    return { command: "diagnostics" };
  }
  if (command === "--help" || command === "-h") return { command: "help" };
  return null;
}

const USAGE = [
  "usage: node tools/settings.mjs list [--json]",
  "       node tools/settings.mjs explain <NAME>",
  "       node tools/settings.mjs check [--file <path>]",
  "       node tools/settings.mjs diagnostics",
  "       node tools/settings.mjs page",
].join("\n");

/** The diagnostics summary built from the environment, with no record or secret values. */
export function diagnosticsFromEnv(env = process.env) {
  const has = (name) => typeof env[name] === "string" && env[name].trim() !== "";
  const status = {
    version: has("AGNTI_RELEASE") ? env.AGNTI_RELEASE.trim() : null,
    schema: null,
    record: null,
    chatModel: { name: has("AGNTI_MODEL") ? env.AGNTI_MODEL.trim() : null, reachable: null },
    workshop: { configured: has("AGNTI_HELPER_URL"), reachable: null, running: null },
    notices: { configured: has("AGNTI_PUSH_URL"), devices: 0 },
    factory: { configured: has("AGNTI_FACTORY_FILE") },
    startedAt: null,
  };
  return diagnosticsSummary({ status, settings: settingsFromEnv(env) });
}

export function runCli(argv, options = {}) {
  const write = options.write ?? ((text) => process.stdout.write(text));
  const writeErr = options.writeErr ?? ((text) => process.stderr.write(text));
  const parsed = parseArgs(argv);
  if (!parsed) {
    writeErr(`settings: usage:\n${USAGE}\n`);
    return 1;
  }
  if (parsed.command === "help") {
    write(`${USAGE}\n`);
    return 0;
  }
  if (parsed.command === "list") {
    write(parsed.json ? listSettingsJson() : listSettings());
    return 0;
  }
  if (parsed.command === "explain") {
    const text = explainSetting(parsed.name);
    if (text === null) {
      writeErr(`settings: ${unknownWords(parsed.name)}\n`);
      return 1;
    }
    write(text);
    return 0;
  }
  if (parsed.command === "page") {
    write(settingsPage());
    return 0;
  }
  if (parsed.command === "diagnostics") {
    write(diagnosticsFromEnv(options.env ?? process.env));
    return 0;
  }

  let values;
  let inputProblems = [];
  if (parsed.file) {
    let text;
    try {
      text = readFileSync(parsed.file, "utf8");
    } catch {
      writeErr(`settings: could not read ${parsed.file}\n`);
      return 1;
    }
    const read = parseEnvText(text);
    values = read.values;
    inputProblems = read.problems;
  } else {
    values = envValues(options.env ?? process.env);
  }

  const { problems, secretLines } = checkSettings({ values, inputProblems });
  for (const line of secretLines) write(`${line}\n`);
  if (problems.length === 0) {
    write("ok: every setting is valid\n");
    return 0;
  }
  for (const problem of problems) write(`problem: ${problem}\n`);
  write(`${problems.length} problem${problems.length === 1 ? "" : "s"} found\n`);
  return 1;
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  process.exitCode = runCli(process.argv.slice(2));
}
