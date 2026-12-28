// T48-05: the pure model behind "Copy diagnostics" and "Copied".
import test from "node:test";
import assert from "node:assert/strict";
import {
  DIAGNOSTICS_COPIED_ANNOUNCEMENT,
  DIAGNOSTICS_COPIED_LABEL,
  DIAGNOSTICS_COPY_LABEL,
  DIAGNOSTICS_FAILED_ANNOUNCEMENT,
  DIAGNOSTICS_FAILED_LABEL,
  DIAGNOSTICS_WORDS_MS,
  diagnosticsAnnouncement,
  diagnosticsLabel,
  diagnosticsStateAfterCopy,
  diagnosticsStateAfterWait,
  diagnosticsSurface,
} from "../src/diagnostics-model.ts";

test("the button says Copy diagnostics at rest and Copied after a copy", () => {
  assert.equal(diagnosticsLabel("idle"), DIAGNOSTICS_COPY_LABEL);
  assert.equal(diagnosticsLabel("busy"), DIAGNOSTICS_COPY_LABEL);
  assert.equal(diagnosticsLabel("copied"), DIAGNOSTICS_COPIED_LABEL);
  assert.equal(diagnosticsLabel("failed"), DIAGNOSTICS_FAILED_LABEL);
  assert.equal(diagnosticsAnnouncement("idle"), "");
  assert.equal(diagnosticsAnnouncement("busy"), "");
  assert.equal(diagnosticsAnnouncement("copied"), DIAGNOSTICS_COPIED_ANNOUNCEMENT);
  assert.equal(diagnosticsAnnouncement("failed"), DIAGNOSTICS_FAILED_ANNOUNCEMENT);
});

test("a copy attempt maps to copied or failed", () => {
  assert.equal(diagnosticsStateAfterCopy(true), "copied");
  assert.equal(diagnosticsStateAfterCopy(false), "failed");
});

test("the surface disables offline and waits while copying", () => {
  const offline = diagnosticsSurface({ online: false, busy: false, state: "copied" });
  assert.equal(offline.buttonLabel, DIAGNOSTICS_COPY_LABEL);
  assert.equal(offline.announcement, "");
  assert.equal(offline.disabled, true);
  assert.equal(offline.waiting, false);
  assert.ok(offline.why);

  const busy = diagnosticsSurface({ online: true, busy: true, state: "idle" });
  assert.equal(busy.waiting, true);
  assert.equal(busy.disabled, true);
  assert.equal(busy.announcement, "");

  const copied = diagnosticsSurface({ online: true, busy: false, state: "copied" });
  assert.equal(copied.buttonLabel, DIAGNOSTICS_COPIED_LABEL);
  assert.equal(copied.announcement, DIAGNOSTICS_COPIED_ANNOUNCEMENT);
  assert.equal(copied.disabled, false);
  assert.equal(copied.why, null);
});

test("the result words return to Copy diagnostics after two seconds", () => {
  assert.equal(diagnosticsStateAfterWait("copied", DIAGNOSTICS_WORDS_MS - 1), "copied");
  assert.equal(diagnosticsStateAfterWait("copied", DIAGNOSTICS_WORDS_MS), "idle");
  assert.equal(diagnosticsStateAfterWait("failed", DIAGNOSTICS_WORDS_MS + 1), "idle");
  assert.equal(diagnosticsStateAfterWait("idle", DIAGNOSTICS_WORDS_MS), "idle");
  assert.equal(diagnosticsStateAfterWait("busy", DIAGNOSTICS_WORDS_MS), "busy");
});
