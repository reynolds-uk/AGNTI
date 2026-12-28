// The System screen in every state, with made-up status and settings.
import type { SystemSection } from "../system-hub-model.ts";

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

const LOADED_AT = new Date();
const HOUR_MS = 60 * 60_000;

function hoursAgo(hours: number): string {
  return new Date(LOADED_AT.getTime() - hours * HOUR_MS).toISOString();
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
    group: "record",
    what: "The folder that holds the record and the sign-in code.",
    type: "path",
    value: "/srv/agnti/record",
    isSet: true,
  }),
  setting({
    name: "AGNTI_HOST",
    group: "record",
    what: "The network address the server listens on.",
    type: "address",
    default: "127.0.0.1",
  }),
  setting({
    name: "AGNTI_PORT",
    group: "record",
    what: "The network port the server listens on.",
    type: "number",
    min: 1,
    max: 65535,
    default: "4317",
    value: "4317",
    isSet: true,
  }),
  setting({
    name: "AGNTI_MODEL",
    group: "chat",
    what: "The name of the chat model; chat is off when this is empty.",
    type: "text",
    value: "qwen-local",
    isSet: true,
  }),
  setting({
    name: "AGNTI_MODEL_URL",
    group: "chat",
    what: "The web address of the chat model on this machine.",
    type: "address",
    default: "http://model.test:11434",
  }),
  setting({
    name: "AGNTI_MODEL_TIMEOUT_MS",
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
    group: "jobs",
    what: "The path of the file that says which model job types should use.",
    type: "path",
  }),
  setting({
    name: "AGNTI_WORKERS",
    group: "jobs",
    what: "The folder that holds the worker profiles, one JSON file per worker. For example, research-1.json holds {\"profileVersion\":1,\"id\":\"research-1\",\"role\":\"Researcher\",\"lane\":\"research\",\"adapter\":\"local-worker\",\"model\":null,\"budgetPence\":250,\"timeLimitSeconds\":300,\"mayAskFor\":[\"more-time\",\"a-decision\"]}.",
    type: "path",
    value: "/srv/agnti/workers",
    isSet: true,
  }),
  setting({
    name: "AGNTI_JOB_MODELS",
    group: "jobs",
    what: "The model names a job may use, separated by commas.",
    type: "list",
    value: "qwen-local, small-local",
    isSet: true,
  }),
  setting({
    name: "AGNTI_JOB_TIME_LIMIT_S",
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
    group: "notices",
    what: "The web address phone notices are sent to; notices are off when this is empty.",
    type: "address",
    value: "https://push.test/AgntiNotices",
    isSet: true,
  }),
  setting({
    name: "AGNTI_SECURE",
    group: "sign-in",
    what: "Keeps the sign-in cookie to encrypted connections only.",
    type: "boolean",
    default: "off",
  }),
  setting({
    name: "AGNTI_ORIGINS",
    group: "sign-in",
    what: "The extra web addresses allowed to make changes when a proxy rewrites the server's own address.",
    type: "list",
  }),
  setting({
    name: "AGNTI_RP_ID",
    group: "sign-in",
    what: "The name Face ID and Touch ID use for this site.",
    type: "text",
    value: "agnti.test",
    isSet: true,
  }),
  setting({
    name: "AGNTI_MODEL_MAX_TOKENS",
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
    group: "other",
    what: "The release name shown in the account sheet.",
    type: "text",
    value: "2026.12.24",
    isSet: true,
  }),
  setting({
    name: "AGNTI_FACTORY_FILE",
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
    group: "workshop",
    what: "The web address of the Workshop helper; the link is off when this is empty.",
    type: "address",
    value: "https://workshop.test/helper",
    isSet: true,
  }),
  setting({
    name: "AGNTI_HELPER_TOKEN_PATH",
    group: "workshop",
    what: "The path of the private file that holds the key the server uses to reach the Workshop helper.",
    type: "path",
    secret: true,
    isSet: true,
  }),
];

const HELPERS_OFF: Setting[] = [
  ...BASE_SETTINGS,
  setting({
    name: "AGNTI_HELPER_URL",
    group: "workshop",
    what: "The web address of the Workshop helper; the link is off when this is empty.",
    type: "address",
  }),
  setting({
    name: "AGNTI_HELPER_TOKEN_PATH",
    group: "workshop",
    what: "The path of the private file that holds the key the server uses to reach the Workshop helper.",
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

function systemReply(value: SystemStatus, settings: Setting[]): Reply {
  return { status: 200, body: { status: value, settings, parts: partsFor(value, settings) } };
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
    note: "Everything is connected: the record is sound, the chat model answers, the Workshop is reachable and the last backup is recent.",
    replies: {
      "GET /api/system": systemReply(status(), HELPERS_ON),
    },
  },
  {
    surface: "System",
    state: "Two problems",
    lead: true,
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
    state: "Checklist half done",
    note: "Three set-up steps are done, two need a step and one cannot be known from the status.",
    replies: {
      "GET /api/system": systemReply(
        status({
          workshop: { configured: true, reachable: false, running: 0 },
          notices: { configured: false, devices: 0 },
        }),
        HELPERS_ON,
      ),
    },
  },
  {
    surface: "System",
    state: "Editing a number",
    note: "An editable whole-number setting with its field open for a new value.",
    replies: {
      "GET /api/system": systemReply(status(), HELPERS_ON),
    },
  },
  {
    surface: "System",
    state: "Value out of range",
    note: "The field says the number is outside the setting's range, so nothing is sent.",
    replies: {
      "GET /api/system": systemReply(status(), HELPERS_ON),
    },
  },
  {
    surface: "System",
    state: "Saving",
    note: "The new number is on its way to the Record machine.",
    replies: {
      "GET /api/system": systemReply(status(), HELPERS_ON),
      [`PUT /api/system/settings/${EDIT_SETTING}`]: { wait: true },
    },
  },
  {
    surface: "System",
    state: "Saved",
    note: "The new number was saved and the live region announces it.",
    replies: {
      "GET /api/system": systemReply(status(), HELPERS_ON),
      [`PUT /api/system/settings/${EDIT_SETTING}`]: { status: 200, body: EDIT_CHANGED },
    },
  },
  {
    surface: "System",
    state: "Refused by the server",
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
    note: "No worker profiles are set up, so the System screen says jobs cannot run yet.",
    replies: {
      "GET /api/system": systemReply(status({ workers: [] }), HELPERS_ON),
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
    note: "The chat model is not answering and one worker cannot be reached, with two set-up steps still to do.",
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
    state: "Set-up checklist",
    section: "setup",
    note: "The set-up checklist page, with every step and the next thing to do.",
    replies: {
      "GET /api/system": systemReply(status(), HELPERS_ON),
    },
  },
  {
    surface: "System",
    state: "Settings",
    section: "settings",
    note: "The settings page, with every group and each setting.",
    replies: {
      "GET /api/system": systemReply(status(), HELPERS_ON),
    },
  },
  {
    surface: "System",
    state: "Status",
    section: "health",
    note: "The status page, with every row of the check.",
    replies: {
      "GET /api/system": systemReply(status(), HELPERS_ON),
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
    state: "How this is put together",
    section: "parts",
    note: "The page saying how the machine is put together, part by part.",
    replies: {
      "GET /api/system": systemReply(status(), HELPERS_ON),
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
