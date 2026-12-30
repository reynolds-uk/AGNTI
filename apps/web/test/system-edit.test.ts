import test from "node:test";
import assert from "node:assert/strict";
import {
  SETTING_FILE_NOTE,
  SETTING_RESTART_NOTE,
  SETTING_SAVED_ANNOUNCEMENT,
  SETTING_SAVE_REFUSED_REASON,
  SETTING_SAVING_WORDS,
  SETTING_DEFAULT_SAVING_WORDS,
  cancelSettingEdit,
  canSaveSettingEdit,
  changeSettingEdit,
  checkSettingValue,
  isSetting,
  refusedSettingEdit,
  restingSettingEdit,
  savedSettingEdit,
  settingDiffersFromDefault,
  settingEditAnnouncement,
  settingEditInitialValue,
  settingEditReducer,
  settingEditReason,
  settingRangeWords,
  settingResetStart,
  settingSaveStart,
  settingValueWords,
  settingCheckReason,
  startSettingEdit,
} from "../src/system-model.ts";
import type { Setting, SettingEditState } from "../src/system-model.ts";
import {
  SETTING_CHANGED_NOTE,
  SETTING_DEFAULT_NOTE,
  SETTING_FILE_RESTART_NOTE,
  settingRowLines,
} from "../src/system-settings-model.ts";
import {
  clearSetting,
  deleteSetting,
  putSetting,
  resetSetting,
  saveSetting,
  updateSetting,
} from "../src/system-api.ts";
import type { FetchLike } from "../src/system-api.ts";
import { onSignedOut } from "../src/signed-out.ts";

const UNREADABLE = "The answer from AGNTI could not be read. Try again.";

type Call = { url: string; init: RequestInit };

function setting(overrides: Partial<Setting> = {}): Setting {
  return {
    name: "AGNTI_CONTEXT_WORDS",
    group: "chat",
    what: "How many words of the record go with a chat question.",
    type: "number",
    choices: null,
    min: 100,
    max: 3000,
    unit: "words",
    default: "600",
    value: "900",
    isSet: true,
    secret: false,
    livesIn: "app",
    editable: true,
    needsRestart: false,
    ...overrides,
  };
}

function replyFetch(body: unknown, status = 200): { fetchFn: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  };
  return { fetchFn, calls };
}

function rawFetch(make: () => Response): FetchLike {
  return async () => make();
}

async function savingDraft(value = "1200"): Promise<SettingEditState> {
  const started = settingSaveStart(changeSettingEdit(startSettingEdit(setting()), value));
  if (started === null) throw new Error("expected a saving state");
  return started;
}

test("a number within its range is accepted and trimmed to its whole value", () => {
  const ok = checkSettingValue(setting(), " 1200 ");
  assert.deepEqual(ok, { ok: true, value: "1200" });
  assert.equal(checkSettingValue(setting({ min: 100, max: 100 }), "100").ok, true);
  assert.equal(checkSettingValue(setting({ min: 100, max: 3000 }), "3000").ok, true);
  assert.equal(settingCheckReason(setting(), "1200"), null);
});

test("a number that is not a whole number or is out of range is refused with a plain reason", () => {
  for (const bad of ["", "  ", "12.5", "many", "-5", "1e3", "1200 000"]) {
    const checked = checkSettingValue(setting(), bad);
    assert.equal(checked.ok, false, bad);
    if (checked.ok) continue;
    assert.match(checked.reason, /whole number/);
    assert.equal(checked.reason, checked.error);
  }
  const low = checkSettingValue(setting(), "99");
  assert.equal(low.ok, false);
  if (!low.ok) {
    assert.match(low.reason, /100/);
    assert.match(low.reason, /3,000/);
    assert.equal(low.reason, settingCheckReason(setting(), "99"));
  }
  const high = checkSettingValue(setting(), "3001");
  assert.equal(high.ok, false);
  if (!high.ok) assert.match(high.reason, /100/);

  const tooLong = checkSettingValue(setting({ min: null, max: null }), "1".repeat(16));
  assert.equal(tooLong.ok, false);
});

