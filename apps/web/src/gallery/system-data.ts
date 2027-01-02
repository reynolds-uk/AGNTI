// The System screen in every state, with made-up status and settings.
import type { SystemSection } from "../system-hub-model.ts";
import type { SystemRunning } from "../system-model.ts";
import type { AppsView, CopiesView } from "../own-notes-model.ts";

interface GalleryReply {
  status: number;
  body: unknown;
}

type Reply = GalleryReply | { fail: true } | { wait: true };

interface GalleryState {
  surface: string;
  state: string;
  note?: string;
  lead?: boolean;
  section?: SystemSection;
  settingName?: string;
  replies: Record<string, Reply>;
}

type Group =
  | "record"
  | "chat"
  | "jobs"
  | "workshop"
  | "notices"
  | "sign-in"
  | "limits"
  | "other";

type SettingType =
  | "text"
  | "number"
  | "boolean"
  | "choice"
  | "list"
  | "address"
  | "path";

interface Setting {
  name: string;
  label?: string;
  group: Group;
  what: string;
  type: SettingType;
  choices: string[] | null;
  min: number | null;
  max: number | null;
  unit: string | null;
  default: string | null;
  value: string | null;
  isSet: boolean;
  secret: boolean;
  livesIn: "file" | "app";
  editable: boolean;
  needsRestart: boolean;
}

interface WorkerStatus {
  name: string;
  kinds: string[];
  reachable: boolean | null;
  checkedAt: string | null;
}

interface SystemStatus {
  version: string | null;
  schema: number;
  record: "ok" | "problem";
  recordReason: string | null;
  chatModel: { name: string | null; reachable: boolean | null };
  workshop: { configured: boolean; reachable: boolean | null; running: number | null };
  notices: { configured: boolean; devices: number };
  lastBackup: string | null;
  factory: { configured: boolean };
  workers: WorkerStatus[];
  startedAt: string;
}

type PartState = "on" | "off" | "not set up" | "not known";

interface SystemPart {
  role: string;
  does: string;
  builtOn: string;
  adds: string;
  state: PartState;
}

// Made-up dates sit near the 20th of December 2026, written as ISO strings.
const LOADED_AT = "2026-12-20T10:00:00.000Z";
const HOUR_MS = 60 * 60_000;

function hoursAgo(hours: number): string {
  return new Date(Date.parse(LOADED_AT) - hours * HOUR_MS).toISOString();
}

function appsStatus(overrides: Partial<AppsView> = {}): Reply {
  return { status: 200, body: { on: true, reason: null, offers: "work", byFile: false, path: "/mcp", readsToday: 3, lastReadAt: hoursAgo(0), ...overrides } };
}

function copies(overrides: Partial<CopiesView> = {}): Reply {
  return { status: 200, body: { lastAt: hoursAgo(6), copies: 7, other: { disk: null, name: null, here: false, lastAt: null, problem: null, copies: 0 }, disks: [{ path: "/Volumes/Garden", name: "Garden", free: 412e9 }], ...overrides } };
}

function setting(
  input: Pick<Setting, "name" | "group" | "what" | "type"> & Partial<Setting>,
): Setting {
  return {
    choices: null,
    min: null,
    max: null,
    unit: null,
    default: null,
    value: null,
    isSet: false,
    secret: false,
    livesIn: "file",
    editable: false,
    needsRestart: true,
    ...input,
  };
}

