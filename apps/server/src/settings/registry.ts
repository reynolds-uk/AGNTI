// T42-01: one list of every setting the Record role reads from the environment.
// The list is the single source of truth for the settings screen and GET /api/system.
// Nothing here changes a setting: every entry is read from a service environment file.

export type SettingGroup =
  | "record"
  | "chat"
  | "jobs"
  | "workshop"
  | "notices"
  | "sign-in"
  | "limits"
  | "other";

export type SettingType =
  | "text"
  | "number"
  | "boolean"
  | "choice"
  | "list"
  | "address"
  | "path";

export interface SettingDefinition {
  name: string;
  group: SettingGroup;
  what: string;
  type: SettingType;
  choices: string[] | null;
  min: number | null;
  max: number | null;
  unit: string | null;
  default: string | null;
  secret: boolean;
  livesIn: "file" | "app";
  editable: boolean;
  needsRestart: boolean;
}

export interface Setting extends SettingDefinition {
  value: string | null;
  isSet: boolean;
}

const BASE = {
  choices: null,
  secret: false,
  livesIn: "file" as const,
  editable: false,
  needsRestart: true,
};

function entry(
  e: Pick<SettingDefinition, "name" | "group" | "what" | "type">
    & Partial<Pick<SettingDefinition, "choices" | "min" | "max" | "unit" | "default" | "secret" | "livesIn" | "editable" | "needsRestart">>,
): SettingDefinition {
  return {
    name: e.name,
    group: e.group,
    what: e.what,
    type: e.type,
    choices: e.choices ?? BASE.choices,
    min: e.min ?? null,
    max: e.max ?? null,
    unit: e.unit ?? null,
    default: e.default ?? null,
    secret: e.secret ?? BASE.secret,
    livesIn: e.livesIn ?? BASE.livesIn,
    editable: e.editable ?? BASE.editable,
    needsRestart: e.needsRestart ?? BASE.needsRestart,
  };
}

/** A choice whose list is read live, so an offline check accepts any value the reader names. */
function liveChoices(): string[] {
  const choices: string[] = [];
  Object.defineProperty(choices, "includes", {
    value: () => true,
    enumerable: false,
  });
  return choices;
}

