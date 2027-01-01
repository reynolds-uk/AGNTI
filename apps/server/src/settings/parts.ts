// T46-05: how this AGNTI is put together: the open-source part behind each role,
// what AGNTI adds on top, and whether each is on, off, not set up or not known here.
import type { Setting } from "./registry.ts";

export const PART_ROLES = [
  "Record",
  "Chat model",
  "Workshop",
  "Spend gateway",
  "Private link",
  "Backups",
  "Phone notices",
] as const;

export type PartRole = (typeof PART_ROLES)[number];
export type PartState = "on" | "off" | "not set up" | "not known";

export interface PartData {
  role: PartRole;
  does: string;
  builtOn: string;
  adds: string;
}

export interface SystemPart extends PartData {
  state: PartState;
}

export interface PartStatus {
  record?: "ok" | "problem" | null;
  chatModel?: { name?: string | null; reachable?: boolean | null } | null;
  workshop?: { configured?: boolean; reachable?: boolean | null; running?: number | null } | null;
  notices?: { configured?: boolean; devices?: number } | null;
  lastBackup?: string | null;
}

/** The seven parts, worded to agree with docs/site/src/content/docs/start/how-it-fits.md. */
export const PARTS: readonly PartData[] = [
  {
    role: "Record",
    does: "Keeps your notes, serves the app and its API, and answers Chat through the Chat model.",
    builtOn: "Node.js runs the server. SQLite, built into Node, stores the tables and runs full-text search. Your browser draws the app.",
    adds: "The record's own rules: items are never deleted, changes make a new item that supersedes the old, Undo keeps the item and marks it taken back, and every item keeps its source. Also the context builder, sign-in, same-origin checks, the job, approval and schedule stores, and the screens in apps/web.",
  },
  {
    role: "Chat model",
    does: "Turns a question and the notes found with it into an answer, on the same machine.",
    builtOn: "A local model server you run yourself and the model it serves. AGNTI does not install, start or provide either. It reaches the server at AGNTI_MODEL_URL on the /v1/chat/completions path.",
    adds: "The context builder picks notes from the record within a word budget, leaving out taken-back, superseded and confidential items. AGNTI adds the prompt, the citation rule, the streaming answer and source tags, the size and time limits, and the rule that the model must be on this machine. An answer is not kept in the record.",
  },
  {
    role: "Workshop",
    does: "Holds the helper, the sandbox settings and the gateway, to run jobs as separate job users and stop them.",
    builtOn: "The operating system gives each job its own user, launchd session and packet-filter firewall rules. A pinned sandbox runtime limits files and network. An agent engine speaks the Agent Client Protocol (ACP) over standard input and output.",
    adds: "The job manifest and its authority rules, the helper, the lease as a hard time limit, the verified stop, credential masking, one gateway key per job with a budget, and the gateway that reserves the worst case before forwarding and charges the real cost after.",
  },
  {
    role: "Spend gateway",
    does: "Checks one job's key, model, request size and budget before forwarding a model call, then charges the real cost after.",
    builtOn: "Node.js and its built-in HTTP server; AGNTI's own small gateway uses no packages and forwards to a local model server or a hosted model provider when one is chosen.",
    adds: "One gateway key per job with a budget, a pinned price table in whole pence per million tokens, a reserve of the worst case before forwarding, settlement to the real cost after, and logs without prompts or keys.",
  },
  {
    role: "Private link",
    does: "Carries jobs, checks, stops and redirects one way from the Record machine to the job runner.",
    builtOn: "Your private network and devices carry the link over HTTP. AGNTI does not set up a VPN or private network for you.",
    adds: "The one-way helper link with its own token file; the Record machine holds the token in memory, sends it on each request and never logs it.",
  },
  {
    role: "Backups",
    does: "Makes a whole, consistent copy of your notes that can be opened on its own, and checks it before writing a marker.",
    builtOn: "Node.js with its built-in SQLite; VACUUM INTO copies the open record while the server runs, and a launchd user agent example can run it nightly.",
    adds: "The backup command and its checks: free space, owner-only permissions, an integrity check of the copy, a marker beside the record that the System screen reads, and a restore command that checks first.",
  },
  {
    role: "Phone notices",
    does: "Sends a fixed notice to the devices it was turned on for when a job needs your yes, finishes or fails, carrying nothing from your notes.",
    builtOn: "The Web Push standard, with Node.js's built-in cryptography and HTTP client, over the push service of the browser's maker; or a service of your own at an https address you choose.",
    adds: "A key of its own, encryption that only your device can open, every notice of the same length, fixed titles, no job title, ask, result, money or record text, and a test notice that carries nothing from the record.",
  },
];

function settingIsSet(settings: readonly Setting[], name: string): boolean {
  const setting = settings.find((entry) => entry.name === name);
  return setting !== undefined && setting.isSet;
}

function settingValue(settings: readonly Setting[], name: string): string | null {
  const setting = settings.find((entry) => entry.name === name);
  if (setting === undefined) return null;
  const value = setting.secret ? null : setting.value ?? setting.default;
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text === "" ? null : text;
}

/** Whether one part is on, off, not set up or not known here, from the status and settings. */
export function partState(
  role: string,
  status: PartStatus,
  settings: readonly Setting[] = [],
): PartState {
  switch (role) {
    case "Record":
      if (status.record === "ok") return "on";
      if (status.record === "problem") return "off";
      return "not known";
    case "Chat model": {
      const chat = status.chatModel;
      if (!chat) return "not known";
      const name = typeof chat.name === "string" ? chat.name.trim() : "";
      if (name === "") return "not set up";
      if (chat.reachable === true) return "on";
      if (chat.reachable === false) return "off";
      return "not known";
    }
    case "Workshop": {
      const workshop = status.workshop;
      if (!workshop) return "not known";
      if (workshop.configured === false) return "not set up";
      if (workshop.configured !== true) return "not known";
      if (workshop.reachable === true) return "on";
      if (workshop.reachable === false) return "off";
      return "not known";
    }
    case "Spend gateway":
      // Built and tested, not switched on yet.
      return "off";
    case "Private link": {
      const workshop = status.workshop;
      const hasLinkSettings = settings.some((entry) => entry.name === "AGNTI_HELPER_URL");
      if (hasLinkSettings) {
        const url = settingValue(settings, "AGNTI_HELPER_URL");
        const token = settingIsSet(settings, "AGNTI_HELPER_TOKEN_PATH");
        if (url === null || !token) return "not set up";
      }
      if (!workshop) return "not known";
      if (!workshop.configured) return hasLinkSettings ? "off" : "not set up";
      if (workshop.reachable === true) return "on";
      if (workshop.reachable === false) return "off";
      return "not known";
    }
    case "Backups": {
      const backup = status.lastBackup;
      if (backup === undefined) return "not known";
      if (backup === null) return "not set up";
      if (typeof backup !== "string") return "not known";
      const text = backup.trim();
      if (text === "") return "not set up";
      if (!Number.isFinite(Date.parse(text))) return "not known";
      return "on";
    }
    case "Phone notices": {
      const notices = status.notices;
      if (!notices) return "not known";
      if (notices.configured === true) return "on";
      if (notices.configured === false) return "off";
      return "not known";
    }
    default:
      return "not known";
  }
}

/** Every part with what it does, what it is built on, what AGNTI adds and its state here. */
export function buildParts(
  status: PartStatus,
  settings: readonly Setting[] = [],
): SystemPart[] {
  return PARTS.map((part) => ({
    role: part.role,
    does: part.does,
    builtOn: part.builtOn,
    adds: part.adds,
    state: partState(part.role, status, settings),
  }));
}