const BASE_SETTINGS: Setting[] = [
  setting({
    name: "AGNTI_DATA_DIR",
    label: "Folder of your notes",
    group: "record",
    what: "The folder that holds your record and sign-in code.",
    type: "path",
    value: "/srv/agnti/record",
    isSet: true,
  }),
  setting({
    name: "AGNTI_HOST",
    label: "Listening address",
    group: "record",
    what: "The network address the server listens on.",
    type: "address",
    default: "127.0.0.1",
  }),
  setting({
    name: "AGNTI_PORT",
    label: "Port",
    group: "record",
    what: "The network port number the server listens on.",
    type: "number",
    min: 1,
    max: 65535,
    default: "4317",
    value: "4317",
    isSet: true,
  }),
  setting({
    name: "AGNTI_MODEL",
    label: "Chat model",
    group: "chat",
    what: "The chat model to use, or empty to turn chat off.",
    type: "text",
    value: "qwen-local",
    isSet: true,
  }),
  setting({
    name: "AGNTI_MODEL_URL",
    label: "Chat model address",
    group: "chat",
    what: "The web address of the chat model on this machine.",
    type: "address",
    default: "http://model.test:11434",
  }),
  setting({
    name: "AGNTI_MODEL_TIMEOUT_MS",
    label: "Answer time limit",
    group: "chat",
    what: "How long, in milliseconds, a chat answer may take before it is stopped.",
    type: "number",
    min: 1000,
    max: 300000,
    unit: "ms",
    default: "60000",
    editable: true,
    livesIn: "app",
    needsRestart: false,
  }),
  setting({
    name: "AGNTI_CONTEXT_WORDS",
    label: "Words of your notes with a question",
    group: "chat",
    what: "How many words of the record go with a chat question.",
    type: "number",
    min: 100,
    max: 3000,
    unit: "words",
    default: "600",
    value: "900",
    isSet: true,
    editable: true,
    livesIn: "app",
    needsRestart: false,
  }),
  setting({
    name: "AGNTI_MODEL_RULES",
    label: "Model rules file",
    group: "jobs",
    what: "The path of the file that says which model each job type should use.",
    type: "path",
  }),
  setting({
    name: "AGNTI_WORKERS",
    label: "Worker profiles folder",
    group: "jobs",
    what: "The folder that holds the worker profiles, one file per worker.",
    type: "path",
    value: "/srv/agnti/workers",
    isSet: true,
  }),
  setting({
    name: "AGNTI_JOB_MODELS",
    label: "Models jobs may use",
    group: "jobs",
    what: "The model names a job may use, separated by commas.",
    type: "list",
    value: "qwen-local, small-local",
    isSet: true,
  }),
  setting({
    name: "AGNTI_JOB_TIME_LIMIT_S",
    label: "Job time limit",
    group: "jobs",
    what: "How many seconds a job may take before it is stopped.",
    type: "number",
    min: 60,
    max: 7200,
    unit: "seconds",
    default: "1800",
    editable: true,
    livesIn: "app",
    needsRestart: false,
  }),
  setting({
    name: "AGNTI_HELPER_EVERY_MS",
    label: "How often jobs are checked",
    group: "workshop",
    what: "How often, in milliseconds, the server checks on jobs sent to the Workshop.",
    type: "number",
    min: 1000,
    max: 60000,
    unit: "ms",
    default: "5000",
  }),
  setting({
    name: "AGNTI_HELPER_MAX_RUNNING",
    label: "Jobs at once",
    group: "workshop",
    what: "The most jobs the server sends to the Workshop at once.",
    type: "number",
    min: 1,
    max: 4,
    unit: "jobs",
    default: "1",
  }),
  setting({
    name: "AGNTI_PUSH_URL",
    label: "Notice address",
    group: "notices",
    what: "A web address that notices are sent to as well, for another app that shows them. Devices are turned on under Status.",
    type: "address",
    value: "https://push.test/AgntiNotices",
    isSet: true,
  }),
  setting({
    name: "AGNTI_SECURE",
    label: "Secure connection only",
    group: "sign-in",
    what: "Only sends your sign-in over a secure connection.",
    type: "boolean",
    default: "off",
  }),
  setting({
    name: "AGNTI_ORIGINS",
    label: "Extra allowed addresses",
    group: "sign-in",
    what: "Extra web addresses allowed to make changes through a proxy.",
    type: "list",
  }),
  setting({
    name: "AGNTI_RP_ID",
    label: "Site name for Face ID",
    group: "sign-in",
    what: "The name Face ID and Touch ID use for this site.",
    type: "text",
    value: "agnti.test",
    isSet: true,
  }),
  setting({
    name: "AGNTI_MODEL_MAX_TOKENS",
    label: "Answer length limit",
    group: "limits",
    what: "The most tokens a chat answer may use.",
    type: "number",
    min: 16,
    max: 4000,
    unit: "tokens",
    default: "800",
    editable: true,
    livesIn: "app",
    needsRestart: false,
  }),
  setting({
    name: "AGNTI_RELEASE",
    label: "Release name",
    group: "other",
    what: "The release name shown in the account sheet.",
    type: "text",
    value: "2026.12.24",
    isSet: true,
  }),
  setting({
    name: "AGNTI_FACTORY_FILE",
    label: "Factory status file",
    group: "other",
    what: "The path of the file that shows what the factory is working on today.",
    type: "path",
    value: "/srv/agnti/factory.json",
    isSet: true,
  }),
];