test("number limits with only a min or only a max still refuse the wrong side", () => {
  const minOnly = checkSettingValue(setting({ min: 10, max: null }), "9");
  assert.equal(minOnly.ok, false);
  if (!minOnly.ok) assert.match(minOnly.reason, /10/);
  assert.equal(checkSettingValue(setting({ min: 10, max: null }), "10").ok, true);

  const maxOnly = checkSettingValue(setting({ min: null, max: 10 }), "11");
  assert.equal(maxOnly.ok, false);
  if (!maxOnly.ok) assert.match(maxOnly.reason, /10/);
  assert.equal(checkSettingValue(setting({ min: null, max: 10 }), "0").ok, true);
});

test("a boolean accepts on, off, true, false, one and zero and refuses anything else", () => {
  const bool = setting({ type: "boolean", min: null, max: null, unit: null, default: "false", value: "true" });
  for (const [raw, value] of [["true", "true"], ["1", "true"], ["on", "true"], ["false", "false"], ["0", "false"], ["off", "false"]] as const) {
    assert.deepEqual(checkSettingValue(bool, raw), { ok: true, value });
  }
  for (const bad of ["", "yes", "maybe", "2"]) {
    const checked = checkSettingValue(bool, bad);
    assert.equal(checked.ok, false, bad);
    if (!checked.ok) assert.match(checked.reason, /on or off/);
  }
});

test("a choice must be one of its listed choices", () => {
  const choice = setting({
    type: "choice",
    choices: ["research", "build"],
    min: null,
    max: null,
    unit: null,
    default: "research",
    value: "research",
  });
  assert.deepEqual(checkSettingValue(choice, " build "), { ok: true, value: "build" });
  const bad = checkSettingValue(choice, "other");
  assert.equal(bad.ok, false);
  if (!bad.ok) {
    assert.match(bad.reason, /research/);
    assert.match(bad.reason, /build/);
  }
  assert.equal(checkSettingValue(setting({ type: "choice", choices: null }), "x").ok, false);
});

test("text, list, address and path values must be present and under 4000 characters", () => {
  for (const type of ["text", "list", "address", "path"] as const) {
    const item = setting({ type, min: null, max: null, unit: null, default: null, value: "x" });
    assert.deepEqual(checkSettingValue(item, "  hello  "), { ok: true, value: "hello" }, type);
    for (const bad of ["", "   ", "x".repeat(4001)]) {
      assert.equal(checkSettingValue(item, bad).ok, false, `${type}: ${bad.length}`);
    }
    assert.equal(checkSettingValue(item, "x".repeat(4000)).ok, true, type);
  }
});

test("the edit field starts with the kept value, else the default, else empty", () => {
  assert.equal(settingEditInitialValue(setting()), "900");
  assert.equal(settingEditInitialValue(setting({ value: null, isSet: false })), "600");
  assert.equal(settingEditInitialValue(setting({ value: null, default: null, isSet: false })), "");
  assert.equal(settingEditInitialValue(setting({ value: "", isSet: true })), "");
  assert.equal(
    settingEditInitialValue(setting({ secret: true, value: null, isSet: true })),
    "",
  );
  assert.equal(
    settingEditInitialValue(setting({ type: "boolean", default: "off", value: null, isSet: false })),
    "false",
  );
});

