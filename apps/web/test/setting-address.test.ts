import test from "node:test";
import assert from "node:assert/strict";
import {
  isSettingName,
  settingFromAddress,
  settingHref,
  settingName,
} from "../src/system-hub-model.ts";

test("a setting address names a variable made of AGNTI_, capitals, digits and underscores", () => {
  for (const name of [
    "AGNTI_MODEL",
    "AGNTI_NOTICE_QUIET_HOURS",
    "AGNTI_MODEL_TIMEOUT_MS",
    "AGNTI_JOB_TIME_LIMIT_S",
    "AGNTI_2",
    "AGNTI_",
    `AGNTI_${"A".repeat(58)}`,
  ]) {
    assert.equal(isSettingName(name), true, name);
    assert.equal(settingFromAddress(`?show=settings&setting=${name}`), name, name);
    assert.equal(settingName(`?setting=${name}`), name, name);
  }
  assert.equal(`AGNTI_${"A".repeat(58)}`.length, 64);
});

test("a setting address ignores lower case, too long, odd characters and missing names", () => {
  const tooLong = `AGNTI_${"A".repeat(59)}`;
  assert.equal(tooLong.length, 65);
  for (const raw of [
    "",
    "agnti_model",
    "AGNTI_model",
    "agnti_MODEL",
    "MODEL",
    "AGNTI_MODEL-1",
    "AGNTI_MODEL.1",
    "AGNTI MODEL",
    "AGNTI_MODEL/1",
    "AGNTI_MODEL?x",
    "AGNTI_MODEL%20",
    "AGNTI_MODEL!",
    tooLong,
  ]) {
    assert.equal(settingFromAddress(`?show=settings&setting=${encodeURIComponent(raw)}`), null, raw);
  }
  assert.equal(settingFromAddress(""), null);
  assert.equal(settingFromAddress("?show=settings"), null);
  assert.equal(settingFromAddress("?show=settings&setting="), null);
  assert.equal(settingFromAddress("?show=settings&setting=AGNTI_MODEL&setting=AGNTI_PORT"), "AGNTI_MODEL");
  assert.equal(settingFromAddress(undefined as unknown as string), null);
  assert.equal(settingFromAddress(12 as unknown as string), null);
});

test("the setting address builder and reader agree", () => {
  for (const name of ["AGNTI_MODEL", "AGNTI_NOTICE_QUIET_HOURS", `AGNTI_${"A".repeat(58)}`]) {
    const href = settingHref(name);
    assert.equal(href, `/system?show=settings&setting=${name}`);
    const search = href.slice(href.indexOf("?"));
    assert.equal(settingFromAddress(search), name);
  }
  assert.equal(settingFromAddress(settingHref("agnti_model").split("?")[1] ?? ""), null);
});
