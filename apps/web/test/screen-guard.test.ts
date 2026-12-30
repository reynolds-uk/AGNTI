import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  SCREEN_GUARD_BODY,
  SCREEN_GUARD_GO_TODAY,
  SCREEN_GUARD_START,
  SCREEN_GUARD_TITLE,
  SCREEN_GUARD_TRY_AGAIN,
  screenGuardFailed,
  screenGuardRetry,
  screenGuardView,
} from "../src/screen-guard-model.ts";

const source = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");

test("the guard's calm panel uses plain words and never the raw error", () => {
  const view = screenGuardView(new Error("raw detail that must not show"));
  assert.equal(view.title, SCREEN_GUARD_TITLE);
  assert.equal(view.body, SCREEN_GUARD_BODY);
  assert.equal(view.tryAgainLabel, SCREEN_GUARD_TRY_AGAIN);
  assert.equal(view.goTodayLabel, SCREEN_GUARD_GO_TODAY);
  assert.equal(view.tryAgainLabel, "Try again");
  assert.equal(view.goTodayLabel, "Go to Today");
  assert.doesNotMatch(JSON.stringify(view), /raw detail/);
  assert.doesNotMatch(view.title + view.body, /!/);
});

test("a failure keeps the attempt count and a retry clears it for a fresh mount", () => {
  assert.deepEqual(SCREEN_GUARD_START, { failed: false, attempt: 0 });
  assert.deepEqual(screenGuardFailed(), { failed: true });
  const failed = { failed: true, attempt: 2 };
  const retried = screenGuardRetry(failed);
  assert.deepEqual(retried, { failed: false, attempt: 3 });
  assert.deepEqual(screenGuardRetry(), { failed: false, attempt: 1 });
});

test("the boundary catches drawing errors, logs the raw error once and offers both actions", () => {
  const guard = source("screen-guard.tsx");
  assert.match(guard, /class ScreenGuard extends Component/);
  assert.match(guard, /static getDerivedStateFromError/);
  assert.match(guard, /componentDidCatch\(error: Error/);
  assert.match(guard, /if \(this\.logged\) return;/);
  assert.match(guard, /this\.logged = true;/);
  assert.match(guard, /console\.error\(error,/);
  assert.match(guard, /<Fragment key=\{this\.state\.attempt\}>/);
  assert.match(guard, /screenGuardView\(\)/);
  assert.match(guard, /view\.tryAgainLabel/);
  assert.match(guard, /view\.goTodayLabel/);
  assert.doesNotMatch(guard, /error\.message/);

  const app = source("App.tsx");
  assert.match(app, /import \{ ScreenGuard \} from "\.\/screen-guard\.tsx";/);
  for (const part of [
    "<System />",
    "<ShareNote ",
    "<Today onStart={openStart} ",
    " onStart={openStart} onWeb={openWebJob} onAis={() => openSystem(\"ais\")} onKeep={keepAnswer} notice={toast} onNoticeGone={() => setToast(null)} refreshKey={projectRefresh} />",
    "<Projects ",
    "<Work ",
    "<SearchPanel ",
    "title=\"Account\"",
    "<PasskeySetupSheet ",
    "<BeingBuiltSheet ",
    "<ShortcutsSheet ",
    "<NewJobSheet ",
    "<ItemReader ",
    "<Palette ",
  ]) {
    const at = app.indexOf(part);
    assert.ok(at >= 0, part);
    const before = app.slice(Math.max(0, at - 240), at);
    assert.match(before, /<ScreenGuard\b/, part);
  }
});