const HELPERS_ON: Setting[] = [
  ...BASE_SETTINGS,
  setting({
    name: "AGNTI_HELPER_URL",
    label: "Workshop address",
    group: "workshop",
    what: "The web address of the Workshop helper; the link is off when this is empty.",
    type: "address",
    value: "https://workshop.test/helper",
    isSet: true,
  }),
  setting({
    name: "AGNTI_HELPER_TOKEN_PATH",
    label: "Workshop key file",
    group: "workshop",
    what: "The path of the private file that lets the server reach the Workshop helper.",
    type: "path",
    secret: true,
    isSet: true,
  }),
];

const HELPERS_OFF: Setting[] = [
  ...BASE_SETTINGS,
  setting({
    name: "AGNTI_HELPER_URL",
    label: "Workshop address",
    group: "workshop",
    what: "The web address of the Workshop helper; the link is off when this is empty.",
    type: "address",
  }),
  setting({
    name: "AGNTI_HELPER_TOKEN_PATH",
    label: "Workshop key file",
    group: "workshop",
    what: "The path of the private file that lets the server reach the Workshop helper.",
    type: "path",
    secret: true,
    isSet: false,
  }),
];

const DEFAULT_WORKERS: WorkerStatus[] = [
  {
    name: "research-1",
    kinds: ["research"],
    reachable: true,
    checkedAt: hoursAgo(0),
  },
  {
    name: "build-2",
    kinds: ["build"],
    reachable: true,
    checkedAt: hoursAgo(0),
  },
];

const ONE_WORKER: WorkerStatus[] = [
  {
    name: "research-1",
    kinds: ["research"],
    reachable: true,
    checkedAt: hoursAgo(0),
  },
];

const MANY_WORKER_NAMES: Array<[string, string]> = [
  ["research-1", "research"],
  ["build-2", "build"],
  ["check-3", "check"],
  ["quote-4", "quote"],
  ["plan-5", "plan"],
  ["order-6", "order"],
  ["survey-7", "survey"],
  ["admin-8", "admin"],
  ["review-9", "review"],
  ["notes-10", "notes"],
  ["price-11", "price"],
  ["site-12", "site"],
];

const MANY_WORKERS: WorkerStatus[] = MANY_WORKER_NAMES.map(([name, kind], index) => ({
  name,
  kinds: [kind],
  reachable: index === 3 || index === 7 ? false : index === 9 ? null : true,
  checkedAt: hoursAgo(index),
}));

const LONG_WORKERS: WorkerStatus[] = [
  {
    name: "cost-and-material-checking-worker-for-the-north-yard-refit-and-side-porch",
    kinds: ["research and price checking", "timber and materials"],
    reachable: true,
    checkedAt: hoursAgo(0),
  },
];

function lostWorkers(count: number): WorkerStatus[] {
  return Array.from({ length: count }, (_, index) => ({
    name: `site-worker-${index + 1}`,
    kinds: ["build"],
    reachable: false,
    checkedAt: hoursAgo(index),
  }));
}

function status(overrides: Partial<SystemStatus> = {}): SystemStatus {
  return {
    version: "2026.12.24",
    schema: 9,
    record: "ok",
    recordReason: null,
    chatModel: { name: "qwen-local", reachable: true },
    workshop: { configured: true, reachable: true, running: 1 },
    notices: { configured: true, devices: 2 },
    lastBackup: hoursAgo(1),
    factory: { configured: true },
    workers: DEFAULT_WORKERS.map((worker) => ({ ...worker, kinds: [...worker.kinds] })),
    startedAt: hoursAgo(6),
    ...overrides,
  };
}