test("the pure edit model moves resting to editing and checks the value as it changes", () => {
  const rest = restingSettingEdit(setting());
  assert.equal(rest.kind, "resting");

  const started = startSettingEdit(setting());
  assert.equal(started.kind, "editing");
  if (started.kind !== "editing") throw new Error("expected editing");
  assert.equal(started.value, "900");

  const good = changeSettingEdit(started, "1200");
  assert.equal(good.kind, "editing");
  assert.equal(settingEditReason(good), null);

  const out = changeSettingEdit(good, "99999");
  assert.equal(out.kind, "checking");
  if (out.kind !== "checking") throw new Error("expected checking");
  assert.equal(out.value, "99999");
  assert.match(out.reason, /100/);
  assert.match(out.reason, /3,000/);
  assert.equal(settingEditReason(out), out.reason);

  const back = changeSettingEdit(out, "1200");
  assert.equal(back.kind, "editing");
  assert.equal(settingEditReason(back), null);
});

test("an out-of-range draft never starts a save and nothing can be saved from rest or check", () => {
  const rest = restingSettingEdit(setting());
  assert.equal(canSaveSettingEdit(rest), false);
  assert.equal(settingSaveStart(rest), null);

  const checking = changeSettingEdit(startSettingEdit(setting()), "4");
  assert.equal(checking.kind, "checking");
  assert.equal(canSaveSettingEdit(checking), false);
  assert.equal(settingSaveStart(checking), null);

  const frozen = changeSettingEdit(
    startSettingEdit(setting({ editable: false })),
    "1200",
  );
  assert.equal(canSaveSettingEdit(frozen), false);
  assert.equal(settingSaveStart(frozen), null);
});

test("a valid draft starts saving with the checked, trimmed value", () => {
  const editing = changeSettingEdit(startSettingEdit(setting()), " 1200 ");
  assert.equal(editing.kind, "editing");
  assert.equal(canSaveSettingEdit(editing), true);
  const started = settingSaveStart(editing);
  assert.notEqual(started, null);
  if (!started || started.kind !== "saving") throw new Error("expected saving");
  assert.equal(started.kind, "saving");
  assert.equal(started.value, "1200");
  assert.equal(started.mode, "save");
  assert.equal(started.setting.value, "900");
});

test("back to default is offered only when the kept value differs and starts a default save", () => {
  assert.equal(settingDiffersFromDefault(setting()), true);
  assert.equal(settingDiffersFromDefault(setting({ value: "600" })), false);
  assert.equal(settingDiffersFromDefault(setting({ value: null, isSet: false })), false);
  assert.equal(settingDiffersFromDefault(setting({ default: null, value: "x" })), true);
  assert.equal(
    settingDiffersFromDefault(setting({ secret: true, value: null, isSet: true })),
    true,
  );

  const reset = settingResetStart(restingSettingEdit(setting()));
  assert.notEqual(reset, null);
  if (!reset || reset.kind !== "saving") throw new Error("expected saving reset");
  assert.equal(reset.mode, "default");
  assert.equal(reset.value, "600");
  assert.equal(settingResetStart(restingSettingEdit(setting({ value: "600" }))), null);
  assert.equal(settingResetStart(restingSettingEdit(setting({ editable: false }))), null);
  assert.equal(settingResetStart(reset), null);
});

test("a saved reply updates the setting and announces the saved state", async () => {
  const saving = await savingDraft("1200");
  const changed = setting({ value: "1200", isSet: true });
  const saved = savedSettingEdit(saving, changed);
  assert.equal(saved.kind, "saved");
  if (saved.kind !== "saved") throw new Error("expected saved");
  assert.equal(saved.setting.value, "1200");
  assert.equal(saved.value, "1200");
  assert.equal(saved.setting.needsRestart, false);
  assert.equal(settingEditAnnouncement(saved), SETTING_SAVED_ANNOUNCEMENT);
  assert.equal(settingEditAnnouncement(saved), "Setting saved.");

  const restarting = savedSettingEdit(saving, setting({ value: "1200", needsRestart: true }));
  const words = settingEditAnnouncement(restarting);
  assert.match(words, /Setting saved/);
  assert.match(words, /restart/);
});

