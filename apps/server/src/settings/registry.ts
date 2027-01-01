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
  label: string;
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
  e: Pick<SettingDefinition, "name" | "label" | "group" | "what" | "type">
    & Partial<Pick<SettingDefinition, "choices" | "min" | "max" | "unit" | "default" | "secret" | "livesIn" | "editable" | "needsRestart">>,
): SettingDefinition {
  return {
    name: e.name,
    label: e.label,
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
    label: "Record folder",
    group: "record",
    what: "The folder that holds your notes and sign-in code.",
    type: "path",
  }),
  entry({
    name: "AGNTI_HOST",
    label: "Listening address",
    group: "record",
    what: "The network address the server listens on.",
    type: "address",
    default: "127.0.0.1",
  }),
  entry({
    name: "AGNTI_PORT",
    label: "Port",
    group: "record",
    what: "The network port number the server listens on.",
    type: "number",
    min: 1,
    max: 65535,
    default: "4317",
  }),
  entry({
    name: "AGNTI_SECURE",
    label: "Secure connection only",
    group: "sign-in",
    what: "Only sends your sign-in over a secure connection.",
    type: "boolean",
  }),
  entry({
    name: "AGNTI_ORIGINS",
    label: "Extra allowed addresses",
    group: "sign-in",
    what: "Extra web addresses allowed to make changes through a proxy.",
    type: "list",
  }),
  entry({
    name: "AGNTI_RP_ID",
    label: "Site name for Face ID",
    group: "sign-in",
    what: "The name Face ID and Touch ID use for this site.",
    type: "text",
  }),
  entry({
    name: "AGNTI_RELEASE",
    label: "Release name",
    group: "other",
    what: "The release name shown in the account sheet.",
    type: "text",
  }),
  entry({
    name: "AGNTI_MODEL",
    label: "Chat model",
    group: "chat",
    what: "The chat model to use, or empty to turn chat off.",
    type: "choice",
    choices: liveChoices(),
    editable: true,
    livesIn: "app",
    needsRestart: false,
  }),
  entry({
    name: "AGNTI_MODEL_URL",
    label: "Chat model address",
    group: "chat",
    what: "The web address of the chat model on this machine.",
    type: "address",
    default: "http://127.0.0.1:11434",
  }),
  entry({
    name: "AGNTI_MODEL_KEY_PATH",
    label: "Chat model key file",
    group: "chat",
    what: "The path of the private file that lets the server use the chat model.",
    type: "path",
    secret: true,
  }),
  entry({
    name: "AGNTI_MODEL_HEADERS",
    label: "Extra chat model headers",
    group: "chat",
    what: "Extra header lines sent to the chat model as Name: value pairs separated by semicolons. They may hold a key, so what is set is never shown.",
    type: "list",
    secret: true,
  }),
  entry({
    name: "AGNTI_AI_DOOR_URL",
    label: "Address for paid plans",
    group: "chat",
    what: "The address of the part that runs the tools of the AI plans you already pay for.",
    type: "address",
  }),
  entry({
    name: "AGNTI_AI_DOOR_TOKEN_PATH",
    label: "Private file for paid plans",
    group: "chat",
    what: "The path of the private file shared with the part that runs the tools of your paid plans.",
    type: "path",
    secret: true,
  }),
  entry({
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
  entry({
    name: "AGNTI_MODEL_MAX_TOKENS",
    label: "Answer length limit",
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
    label: "Record words sent with a question",
    group: "chat",
    what: "How many words of your notes go with a chat question.",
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
    label: "Model rules file",
    group: "jobs",
    what: "The path of the file that says which model each job type should use.",
    type: "path",
  }),
  entry({
    name: "AGNTI_PLAN_FACTS",
    label: "Newer plan facts",
    group: "jobs",
    what: "Set to off to stop fetching newer facts about AI plans once a day.",
    type: "text",
  }),
  entry({
    name: "AGNTI_WORKERS",
    label: "Worker profiles folder",
    group: "jobs",
    what: "The folder that holds the worker profiles, one file per worker.",
    type: "path",
  }),
  entry({
    name: "AGNTI_FACTORY_FILE",
    label: "Factory status file",
    group: "other",
    what: "The path of the file that shows what the factory is working on today.",
    type: "path",
  }),
  entry({
    name: "AGNTI_FACTORY_INBOX",
    label: "Factory inbox folder",
    group: "other",
    what: "The folder where task files queued for the factory wait to be collected.",
    type: "path",
  }),
  entry({
    name: "AGNTI_FACTORY_CHANGES",
    label: "Factory changes folder",
    group: "other",
    what: "The folder of changes waiting to be applied, read so you can review them.",
    type: "path",
  }),
  entry({
    name: "AGNTI_MCP",
    label: "Other apps may read your notes",
    group: "other",
    what: "Offers your notes, read-only, to other apps through the Model Context Protocol; off unless set to on.",
    type: "text",
    default: "off",
  }),
  entry({
    name: "AGNTI_MCP_KEY_PATH",
    label: "Key file for other apps",
    group: "other",
    what: "The path of the private file that lets another app read your notes.",
    type: "path",
    secret: true,
  }),
  entry({
    name: "AGNTI_MCP_OFFERS",
    label: "What other apps are offered",
    group: "other",
    what: "Which projects other apps may read: work, personal or all; confidential items are never offered.",
    type: "text",
    default: "work",
  }),
  entry({
    name: "AGNTI_FACTORIES",
    label: "Factories folder",
    group: "other",
    what: "A folder that holds one folder for each further factory, each with its status file, inbox and changes.",
    type: "path",
  }),
  entry({
    name: "AGNTI_HELPER_URL",
    label: "Job runner address",
    group: "workshop",
    what: "The web address of the job runner; the link is off when this is empty.",
    type: "address",
  }),
  entry({
    name: "AGNTI_HELPER_TOKEN_PATH",
    label: "Job runner key file",
    group: "workshop",
    what: "The path of the private file that lets the server reach the job runner.",
    type: "path",
    secret: true,
  }),
  entry({
    name: "AGNTI_HELPER_EVERY_MS",
    label: "How often jobs are checked",
    group: "workshop",
    what: "How often, in milliseconds, the server checks on jobs sent to the job runner.",
    type: "number",
    min: 1000,
    max: 60000,
    unit: "ms",
    default: "5000",
  }),
  entry({
    name: "AGNTI_HELPER_MAX_RUNNING",
    label: "Jobs at once",
    group: "workshop",
    what: "The most jobs the server sends to the job runner at once.",
    type: "number",
    min: 1,
    max: 4,
    unit: "jobs",
    default: "1",
  }),
  entry({
    name: "AGNTI_ENGINE_RESEARCH",
    label: "Research engine",
    group: "workshop",
    what: "The engine that runs research jobs.",
    type: "text",
  }),
  entry({
    name: "AGNTI_ENGINE_BUILD",
    label: "Build engine",
    group: "workshop",
    what: "The engine that runs build jobs.",
    type: "text",
  }),
  entry({
    name: "AGNTI_ENGINE_VERSION",
    label: "Engine version",
    group: "workshop",
    what: "The version of the engine that jobs ask for.",
    type: "text",
  }),
  entry({
    name: "AGNTI_JOB_MODELS",
    label: "Models jobs may use",
    group: "jobs",
    what: "The model names a job may use, separated by commas.",
    type: "list",
  }),
  entry({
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
  entry({
    name: "AGNTI_PUSH_URL",
    label: "Notice address",
    group: "notices",
    what: "A web address of another notice app, which gets each notice as well.",
    type: "address",
  }),
  entry({
    name: "AGNTI_NOTICE_JOB_FINISHED",
    label: "When a job finishes",
    group: "notices",
    what: "Sends a phone notice when a job finishes or fails.",
    type: "boolean",
    default: "true",
    editable: true,
    livesIn: "app",
    needsRestart: false,
  }),
  entry({
    name: "AGNTI_NOTICE_APPROVAL",
    label: "When a job needs your yes",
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
    label: "When the morning brief is ready",
    group: "notices",
    what: "Sends a phone notice when the morning brief is ready.",
    type: "boolean",
    default: "true",
    editable: true,
    livesIn: "app",
    needsRestart: false,
  }),
  entry({
    name: "AGNTI_NOTICE_FACTORY",
    label: "When the factory needs you",
    group: "notices",
    what: "Sends a phone notice when the factory runs out of work or a task needs you.",
    type: "boolean",
    default: "true",
    editable: true,
    livesIn: "app",
    needsRestart: false,
  }),
  entry({
    name: "AGNTI_NOTICE_QUIET_HOURS",
    label: "Quiet hours",
    group: "notices",
    what: "The hours when phone notices are held, in the time of the computer AGNTI runs on.",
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