const PART_TEXT: Array<Omit<SystemPart, "state">> = [
  {
    role: "Record",
    does: "Keeps the record, serves the app and its API, and answers Chat through the Chat model.",
    builtOn: "Node.js runs the server, SQLite stores the record, and your browser draws the app.",
    adds: "The record's own rules, the context builder, sign-in, same-origin checks and the screens in apps/web.",
  },
  {
    role: "Chat model",
    does: "Turns a question and the notes found with it into an answer, on the same machine.",
    builtOn: "A local model server you run yourself and the model it serves.",
    adds: "The context builder, prompt, citation rule, streaming answer, source tags and time limits.",
  },
  {
    role: "Workshop",
    does: "Holds the helper, the sandbox settings and the gateway, to run jobs as separate job users and stop them.",
    builtOn: "Job users, launchd sessions, firewall rules, a pinned sandbox runtime and an agent engine over ACP.",
    adds: "The job manifest, authority rules, helper, lease, verified stop and credential masking.",
  },
  {
    role: "Spend gateway",
    does: "Checks one job's key, model, request size and budget before forwarding a model call.",
    builtOn: "Node.js and its built-in HTTP server, with no packages.",
    adds: "One gateway key per job with a budget, a pinned price table, reserves before forwarding and settlement after.",
  },
  {
    role: "Private link",
    does: "Carries jobs, checks, stops and redirects one way from the Record machine to the workshop.",
    builtOn: "Your private network and devices carry the link over HTTP.",
    adds: "The one-way helper link with its own token file.",
  },
  {
    role: "Backups",
    does: "Makes a whole, consistent copy of the record that can be opened on its own, and checks it.",
    builtOn: "Node.js with its built-in SQLite copying the open record with VACUUM INTO.",
    adds: "The backup command, owner-only permissions, an integrity check, a marker and a restore command.",
  },
  {
    role: "Phone notices",
    does: "Sends one fixed phone notice when a job needs your yes, finishes or fails.",
    builtOn: "A push service at an https address you choose.",
    adds: "Fixed titles and the fixed line 'Open AGNTI to see it.', with nothing from the record.",
  },
];

function partsFor(value: SystemStatus, settings: Setting[]): SystemPart[] {
  const helperUrl = settings.find((entry) => entry.name === "AGNTI_HELPER_URL");
  const helperToken = settings.find((entry) => entry.name === "AGNTI_HELPER_TOKEN_PATH");
  const linkSet = helperUrl !== undefined && helperUrl.value !== null && helperUrl.value !== ""
    && helperToken !== undefined && helperToken.isSet;
  const chatName = value.chatModel.name === null ? "" : value.chatModel.name.trim();
  const states: PartState[] = [
    value.record === "ok" ? "on" : "off",
    chatName === ""
      ? "not set up"
      : value.chatModel.reachable === true
        ? "on"
        : value.chatModel.reachable === false ? "off" : "not known",
    !value.workshop.configured
      ? "not set up"
      : value.workshop.reachable === true
        ? "on"
        : value.workshop.reachable === false ? "off" : "not known",
    "off",
    !linkSet
      ? "not set up"
      : !value.workshop.configured
        ? "off"
        : value.workshop.reachable === true
          ? "on"
          : value.workshop.reachable === false ? "off" : "not known",
    value.lastBackup === null ? "not set up" : "on",
    value.notices.configured ? "on" : "off",
  ];
  return PART_TEXT.map((part, index) => ({ ...part, state: states[index] ?? "not known" }));
}