test("a refused save keeps the old setting and carries the server's plain words", async () => {
  const saving = await savingDraft("1200");
  const refused = refusedSettingEdit(saving, "AGNTI_CONTEXT_WORDS must be a whole number from 100 to 3000");
  assert.equal(refused.kind, "refused");
  if (refused.kind !== "refused") throw new Error("expected refused");
  assert.equal(refused.setting.value, "900");
  assert.equal(refused.value, "1200");
  assert.equal(
    refused.reason,
    "AGNTI_CONTEXT_WORDS must be a whole number from 100 to 3000",
  );
  assert.equal(settingEditReason(refused), refused.reason);
  assert.equal(settingEditAnnouncement(refused), "");

  // Fault: "Try again in a moment" stood beside a Save that could not be pressed until the same number was typed anew.
  assert.equal(canSaveSettingEdit(refused), true);
  assert.deepEqual(settingSaveStart(refused), saving);

  const blank = refusedSettingEdit(saving, "   ");
  assert.equal(blank.kind, "refused");
  if (blank.kind === "refused") assert.equal(blank.reason, SETTING_SAVE_REFUSED_REASON);
});

test("cancelling returns to rest with the same setting from any draft state", () => {
  const source = setting();
  const states: SettingEditState[] = [
    startSettingEdit(source),
    changeSettingEdit(startSettingEdit(source), "4"),
    refusedSettingEdit(startSettingEdit(source), "The server said no."),
  ];
  for (const state of states) {
    const cancelled = cancelSettingEdit(state);
    assert.equal(cancelled.kind, "resting");
    if (cancelled.kind === "resting") assert.equal(cancelled.setting.name, source.name);
  }
  const direct = cancelSettingEdit(source);
  assert.equal(direct.kind, "resting");
});

test("the live region says saving, saved and nothing during a draft", async () => {
  const rest = restingSettingEdit(setting());
  assert.equal(settingEditAnnouncement(rest), "");
  assert.equal(settingEditAnnouncement(startSettingEdit(setting())), "");
  assert.equal(
    settingEditAnnouncement(changeSettingEdit(startSettingEdit(setting()), "4")),
    "",
  );
  const saving = await savingDraft("1200");
  assert.equal(settingEditAnnouncement(saving), SETTING_SAVING_WORDS);
  assert.equal(settingEditAnnouncement(saving), "Saving the setting.");

  const reset = settingResetStart(restingSettingEdit(setting()));
  assert.notEqual(reset, null);
  if (reset) assert.equal(settingEditAnnouncement(reset), SETTING_DEFAULT_SAVING_WORDS);
});

test("the reducer follows the same resting, editing, checking, saving, saved and refused path", async () => {
  const source = setting();
  let state = settingEditReducer(restingSettingEdit(source), { type: "edit" });
  assert.equal(state.kind, "editing");
  state = settingEditReducer(state, { type: "change", value: "4" });
  assert.equal(state.kind, "checking");
  state = settingEditReducer(state, { type: "save" });
  assert.equal(state.kind, "checking");
  state = settingEditReducer(state, { type: "change", value: "1200" });
  state = settingEditReducer(state, { type: "save" });
  assert.equal(state.kind, "saving");
  state = settingEditReducer(state, { type: "saved", setting: setting({ value: "1200" }) });
  assert.equal(state.kind, "saved");
  state = settingEditReducer(state, { type: "edit" });
  state = settingEditReducer(state, { type: "save" });
  state = settingEditReducer(state, { type: "refused", reason: "The server said no." });
  assert.equal(state.kind, "refused");
  state = settingEditReducer(state, { type: "cancel" });
  assert.equal(state.kind, "resting");
});

