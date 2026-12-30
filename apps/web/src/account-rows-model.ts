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
  | "attention"
  | "appearance"
  | "notices"
  | "schedules"
  | "model-rules"
  | "workers"
  | "marked-wrong"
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
  /** True for the row that carries the same dot as the account button. */
  attention?: boolean;
}

/** The Account sheet in one place: every row in reading order with what it is. */
export const FRAME_ACCOUNT_ROWS: readonly FrameAccountRow[] = [
  {
    id: "system",
    title: "System",
    line: "Your AIs, calendars and mail, and how it is doing.",
    deskOnly: false,
    needsInstall: false,
  },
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

const FOR_JOBS: ReadonlySet<AccountRowId> = new Set(["schedules", "model-rules", "workers"]);

/** The Marked wrong row, shown after Workers, or after Notices where there are none: what was said was wrong, until settled. */
export const MARKED_WRONG_ROW: FrameAccountRow = {
  id: "marked-wrong",
  title: "Marked wrong",
  line: "What you said was wrong, until it is settled.",
  deskOnly: false,
  needsInstall: false,
};

/** The Account sheet's rows with Marked wrong placed after Workers. */
export function accountRowsWithMarkedWrong(rows: readonly FrameAccountRow[]): FrameAccountRow[] {
  const out = rows.map((row) => ({ ...row }));
  if (out.some((row) => row.id === "marked-wrong")) return out;
  const after = Math.max(out.findIndex((row) => row.id === "workers"), out.findIndex((row) => row.id === "notices"));
  if (after === -1) return out;
  out.splice(after + 1, 0, { ...MARKED_WRONG_ROW });
  return out;
}

/** The first row while the account button carries its dot: the same words, opening System where the thing is. */
function attentionRow(words: string): FrameAccountRow {
  return {
    id: "attention",
    title: words,
    line: "Open System to see it.",
    deskOnly: false,
    needsInstall: false,
    attention: true,
  };
}

/** The Account sheet's rows for this layout, in order, with the conditional rows applied. */
export function accountSheetRows(input: unknown = {}): FrameAccountRow[] {
  const desk = readField(input, "desk") === true;
  const install = readField(input, "install") === true;
  // What is about jobs on another computer has a place here only where there is one.
  const jobs = readField(input, "jobs") !== false;
  const attention = readField(input, "attention");
  const words = typeof attention === "string" ? attention.trim() : "";
  const rows = FRAME_ACCOUNT_ROWS
    .filter((row) => (!row.deskOnly || desk) && (!row.needsInstall || install) && (jobs || !FOR_JOBS.has(row.id)))
    .map((row) => ({ ...row }));
  return words === "" ? rows : [attentionRow(words), ...rows];
}

export const accountRows = accountSheetRows;