/** What the server says of each part, as it reads it from the same facts. */
function runningFor(v: SystemStatus): SystemRunning[] {
  const model = v.chatModel.name, many = (n: number, one: string, more: string): string => `${n} ${n === 1 ? one : more}`, set = v.lastBackup !== null;
  const row = (key: string, title: string, state: SystemRunning["state"], line: string): SystemRunning => ({ key, title, state, line });
  return [
    row("app", "Your notes", v.record === "ok" ? "on" : "trouble", v.record === "ok" ? "214 notes on this computer, and in order" : "Your notes can't be read just now"),
    row("ais", "AI programs", set ? "on" : "off", set ? "Northlight and Harbour are here" : "Sign in to a plan you pay for, and it answers here and changes code"),
    model === null ? row("local", "Local AI", "off", "Free, and nothing leaves this computer") : row("local", "Local AI", v.chatModel.reachable === false ? "trouble" : "on", v.chatModel.reachable === false ? `${model} isn't answering` : model),
    ...(set ? [row("routes", "Routes", "on", "Sees what is left of your plans, and who goes on when one runs out")] : []),
    row("accounts", "Mail and calendars", set ? "on" : "off", set ? "1 mailbox and 2 calendars connected" : "Shows your day on Today, and who waits for an answer from you"),
    row("meetings", "Meetings into words", "off", "Record one, and it is written down on this computer"),
    row("code", "Your code", "off", "Ask for a change in a sentence. An AI makes it on a copy, and you put it in"),
    row("backups", "Backups", set ? "on" : "off", set ? "A checked copy of your notes each night, on this computer" : "The first copy is made tonight"),
    row("notices", "Notices", v.notices.configured ? "on" : "off", v.notices.configured ? `On ${many(v.notices.devices, "device", "devices")}` : "Tell this device when something needs your yes, or is done"),
    row("apps", "Other AI apps", "off", "Let another AI app read your notes"),
    ...(v.workshop.configured ? [row("second", "Second computer", v.workshop.reachable === false ? "trouble" : "on", v.workshop.reachable === false ? "It can't be reached" : "Runs jobs apart from your notes")] : []),
  ];
}

function systemReply(value: SystemStatus, settings: Setting[]): Reply {
  return { status: 200, body: { status: value, settings, parts: partsFor(value, settings), running: runningFor(value) } };
}

const EDIT_SETTING = "AGNTI_CONTEXT_WORDS";
const EDIT_NEW_VALUE = "1200";
const EDIT_REFUSAL = "AGNTI_CONTEXT_WORDS must be a whole number from 100 to 3000";

function changedSetting(name: string, value: string): Setting {
  const found = HELPERS_ON.find((entry) => entry.name === name);
  if (!found) throw new Error(`missing made-up setting: ${name}`);
  return { ...found, value, isSet: true };
}

const EDIT_CHANGED = changedSetting(EDIT_SETTING, EDIT_NEW_VALUE);

function errorReply(message: string): Reply {
  return { status: 500, body: { error: message } };
}

export const searchQueries: Record<string, string> = {
  "Nothing found": "timber yard",
};

