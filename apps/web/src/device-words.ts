// Words for the sign-in a device offers, chosen from its browser description.

const IPHONE_OR_IPAD = /\b(?:iPhone|iPad)\b(?!\s+OS\b)/i;
const MAC = /\bMacintosh\b/i;
const ANDROID = /\bAndroid\b/i;

export type PlatformFamily = "ios" | "android" | "desk";

/** The device family the browser names, for words and steps that differ by device. */
export function platformFamily(userAgent: string): PlatformFamily {
  if (typeof userAgent !== "string") return "desk";
  if (IPHONE_OR_IPAD.test(userAgent)) return "ios";
  if (ANDROID.test(userAgent)) return "android";
  return "desk";
}

export function deviceWords(userAgent: string): string {
  if (typeof userAgent !== "string") return "your device's sign-in";
  if (IPHONE_OR_IPAD.test(userAgent)) return "Face ID";
  if (MAC.test(userAgent)) return "Touch ID";
  return "your device's sign-in";
}

export const PASSKEY_NAME_LABEL = "Name for this device";
/** What the name starts as. Several devices stand in one list, so each says what it is. */
export function passkeyDefaultName(userAgent: string): string {
  const agent = typeof userAgent === "string" ? userAgent : "";
  if (/\biPad\b/i.test(agent)) return "iPad";
  if (IPHONE_OR_IPAD.test(agent)) return "iPhone";
  if (MAC.test(agent)) return "Mac";
  return ANDROID.test(agent) ? "Android phone" : "This device";
}
export const PASSKEY_NAME_ERROR = "Enter a name from 1 to 40 characters.";
export const PASSKEY_CHECKING_LABEL = "Checking this browser";
export const PASSKEY_CHECKING_WHY =
  "Checking whether this browser can use a passkey. Wait for it to finish.";
export const PASSKEY_OFFLINE_TITLE = "You're offline";
export const PASSKEY_OFFLINE_WHY = "You're offline";
export const PASSKEY_UNAVAILABLE_ACTION = "Close";
export const PASSKEY_DONE_ACTION = "Done";
export const PASSKEY_RETRY_LABEL = "Try again";

/** Why a name for this phone is refused, or null when it can be saved. */
export function passkeyNameError(name: string): string | null {
  if (typeof name !== "string") return PASSKEY_NAME_ERROR;
  const trimmed = name.trim();
  return trimmed.length >= 1 && trimmed.length <= 40 ? null : PASSKEY_NAME_ERROR;
}

export function passkeyTitle(words: string): string {
  if (typeof words !== "string" || words.length === 0) return "";
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}

export interface PasskeySurfaceInput {
  online: boolean;
  checking: boolean;
  available: boolean;
  name: string;
  saving: boolean;
  failure: string | null;
  done: boolean;
  userAgent: string;
  /** The address that would do, where this one is made of numbers and no browser takes it. */
  byName?: string | null;
}

export type PasskeySurfaceState =
  | {
    kind: "offline";
    title: string;
    body: string;
    why: string;
    words: string;
    titled: string;
    action: string;
    setup: string;
  }
  | {
    kind: "loading";
    phase: "checking" | "saving";
    label: string;
    why: string;
    words: string;
    titled: string;
    action: string;
    status: string;
  }
  | {
    kind: "error";
    title: string;
    reason: string;
    retryLabel: string;
    words: string;
    titled: string;
    action: string;
    status: string;
    nameError: string | null;
    canSubmit: boolean;
  }
  | {
    kind: "empty";
    title: string;
    body: string;
    action: string;
    why: string;
    words: string;
    titled: string;
    setup: string;
  }
  | {
    kind: "ready";
    title: string;
    status: string;
    action: string;
    words: string;
    titled: string;
    nameError: string | null;
    canSubmit: boolean;
  }
  | {
    kind: "done";
    title: string;
    status: string;
    action: string;
    words: string;
    titled: string;
  };

/** Which designed state the passkey setup sheet is in for any input. Offline wins over all else. */
export function passkeySurface(input: PasskeySurfaceInput): PasskeySurfaceState {
  const raw: Partial<PasskeySurfaceInput> =
    input !== null && typeof input === "object" && !Array.isArray(input) ? input : {};
  const userAgent = typeof raw.userAgent === "string" ? raw.userAgent : "";
  const name = typeof raw.name === "string" ? raw.name : "";
  const words = deviceWords(userAgent);
  const titled = passkeyTitle(words);
  const title = titled;
  const status = `Signs you in, and is asked for when you approve a spend.`;
  const action = `Set up ${words}`;
  const setup = `Set up ${words}`;
  const nameError = passkeyNameError(name);
  const hasFailure = raw.failure !== null && raw.failure !== undefined;
  const failure = typeof raw.failure === "string" ? raw.failure.trim() : "";

  if (raw.online !== true) {
    return {
      kind: "offline",
      title: PASSKEY_OFFLINE_TITLE,
      body: `${titled} can't be added until you're back online.`,
      why: PASSKEY_OFFLINE_WHY,
      words,
      titled,
      action: PASSKEY_UNAVAILABLE_ACTION,
      setup,
    };
  }
  if (raw.saving === true) {
    return {
      kind: "loading",
      phase: "saving",
      label: `Setting up ${words}`,
      why: `Setting up ${words}. Wait for it to finish.`,
      words,
      titled,
      action,
      status,
    };
  }
  if (raw.checking === true) {
    return {
      kind: "loading",
      phase: "checking",
      label: PASSKEY_CHECKING_LABEL,
      why: PASSKEY_CHECKING_WHY,
      words,
      titled,
      action,
      status,
    };
  }
  if (hasFailure) {
    const reason = failure === "" ? `Could not add ${words}.` : failure;
    return {
      kind: "error",
      title: `Couldn't set up ${words}`,
      reason,
      retryLabel: PASSKEY_RETRY_LABEL,
      words,
      titled,
      action,
      status,
      nameError,
      canSubmit: nameError === null,
    };
  }
  if (raw.done === true) {
    return {
      kind: "done",
      title,
      status: `${titled} is set up. It signs you in, and is asked for when you approve a spend.`,
      action: PASSKEY_DONE_ACTION,
      words,
      titled,
    };
  }
  if (raw.available !== true) {
    return {
      kind: "empty",
      title: `Can't use ${words}`,
      body: typeof raw.byName === "string" && raw.byName !== "" ? `A browser does not give ${words} to an address of numbers. Open AGNTI at ${raw.byName} and set it up there.`
        : `This browser can't use ${words}. The sign-in code works here, and approvals go through without it.`,
      action: PASSKEY_UNAVAILABLE_ACTION,
      why: `This browser cannot use ${words}.`,
      words,
      titled,
      setup,
    };
  }
  return {
    kind: "ready",
    title,
    status,
    action,
    words,
    titled,
    nameError,
    canSubmit: nameError === null,
  };
}

/** What the live region says when the passkey setup sheet changes state. Errors are alerts. */
export function passkeyAnnouncement(state: PasskeySurfaceState): string {
  if (state === null || typeof state !== "object") return "";
  switch (state.kind) {
    case "loading":
      return typeof state.label === "string" ? state.label : "";
    case "offline":
      return "You're offline.";
    case "empty":
      return typeof state.title === "string" && state.title !== "" ? `${state.title}.` : "";
    case "done":
      return typeof state.status === "string" ? state.status : "";
    case "error":
    case "ready":
    default:
      return "";
  }
}
