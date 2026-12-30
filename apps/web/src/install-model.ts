// T49-04: whether and how to help the owner put AGNTI on the home screen.
import { platformFamily } from "./device-words.ts";

export interface InstallInput {
  standalone: boolean;
  userAgent: string;
  promptOffered: boolean;
}

export type InstallState =
  | { kind: "installed"; visible: false }
  | { kind: "one-tap"; visible: true; title: string; why: string; action: string }
  | { kind: "ios-steps"; visible: true; title: string; why: string; steps: readonly string[] }
  | { kind: "android-steps"; visible: true; title: string; why: string; steps: readonly string[] }
  | { kind: "desk"; visible: false };

export const INSTALL_ROW_TITLE = "Put AGNTI on your home screen";
export const INSTALL_WHY = "so it opens like an app, without the bars of the browser";
export const INSTALL_WHY_SENTENCE = `${INSTALL_ROW_TITLE} ${INSTALL_WHY}.`;
export const INSTALL_ACTION = "Install AGNTI";

export const IPHONE_INSTALL_STEPS: readonly string[] = [
  "Open this site in Safari.",
  "Tap Share, which newer iPhones keep under the three dots, then tap Add to Home Screen.",
  "Tap Add. AGNTI will appear on your home screen. Sign in there once more: an iPhone keeps it apart from Safari.",
];

export const ANDROID_INSTALL_STEPS: readonly string[] = [
  "Open this site in Chrome.",
  "Tap the menu button, then tap Install app or Add to Home screen.",
  "Tap Install or Add. AGNTI will appear on your home screen.",
];

/** What the account sheet should offer for this browser. Standalone wins over everything. */
export function installOutcome(input: InstallInput): InstallState {
  const raw: Partial<InstallInput> =
    input !== null && typeof input === "object" && !Array.isArray(input) ? input : {};
  const standalone = raw.standalone === true;
  const userAgent = typeof raw.userAgent === "string" ? raw.userAgent : "";
  const promptOffered = raw.promptOffered === true;

  if (standalone) return { kind: "installed", visible: false };
  if (promptOffered) {
    return {
      kind: "one-tap",
      visible: true,
      title: INSTALL_ROW_TITLE,
      why: INSTALL_WHY,
      action: INSTALL_ACTION,
    };
  }
  const family = platformFamily(userAgent);
  if (family === "ios") {
    return {
      kind: "ios-steps",
      visible: true,
      title: INSTALL_ROW_TITLE,
      why: INSTALL_WHY,
      steps: IPHONE_INSTALL_STEPS,
    };
  }
  if (family === "android") {
    return {
      kind: "android-steps",
      visible: true,
      title: INSTALL_ROW_TITLE,
      why: INSTALL_WHY,
      steps: ANDROID_INSTALL_STEPS,
    };
  }
  return { kind: "desk", visible: false };
}