export const states: GalleryState[] = [
  {
    surface: "System",
    state: "Loading",
    note: "The System screen while the status and settings are on their way from the Record machine.",
    replies: {
      "GET /api/system": { wait: true },
    },
  },
  {
    surface: "System",
    state: "All well",
    lead: true,
    note: "Everything is connected: the record is sound, the chat model answers, the Workshop is reachable and the last backup is recent.",
    replies: {
      "GET /api/system": systemReply(status(), HELPERS_ON),
      "GET /api/mcp/status": appsStatus(),
    },
  },
  {
    surface: "System",
    state: "Two problems",
    note: "The chat model is not reachable and no backup has been made yet.",
    replies: {
      "GET /api/system": systemReply(
        status({
          chatModel: { name: "qwen-local", reachable: false },
          lastBackup: null,
        }),
        HELPERS_ON,
      ),
    },
  },
  {
    surface: "System",
    state: "Editing a number",
    section: "settings",
    settingName: EDIT_SETTING,
    note: "An editable whole-number setting with its field open for a new value.",
    replies: {
      "GET /api/system": systemReply(status(), HELPERS_ON),
    },
  },
  {
    surface: "System",
    state: "Value out of range",
    section: "settings",
    settingName: EDIT_SETTING,
    note: "The field says the number is outside the setting's range, so nothing is sent.",
    replies: {
      "GET /api/system": systemReply(status(), HELPERS_ON),
    },
  },
  {
    surface: "System",
    state: "Saving",
    section: "settings",
    settingName: EDIT_SETTING,
    note: "The new number is on its way to the Record machine.",
    replies: {
      "GET /api/system": systemReply(status(), HELPERS_ON),
      [`PUT /api/system/settings/${EDIT_SETTING}`]: { wait: true },
    },
  },
  {
    surface: "System",
    state: "Saved",
    section: "settings",
    settingName: EDIT_SETTING,
    note: "The new number was saved and the live region announces it.",
    replies: {
      "GET /api/system": systemReply(status(), HELPERS_ON),
      [`PUT /api/system/settings/${EDIT_SETTING}`]: { status: 200, body: EDIT_CHANGED },
    },
  },
  {
    surface: "System",
    state: "Refused by the server",
    section: "settings",
    settingName: EDIT_SETTING,
    note: "The Record machine refused the new number and kept the old value showing.",
    replies: {
      "GET /api/system": systemReply(status(), HELPERS_ON),
      [`PUT /api/system/settings/${EDIT_SETTING}`]: {
        status: 400,
        body: { error: EDIT_REFUSAL },
      },
    },
  },
  {
    surface: "System",
    state: "No workers connected",
    section: "workers",
    note: "No worker profiles are set up, so the Workers page says jobs cannot run yet.",
    replies: {
      "GET /api/system": systemReply(
        status({
          workshop: { configured: true, reachable: true, running: 0 },
          workers: [],
        }),
        HELPERS_ON,
      ),
    },
  },
  {
    surface: "System",
    state: "One worker",
    section: "workers",
    note: "One worker is connected and reachable, with no others set up.",
    replies: {
      "GET /api/system": systemReply(status({ workers: ONE_WORKER }), HELPERS_ON),
    },
  },
  {
    surface: "System",
    state: "Many workers",
    section: "workers",
    note: "Twelve workers are connected, some reachable, one not reachable and one not checked.",
    replies: {
      "GET /api/system": systemReply(status({ workers: MANY_WORKERS }), HELPERS_ON),
    },
  },
  {
    surface: "System",
    state: "Long names",
    section: "workers",
    note: "A worker with a long name and long kinds, so both wrap on a phone.",
    replies: {
      "GET /api/system": systemReply(status({ workers: LONG_WORKERS }), HELPERS_ON),
    },
  },
  {
    surface: "System",
    state: "Workshop not set up",
    note: "The helper link is off, so the Workshop has nothing set up yet.",
    replies: {
      "GET /api/system": systemReply(
        status({
          workshop: { configured: false, reachable: null, running: null },
          notices: { configured: false, devices: 0 },
          factory: { configured: false },
        }),
        HELPERS_OFF,
      ),
    },
  },
  {
    surface: "System",
    state: "Chat model unreachable",
    note: "A chat model is named but it did not answer its check.",
    replies: {
      "GET /api/system": systemReply(
        status({ chatModel: { name: "qwen-local", reachable: false } }),
        HELPERS_ON,
      ),
    },
  },
  {
    surface: "System",
    state: "No chat model",
    note: "No chat model is named, so the Local AI stands among what is not turned on.",
    replies: {
      "GET /api/system": systemReply(
        status({ chatModel: { name: null, reachable: null } }),
        HELPERS_ON,
      ),
    },
  },
  {
    surface: "System",
    state: "Not checked yet",
    note: "The chat model, the Workshop and the worker have not been checked yet, so their rows say not known.",
    replies: {
      "GET /api/system": systemReply(
        status({
          chatModel: { name: "qwen-local", reachable: null },
          workshop: { configured: true, reachable: null, running: null },
          workers: [
            { name: "research-1", kinds: ["research"], reachable: null, checkedAt: null },
          ],
        }),
        HELPERS_ON,
      ),
    },
  },
  {
    surface: "System",
    state: "Record problem",
    note: "The record has a problem, with the reason shown in its status row.",
    replies: {
      "GET /api/system": systemReply(
        status({
          record: "problem",
          recordReason: "The record's tables are missing.",
        }),
        HELPERS_ON,
      ),
    },
  },
  {
    surface: "System",
    state: "Overview, needs a look",
    note: "The chat model is not answering and one worker cannot be reached, with notices not turned on.",
    replies: {
      "GET /api/system": systemReply(
        status({
          chatModel: { name: "qwen-local", reachable: false },
          notices: { configured: false, devices: 0 },
          workers: [
            { name: "research-1", kinds: ["research"], reachable: true, checkedAt: hoursAgo(0) },
            { name: "build-2", kinds: ["build"], reachable: false, checkedAt: hoursAgo(0) },
          ],
        }),
        HELPERS_ON,
      ),
    },
  },
  {
    surface: "System",
    state: "Many things to look at",
    note: "Five workers cannot be reached, so the sentence counts them and the Workers page lists them.",
    replies: {
      "GET /api/system": systemReply(status({ workers: lostWorkers(5) }), HELPERS_ON),
    },
  },
  {
    surface: "System",
    state: "Settings",
    section: "settings",
    settingName: "AGNTI_DATA_DIR",
    note: "The settings page, with every group, each setting, and one configuration-file row showing how to change it.",
    replies: {
      "GET /api/system": systemReply(status(), HELPERS_ON),
    },
  },
  {
    surface: "System",
    state: "Nothing found",
    section: "settings",
    note: "The settings page after a search that matches no setting.",
    replies: {
      "GET /api/system": systemReply(
        status({ notices: { configured: true, devices: 3 } }),
        HELPERS_ON,
      ),
    },
  },
  {
    surface: "System",
    state: "Workers",
    section: "workers",
    note: "The workers page, with two workers and one of them not reachable.",
    replies: {
      "GET /api/system": systemReply(
        status({
          workers: [
            { name: "research-1", kinds: ["research"], reachable: true, checkedAt: hoursAgo(0) },
            { name: "build-2", kinds: ["build"], reachable: false, checkedAt: hoursAgo(0) },
          ],
        }),
        HELPERS_ON,
      ),
    },
  },
  {
    surface: "System",
    state: "Nothing turned on yet",
    note: "A new AGNTI: only the notes are there, and each part that could run has its button.",
    replies: {
      "GET /api/system": systemReply(status({ chatModel: { name: null, reachable: null }, notices: { configured: false, devices: 0 }, workshop: { configured: false, reachable: null, running: null }, lastBackup: null }), HELPERS_OFF),
    },
  },
  {
    surface: "System",
    state: "Error",
    note: "The system status and settings could not be loaded from the Record machine.",
    replies: {
      "GET /api/system": errorReply("The system status could not be loaded."),
    },
  },
  {
    surface: "System",
    state: "Offline",
    note: "The System screen with no connection.",
    replies: {
      "GET /api/system": { fail: true },
    },
  },
];

