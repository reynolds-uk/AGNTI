// The six set-up steps read from what the system status already holds.
import type { Setting, SystemStatus } from "./system-reply-check.ts";
import type { FirstDayFacts } from "./first-day-model.ts";

export type SetupKey = "record" | "chat" | "backup" | "notices" | "passkey" | "worker";
export type SetupState = "done" | "todo" | "unknown";

export interface SetupItem {
  key: SetupKey;
  title: string;
  state: SetupState;
  stateWords: string;
  nextStep: string;
  done: boolean;
  docsHref: string;
  docsLabel: string;
}

function setupStateWords(state: SetupState): string {
  if (state === "done") return "Done";
  if (state === "todo") return "Not done";
  return "Not known";
}

function setupItem(
  key: SetupKey,
  title: string,
  state: SetupState,
  nextStep: string,
  docsHref: string,
  docsLabel: string,
): SetupItem {
  const done = state === "done";
  return {
    key,
    title,
    state,
    stateWords: setupStateWords(state),
    nextStep: done ? "" : nextStep,
    done,
    docsHref,
    docsLabel,
  };
}

function readableDate(value: string | null): boolean {
  if (value === null || value.trim() === "") return false;
  return Number.isFinite(Date.parse(value));
}

function passkeyFact(facts: FirstDayFacts | null | undefined): boolean | null {
  try {
    if (facts === null || facts === undefined || typeof facts !== "object") return null;
    const value = (facts as { hasPasskey?: unknown }).hasPasskey;
    return typeof value === "boolean" ? value : null;
  } catch {
    return null;
  }
}

/**
 * Where AGNTI looks for the model server, from the settings System already holds, as scheme, host
 * and port only. An address that names a user or a password, or cannot be read, is null.
 */
export function modelServerAddress(settings: readonly Setting[] | null | undefined): string | null {
  if (!Array.isArray(settings)) return null;
  const setting = (settings as readonly Setting[]).find((entry) => entry.name === "AGNTI_MODEL_URL");
  if (setting === undefined || setting.secret) return null;
  const text = (setting.isSet && setting.value !== null && setting.value.trim() !== ""
    ? setting.value
    : setting.default ?? "").trim();
  if (text === "" || text.includes("@")) return null;
  try {
    const url = new URL(text);
    return url.protocol === "http:" ? url.origin : null;
  } catch {
    return null;
  }
}

/** The six set-up steps read from what the status already holds. */
export function systemChecklist(
  status: SystemStatus,
  firstDayFacts?: FirstDayFacts | null,
  settings?: readonly Setting[] | null,
): SetupItem[] {
  const recordState: SetupState = status.record === "ok" ? "done" : "todo";
  const recordStep = recordState === "done"
    ? ""
    : "Open the record and fix the problem it reports.";

  const chatName = status.chatModel.name === null ? "" : status.chatModel.name.trim();
  const address = modelServerAddress(settings);
  const looks = address === null
    ? "AGNTI looks for it at the Chat model address in Settings."
    : `AGNTI looks for it at ${address}.`;
  let chatState: SetupState;
  let chatStep: string;
  if (chatName === "") {
    chatState = "todo";
    chatStep = `Start a model server on this machine, then choose its model in Settings. ${looks}`;
  } else if (status.chatModel.reachable === true) {
    chatState = "done";
    chatStep = "";
  } else if (status.chatModel.reachable === false) {
    chatState = "todo";
    chatStep = `Start the model server on this machine and check that it answers. ${looks}`;
  } else {
    chatState = "unknown";
    chatStep = "Check that the chat model is answering.";
  }

  let backupState: SetupState;
  let backupStep: string;
  if (status.lastBackup === null) {
    backupState = "todo";
    backupStep = "Make a backup of the record.";
  } else if (readableDate(status.lastBackup)) {
    backupState = "done";
    backupStep = "";
  } else {
    backupState = "unknown";
    backupStep = "Make a backup of the record.";
  }

  const noticesState: SetupState = status.notices.configured ? "done" : "todo";
  const noticesStep = noticesState === "done"
    ? ""
    : "Set where phone notices are sent.";

  const passkeyKnown = passkeyFact(firstDayFacts);
  const passkeyState: SetupState = passkeyKnown === true ? "done" : passkeyKnown === false ? "todo" : "unknown";
  const passkeyStep = passkeyState === "done" ? "" : "Add a passkey in Account.";

  let workerState: SetupState;
  let workerStep: string;
  if (!status.workshop.configured) {
    workerState = "todo";
    workerStep = "Connect the Workshop helper.";
  } else if (status.workshop.reachable === true) {
    workerState = "done";
    workerStep = "";
  } else if (status.workshop.reachable === false) {
    workerState = "todo";
    workerStep = "Start the Workshop helper and check that it answers.";
  } else {
    workerState = "unknown";
    workerStep = "Check that the Workshop helper is answering.";
  }

  const items = [
    setupItem("record", "The record is sound", recordState, recordStep, "/use/record/", "Read about the record"),
    setupItem("chat", "A chat model answers", chatState, chatStep, "/use/chat/", "Read about chat"),
    setupItem("backup", "A backup has been made", backupState, backupStep, "/run/backups/", "How to make a backup"),
    setupItem("notices", "A phone can get notices", noticesState, noticesStep, "/run/configuration/", "How phone notices are set up"),
    setupItem("passkey", "A passkey is added", passkeyState, passkeyStep, "/use/sign-in/", "How Face ID and Touch ID are set up"),
    setupItem("worker", "A worker is connected", workerState, workerStep, "/run/helper-link/", "How the Workshop helper is set up"),
  ];
  const open = items.filter((item) => !item.done);
  const done = items.filter((item) => item.done);
  return [...open, ...done];
}