test("the range hint and file note carry plain words", () => {
  assert.equal(
    settingRangeWords(setting()),
    "From 100 to 3,000 words",
  );
  assert.equal(
    settingRangeWords(setting({
      min: 1000,
      max: 300000,
      unit: "ms",
      default: "60000",
    })),
    "From 1,000 to 300,000 milliseconds (1 second to 5 minutes)",
  );
  assert.equal(
    settingRangeWords(setting({ max: null })),
    "At least 100 words",
  );
  assert.equal(
    settingRangeWords(setting({ min: null, max: 50 })),
    "At most 50 words",
  );
  assert.equal(
    settingRangeWords(setting({ min: null, max: null, unit: null })),
    null,
  );
  assert.equal(settingRangeWords(setting({ type: "text", min: null, max: null, unit: null })), null);
  assert.equal(SETTING_FILE_NOTE, "Set in the configuration file.");
  assert.match(SETTING_RESTART_NOTE, /restart/);
  const changed = setting();
  const changedNote = settingRowLines(changed);
  assert.equal(changedNote.note, `${SETTING_CHANGED_NOTE} (600 words).`);
  assert.equal(
    settingRowLines(setting({ value: "600" })).note,
    SETTING_DEFAULT_NOTE,
  );
  assert.equal(SETTING_FILE_RESTART_NOTE, "Set in the configuration file. Restart to apply.");
  assert.equal(settingValueWords(setting()), "900 words");
});

test("checking a draft never changes the setting object", () => {
  const source = setting();
  const snapshot = { ...source, choices: source.choices };
  checkSettingValue(source, "99999");
  changeSettingEdit(startSettingEdit(source), "4");
  settingSaveStart(changeSettingEdit(startSettingEdit(source), "1200"));
  settingResetStart(restingSettingEdit(source));
  assert.deepEqual(source, snapshot);
});

test("isSetting accepts a full setting and refuses malformed or secret-leaking ones", () => {
  assert.equal(isSetting(setting()), true);
  assert.equal(isSetting(setting({ label: "Answer time limit" })), true);
  assert.equal(isSetting(setting({ label: null })), true);
  assert.equal(isSetting(setting({ label: 7 as never })), false);
  assert.equal(isSetting(setting({ secret: true, value: null, isSet: true })), true);
  assert.equal(isSetting(setting({ secret: true, value: "shown", isSet: true })), false);
  assert.equal(isSetting({ ...setting(), type: "money" }), false);
  assert.equal(isSetting(null), false);
});

test("putSetting sends PUT to the setting path with the app header and value body", async () => {
  const changed = setting({ value: "1200", isSet: true });
  const { fetchFn, calls } = replyFetch(changed);
  const result = await putSetting("AGNTI_CONTEXT_WORDS", "1200", fetchFn);
  assert.deepEqual(result, changed);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/system/settings/AGNTI_CONTEXT_WORDS");
  assert.equal(calls[0].init.method, "PUT");
  assert.equal(calls[0].init.credentials, "same-origin");
  assert.deepEqual(calls[0].init.headers, {
    "X-AGNTI": "1",
    "Content-Type": "application/json",
  });
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), { value: "1200" });
});

test("putSetting encodes the setting name and drops extra fields from the reply", async () => {
  const changed = { ...setting({ value: "1200" }), extra: "ignored" };
  const { fetchFn, calls } = replyFetch(changed);
  const result = await putSetting("A B/C", "1200", fetchFn);
  assert.equal(calls[0].url, "/api/system/settings/A%20B%2FC");
  assert.deepEqual(Object.keys(result).sort(), [
    "choices", "default", "editable", "group", "isSet", "livesIn", "max", "min",
    "name", "needsRestart", "secret", "type", "unit", "value", "what",
  ]);
});

test("putSetting turns 400, 403 and 404 refusals into the server's plain words", async () => {
  for (const [status, message] of [
    [400, "AGNTI_CONTEXT_WORDS must be a whole number from 100 to 3000"],
    [403, "this setting cannot be changed in the app"],
    [404, "no such setting"],
  ] as const) {
    const { fetchFn } = replyFetch({ error: message }, status);
    await assert.rejects(putSetting("AGNTI_CONTEXT_WORDS", "1200", fetchFn), { message });
  }
  const plain: FetchLike = async () => new Response("not json", { status: 500 });
  await assert.rejects(putSetting("AGNTI_CONTEXT_WORDS", "1200", plain), {
    message: "Something went wrong in AGNTI. Try again in a moment.",
  });
});