export const notesStates: GalleryState[] = [
  ["Your notes", "A copy each night on this computer, a disk that could be chosen, and no other app let in.", copies(), appsStatus({ on: false, reason: "switched off", readsToday: 0, lastReadAt: null })],
  ["Your notes, before the first copy", "Nothing was copied yet, and no other disk is there.", copies({ lastAt: null, copies: 0, disks: [] }), appsStatus({ on: false, reason: "switched off", readsToday: 0, lastReadAt: null })],
  ["Your notes, on another disk too", "A disk is chosen, and another app may read.", copies({ other: { disk: "/Volumes/Garden", name: "Garden", here: true, lastAt: hoursAgo(6), problem: null, copies: 9 } }), appsStatus()],
  ["Your notes, the disk is not there", "The chosen disk could not be written to, and the other app was let in by the settings file.", copies({ other: { disk: "/Volumes/Garden", name: "Garden", here: false, lastAt: hoursAgo(120), problem: "The disk isn't connected.", copies: 9 } }), appsStatus({ byFile: true, offers: "all" })],
  ["Your notes, could not load", "The page offers Try again.", errorReply("The copies could not be read."), appsStatus()],
].map(([state, note, backups, apps]) => ({ surface: "System", state: state as string, note: note as string, section: "notes", replies: { "GET /api/system": systemReply(status(), HELPERS_ON), "GET /api/backups": backups as Reply, "GET /api/mcp/status": apps as Reply } }));

export const allStates: GalleryState[] = [
  ...states.filter((state) => state.state !== "Error" && state.state !== "Offline"),
  ...notesStates,
  ...states.filter((state) => state.state === "Error" || state.state === "Offline"),
];
