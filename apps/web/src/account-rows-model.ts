// The Account sheet's rows: every row in reading order with what it is.
function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  try {
    return !Array.isArray(value);
  } catch {
    return false;
  }
}

function readField(value: unknown, key: string): unknown {
  if (!isRecord(value)) return undefined;
  try {
    if (!Object.hasOwn(value, key)) return undefined;
    return value[key];
  } catch {
    return undefined;
  }
}

export type AccountRowId =
  | "appearance"
  | "notices"
  | "schedules"
  | "model-rules"
  | "workers"
  | "system"
  | "install"
  | "shortcuts"
  | "device";

export interface FrameAccountRow {
  id: AccountRowId;
  title: string;
  line: string;
  /** Shown on a desk only. */
  deskOnly: boolean;
  /** Shown only when putting AGNTI on the home screen applies. */
  needsInstall: boolean;
}

/** The Account sheet in one place: every row in reading order with what it is. */
export const FRAME_ACCOUNT_ROWS: readonly FrameAccountRow[] = [
  {
    id: "appearance",
    title: "Appearance",
    line: "Light, dark or the system theme, and the running version.",
    deskOnly: false,
    needsInstall: false,
  },
  {
    id: "notices",
    title: "Notices",
    line: "Send a test notice to your phone.",
    deskOnly: false,
    needsInstall: false,
  },
  {
    id: "schedules",
    title: "Schedules",
    line: "Jobs that start by themselves at a set time.",
    deskOnly: false,
    needsInstall: false,
  },
  {
    id: "model-rules",
    title: "Model rules",
    line: "Which model each job may use.",
    deskOnly: false,
    needsInstall: false,
  },
  {
    id: "workers",
    title: "Workers",
    line: "Which workers a job can run as.",
    deskOnly: false,
    needsInstall: false,
  },
  {
    id: "system",
    title: "System",
    line: "Status and settings for the Record machine.",
    deskOnly: false,
    needsInstall: false,
  },
  {
    id: "install",
    title: "Put AGNTI on your home screen",
    line: "Open it like an app and get phone notices.",
    deskOnly: false,
    needsInstall: true,
  },
  {
    id: "shortcuts",
    title: "Shortcuts",
    line: "Keys that move around the app on a desk.",
    deskOnly: true,
    needsInstall: false,
  },
  {
    id: "device",
    title: "This device and sign out",
    line: "Set up Face ID or Touch ID, or sign out.",
    deskOnly: false,
    needsInstall: false,
  },
];

/** The Account sheet's rows for this layout, in order, with the conditional rows applied. */
export function accountSheetRows(input: unknown = {}): FrameAccountRow[] {
  const desk = readField(input, "desk") === true;
  const install = readField(input, "install") === true;
  return FRAME_ACCOUNT_ROWS
    .filter((row) => (!row.deskOnly || desk) && (!row.needsInstall || install))
    .map((row) => ({ ...row }));
}

export const accountRows = accountSheetRows;