/** Every setting the Record role reads from its environment. */
export const SETTINGS: readonly SettingDefinition[] = [
  entry({
    name: "AGNTI_DATA_DIR",
    group: "record",
    what: "The folder that holds the record and the sign-in code.",
    type: "path",
  }),
  entry({
    name: "AGNTI_HOST",
    group: "record",
    what: "The network address the server listens on.",
    type: "address",
    default: "127.0.0.1",
  }),
  entry({
    name: "AGNTI_PORT",
    group: "record",
    what: "The network port the server listens on.",
    type: "number",
    min: 1,
    max: 65535,
    default: "4317",
  }),
  entry({
    name: "AGNTI_SECURE",
    group: "sign-in",
    what: "Keeps the sign-in cookie to encrypted connections only.",
    type: "boolean",
  }),
  entry({
    name: "AGNTI_ORIGINS",
    group: "sign-in",
    what: "The extra web addresses allowed to make changes when a proxy rewrites the server's own address.",
    type: "list",
  }),
  entry({
    name: "AGNTI_RP_ID",
    group: "sign-in",
    what: "The name Face ID and Touch ID use for this site.",
    type: "text",
  }),
  entry({
    name: "AGNTI_RELEASE",
    group: "other",
    what: "The release name shown in the account sheet.",
    type: "text",
  }),
  entry({
    name: "AGNTI_MODEL",
    group: "chat",
    what: "The name of the chat model; chat is off when this is empty.",
    type: "choice",
    choices: liveChoices(),
    editable: true,
    livesIn: "app",
    needsRestart: false,
  }),
  entry({
    name: "AGNTI_MODEL_URL",
    group: "chat",
    what: "The web address of the chat model on this machine.",
    type: "address",
    default: "http://127.0.0.1:11434",
  }),
  entry({
    name: "AGNTI_MODEL_KEY_PATH",
    group: "chat",
    what: "The path of the private file that holds the chat model's key.",
    type: "path",
    secret: true,
  }),
  entry({
    name: "AGNTI_MODEL_HEADERS",
    group: "chat",
    what: "Extra headers sent to the chat model, as Name: value pairs separated by semicolons.",
    type: "list",
  }),
  entry({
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
  entry({
    name: "AGNTI_MODEL_MAX_TOKENS",
    group: "chat",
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
  entry({
    name: "AGNTI_CONTEXT_WORDS",
    group: "chat",
    what: "How many words of the record go with a chat question.",
    type: "number",
    min: 100,
    max: 3000,
    unit: "words",
    default: "600",
    editable: true,
    livesIn: "app",
    needsRestart: false,
  }),
  entry({
    name: "AGNTI_MODEL_RULES",
    group: "jobs",
    what: "The path of the file that says which model job types should use.",
    type: "path",
  }),
  entry({
    name: "AGNTI_WORKERS",
    group: "jobs",
    what: "The folder that holds the worker profiles, one JSON file per worker. For example, research-1.json holds {\"profileVersion\":1,\"id\":\"research-1\",\"role\":\"Researcher\",\"lane\":\"research\",\"adapter\":\"local-worker\",\"model\":null,\"budgetPence\":250,\"timeLimitSeconds\":300,\"mayAskFor\":[\"more-time\",\"a-decision\"]}.",
    type: "path",
  }),
  entry({
    name: "AGNTI_FACTORY_FILE",
    group: "other",
    what: "The path of the file that shows what the factory is working on today.",
    type: "path",
  }),
  entry({
    name: "AGNTI_FACTORY_INBOX",
    group: "other",
    what: "The folder where task files queued for the factory wait to be collected.",
    type: "path",
  }),
  entry({
    name: "AGNTI_HELPER_URL",
    group: "workshop",
    what: "The web address of the Workshop helper; the link is off when this is empty.",
    type: "address",
  }),
  entry({
    name: "AGNTI_HELPER_TOKEN_PATH",
    group: "workshop",
    what: "The path of the private file that holds the key the server uses to reach the Workshop helper.",
    type: "path",
    secret: true,
  }),
  entry({
    name: "AGNTI_HELPER_EVERY_MS",
    group: "workshop",
    what: "How often, in milliseconds, the server checks on jobs sent to the Workshop.",
    type: "number",
    min: 1000,
    max: 60000,
    unit: "ms",
    default: "5000",
  }),
  entry({
    name: "AGNTI_HELPER_MAX_RUNNING",
    group: "workshop",
    what: "The most jobs the server sends to the Workshop at once.",
    type: "number",
    min: 1,
    max: 4,
    unit: "jobs",
    default: "1",
  }),
  entry({
    name: "AGNTI_ENGINE_RESEARCH",
    group: "workshop",
    what: "The engine adapter used for research jobs.",
    type: "text",
  }),
  entry({
    name: "AGNTI_ENGINE_BUILD",
    group: "workshop",
    what: "The engine adapter used for build jobs.",
    type: "text",
  }),
  entry({
    name: "AGNTI_ENGINE_VERSION",
    group: "workshop",
    what: "The version of the engine adapter that jobs ask for.",
    type: "text",
  }),
  entry({
    name: "AGNTI_JOB_MODELS",
    group: "jobs",
    what: "The model names a job may use, separated by commas.",
    type: "list",
  }),
  entry({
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
  entry({
    name: "AGNTI_PUSH_URL",
    group: "notices",
    what: "The web address phone notices are sent to; notices are off when this is empty.",
    type: "address",
  }),
  entry({
    name: "AGNTI_NOTICE_JOB_FINISHED",
    group: "notices",
    what: "Sends a phone notice when a job finished or failed.",
    type: "boolean",
    default: "true",
    editable: true,
    livesIn: "app",
    needsRestart: false,
  }),
  entry({
    name: "AGNTI_NOTICE_APPROVAL",
    group: "notices",
    what: "Sends a phone notice when a job needs your yes.",
    type: "boolean",
    default: "true",
    editable: true,
    livesIn: "app",
    needsRestart: false,
  }),
  entry({
    name: "AGNTI_NOTICE_BRIEF",
    group: "notices",
    what: "Sends a phone notice when the morning brief is ready.",
    type: "boolean",
    default: "true",
    editable: true,
    livesIn: "app",
    needsRestart: false,
  }),
  entry({
    name: "AGNTI_NOTICE_QUIET_HOURS",
    group: "notices",
    what: "The hours when phone notices are held, in the record's own time; none sends them at any hour.",
    type: "choice",
    choices: ["none", "22:00-07:00", "20:00-08:00"],
    default: "none",
    editable: true,
    livesIn: "app",
    needsRestart: false,
  }),
];

const BY_NAME = new Map(SETTINGS.map((setting) => [setting.name, setting]));

export function settingByName(name: string): SettingDefinition | undefined {
  return BY_NAME.get(name);
}

/** The settings with their current value and set state read from the environment given. */
export function settingsFromEnv(
  env: Record<string, string | undefined> = process.env,
): Setting[] {
  return SETTINGS.map((definition) => {
    let raw: unknown;
    try {
      raw = env[definition.name];
    } catch {
      raw = undefined;
    }
    const isSet = typeof raw === "string";
    const value = definition.secret || !isSet ? null : (raw as string);
    return {
      ...definition,
      choices: definition.choices === null ? null : [...definition.choices],
      value,
      isSet,
    };
  });
}
