import test from "node:test";
import assert from "node:assert/strict";
import {
  ANDROID_INSTALL_STEPS,
  INSTALL_ACTION,
  INSTALL_ROW_TITLE,
  INSTALL_WHY,
  IPHONE_INSTALL_STEPS,
  installOutcome,
} from "../src/install-model.ts";
import type { InstallInput } from "../src/install-model.ts";
import { platformFamily } from "../src/device-words.ts";

const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const IPAD_UA =
  "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const MAC_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const WINDOWS_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const LINUX_UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function input(overrides: Partial<InstallInput> = {}): InstallInput {
  return {
    standalone: false,
    userAgent: WINDOWS_UA,
    promptOffered: false,
    ...overrides,
  };
}

test("already installed says nothing, whatever the browser also reports", () => {
  for (const userAgent of [IPHONE_UA, IPAD_UA, ANDROID_UA, WINDOWS_UA, ""]) {
    for (const promptOffered of [false, true]) {
      const state = installOutcome(input({ standalone: true, userAgent, promptOffered }));
      assert.deepEqual(state, { kind: "installed", visible: false });
    }
  }
});

test("an offered install prompt gives one tap with the plain title, why and action", () => {
  const state = installOutcome(input({ promptOffered: true }));
  assert.deepEqual(state, {
    kind: "one-tap",
    visible: true,
    title: "Put AGNTI on your home screen",
    why: "so it opens like an app, without the bars of the browser",
    action: "Install AGNTI",
  });
  assert.equal(state.kind === "one-tap" && state.action, INSTALL_ACTION);
  assert.doesNotMatch(INSTALL_ROW_TITLE, /!/);
});

test("an iPhone gets the three Safari steps for the home screen", () => {
  const state = installOutcome(input({ userAgent: IPHONE_UA }));
  assert.equal(state.kind, "ios-steps");
  if (state.kind !== "ios-steps") throw new Error("expected ios-steps");
  assert.equal(state.visible, true);
  assert.equal(state.title, INSTALL_ROW_TITLE);
  assert.equal(state.why, INSTALL_WHY);
  assert.equal(state.steps.length, 3);
  assert.deepEqual(state.steps, IPHONE_INSTALL_STEPS);
  assert.match(state.steps.join(" "), /Safari/);
  assert.match(state.steps.join(" "), /Share/);
  assert.match(state.steps.join(" "), /Add to Home Screen/);
});

test("an iPad gets the same three steps as an iPhone", () => {
  const ipad = installOutcome(input({ userAgent: IPAD_UA }));
  const iphone = installOutcome(input({ userAgent: IPHONE_UA }));
  assert.equal(ipad.kind, "ios-steps");
  assert.deepEqual(ipad, iphone);
});

test("an Android phone gets the three Android steps", () => {
  const state = installOutcome(input({ userAgent: ANDROID_UA }));
  assert.equal(state.kind, "android-steps");
  if (state.kind !== "android-steps") throw new Error("expected android-steps");
  assert.equal(state.visible, true);
  assert.equal(state.title, INSTALL_ROW_TITLE);
  assert.equal(state.why, INSTALL_WHY);
  assert.equal(state.steps.length, 3);
  assert.deepEqual(state.steps, ANDROID_INSTALL_STEPS);
  assert.match(state.steps.join(" "), /Chrome/);
  assert.match(state.steps.join(" "), /home screen/i);
});

test("a desk browser says nothing, and Linux without Android is a desk", () => {
  for (const userAgent of [MAC_UA, WINDOWS_UA, LINUX_UA, "unknown", ""]) {
    assert.deepEqual(installOutcome(input({ userAgent })), { kind: "desk", visible: false });
  }
});

test("missing, wrong or unknown fields never throw and give a quiet desk state", () => {
  const cases: unknown[] = [
    null,
    undefined,
    [],
    {},
    { standalone: "yes", userAgent: 42, promptOffered: "yes" },
    { standalone: false, userAgent: null, promptOffered: 1 },
  ];
  for (const value of cases) {
    assert.deepEqual(installOutcome(value as InstallInput), { kind: "desk", visible: false });
  }
});

test("every step and why line is plain, with three steps and no exclamation marks", () => {
  for (const steps of [IPHONE_INSTALL_STEPS, ANDROID_INSTALL_STEPS]) {
    assert.equal(steps.length, 3);
    for (const step of steps) {
      assert.match(step, /^[A-Z].*\.$/);
      assert.doesNotMatch(step, /!/);
      assert.doesNotMatch(step, /\b(?:please|invalid|successfully)\b/i);
    }
  }
  assert.equal(INSTALL_WHY, "so it opens like an app, without the bars of the browser");
  assert.doesNotMatch(INSTALL_WHY, /!/);
  assert.equal(platformFamily(IPHONE_UA), "ios");
  assert.equal(platformFamily(IPAD_UA), "ios");
  assert.equal(platformFamily(ANDROID_UA), "android");
  assert.equal(platformFamily(MAC_UA), "desk");
  assert.equal(platformFamily(WINDOWS_UA), "desk");
  assert.equal(platformFamily(""), "desk");
});