test("putSetting signs out once on 401 and refuses an unreadable success reply", async () => {
  let signedOutCalls = 0;
  const off = onSignedOut(() => { signedOutCalls += 1; });
  try {
    await assert.rejects(
      putSetting("AGNTI_CONTEXT_WORDS", "1200", replyFetch({ error: "Sign in first." }, 401).fetchFn),
      { message: "Sign in first." },
    );
    assert.equal(signedOutCalls, 1);
  } finally {
    off();
  }
  for (const body of [null, {}, [], { ...setting(), secret: true }]) {
    await assert.rejects(putSetting("AGNTI_CONTEXT_WORDS", "1200", replyFetch(body).fetchFn), {
      message: UNREADABLE,
    });
  }
  await assert.rejects(
    putSetting("AGNTI_CONTEXT_WORDS", "1200",
      rawFetch(() => new Response("<html>no</html>", { status: 200 }))),
    { message: UNREADABLE },
  );
});

test("deleteSetting sends DELETE to the setting path with the app header and no body", async () => {
  const reset = setting({ value: null, isSet: false });
  const { fetchFn, calls } = replyFetch(reset);
  const result = await deleteSetting("AGNTI_CONTEXT_WORDS", fetchFn);
  assert.deepEqual(result, reset);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/system/settings/AGNTI_CONTEXT_WORDS");
  assert.equal(calls[0].init.method, "DELETE");
  assert.equal(calls[0].init.credentials, "same-origin");
  assert.deepEqual(calls[0].init.headers, { "X-AGNTI": "1" });
  assert.equal(calls[0].init.body, undefined);
});

test("deleteSetting reports refusals with plain words, signs out on 401 and refuses bad replies", async () => {
  let signedOutCalls = 0;
  const off = onSignedOut(() => { signedOutCalls += 1; });
  try {
    await assert.rejects(
      deleteSetting("AGNTI_HOST", replyFetch({ error: "this setting cannot be changed in the app" }, 403).fetchFn),
      { message: "this setting cannot be changed in the app" },
    );
    await assert.rejects(
      deleteSetting("AGNTI_NOPE", replyFetch({ error: "no such setting" }, 404).fetchFn),
      { message: "no such setting" },
    );
    assert.equal(signedOutCalls, 0);
    await assert.rejects(
      deleteSetting("AGNTI_CONTEXT_WORDS", replyFetch({ error: "Sign in first." }, 401).fetchFn),
      { message: "Sign in first." },
    );
    assert.equal(signedOutCalls, 1);
  } finally {
    off();
  }
  await assert.rejects(deleteSetting("AGNTI_CONTEXT_WORDS", replyFetch({ error: "x" }, 500).fetchFn), {
    message: "x",
  });
  await assert.rejects(deleteSetting("AGNTI_CONTEXT_WORDS", replyFetch({}).fetchFn), {
    message: UNREADABLE,
  });
  await assert.rejects(
    deleteSetting("AGNTI_CONTEXT_WORDS", rawFetch(() => new Response(null, { status: 204 }))),
    { message: UNREADABLE },
  );
});

test("the two calls are also exported under their plain aliases", async () => {
  assert.equal(updateSetting, putSetting);
  assert.equal(saveSetting, putSetting);
  assert.equal(resetSetting, deleteSetting);
  assert.equal(clearSetting, deleteSetting);

  const changed = setting({ value: "1200" });
  const put = await updateSetting("AGNTI_CONTEXT_WORDS", "1200", replyFetch(changed).fetchFn);
  assert.deepEqual(put, changed);
  const reset = await resetSetting("AGNTI_CONTEXT_WORDS",
    replyFetch(setting({ value: "600" })).fetchFn);
  assert.equal(reset.value, "600");
});
