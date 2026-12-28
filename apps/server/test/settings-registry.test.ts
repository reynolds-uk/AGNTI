import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import {
  SETTINGS,
  settingByName,
  settingsFromEnv,
} from "../src/settings/registry.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const CONFIG_PAGE = join(ROOT, "docs/site/src/content/docs/run/configuration.md");
const REGISTRY_FILE = fileURLToPath(new URL("../src/settings/registry.ts", import.meta.url));

const DEFINITION_KEYS = [
  "name", "label", "group", "what", "type", "choices", "min", "max", "unit",
  "default", "secret", "livesIn", "editable", "needsRestart",
];
const SETTING_KEYS = [...DEFINITION_KEYS, "value", "isSet"].sort();

const GROUPS = new Set([
  "record", "chat", "jobs", "workshop", "notices", "sign-in", "limits", "other",
]);
const TYPES = new Set(["text", "number", "boolean", "choice", "list", "address", "path"]);

test("every registry entry has the definition fields and valid shapes", () => {
  assert.ok(SETTINGS.length >= 20);
  assert.equal(new Set(SETTINGS.map((s) => s.name)).size, SETTINGS.length);
  for (const setting of SETTINGS) {
    assert.deepEqual(Object.keys(setting).sort(), [...DEFINITION_KEYS].sort(), setting.name);
    assert.match(setting.name, /^AGNTI_[A-Z0-9_]+$/);
    assert.ok(GROUPS.has(setting.group), `${setting.name} group`);
    assert.ok(TYPES.has(setting.type), `${setting.name} type`);
    assert.equal(typeof setting.what, "string");
    assert.ok(setting.what.trim().length > 10, `${setting.name} what`);
    if (setting.name === "AGNTI_MODEL") {
      assert.ok(Array.isArray(setting.choices), setting.name);
      assert.equal(setting.choices.length, 0, setting.name);
    } else if (setting.type === "choice" && setting.editable) {
      assert.ok(Array.isArray(setting.choices), setting.name);
      assert.ok(setting.choices.length > 0, setting.name);
      assert.ok(setting.choices.includes(setting.default ?? ""), setting.name);
    } else {
      assert.equal(setting.choices, null, setting.name);
    }
    assert.equal(typeof setting.secret, "boolean");
    if (setting.editable) {
      assert.equal(setting.livesIn, "app", setting.name);
      assert.equal(setting.needsRestart, false, setting.name);
      assert.equal(setting.secret, false, setting.name);
      assert.ok(["number", "boolean", "choice"].includes(setting.type), setting.name);
      assert.ok(setting.group !== "sign-in" && setting.group !== "workshop", setting.name);
      if (setting.type === "choice") {
        assert.ok(Array.isArray(setting.choices), setting.name);
      } else {
        assert.equal(setting.choices, null, setting.name);
      }
      if (setting.type === "number") {
        assert.equal(typeof setting.min, "number", setting.name);
        assert.equal(typeof setting.max, "number", setting.name);
        assert.equal(typeof setting.unit, "string", setting.name);
      }
    } else {
      assert.equal(setting.livesIn, "file", setting.name);
      assert.equal(setting.needsRestart, true, setting.name);
      assert.equal(setting.choices, null, setting.name);
    }
    if (setting.min !== null) {
      assert.equal(typeof setting.min, "number");
      assert.equal(Number.isFinite(setting.min), true);
    }
    if (setting.max !== null) {
      assert.equal(typeof setting.max, "number");
      assert.equal(Number.isFinite(setting.max), true);
    }
    if (setting.min !== null && setting.max !== null) {
      assert.ok(setting.min <= setting.max, `${setting.name} limits`);
    }
    if (setting.default !== null) assert.equal(typeof setting.default, "string");
    if (setting.unit !== null) assert.equal(typeof setting.unit, "string");
  }
});

test("settingsFromEnv gives every entry the Setting fields and hides secret values", () => {
  const env: Record<string, string> = {};
  const secrets: string[] = [];
  for (const [i, setting] of SETTINGS.entries()) {
    const raw = setting.secret ? `private-value-${i}` : `value-${i}`;
    env[setting.name] = raw;
    if (setting.secret) secrets.push(raw);
  }
  assert.ok(secrets.length > 0, "there is at least one secret setting");
  assert.equal(settingByName("AGNTI_HELPER_TOKEN_PATH")?.secret, true);

  const list = settingsFromEnv(env);
  assert.equal(list.length, SETTINGS.length);
  const text = JSON.stringify(list);
  for (const setting of list) {
    assert.deepEqual(Object.keys(setting).sort(), SETTING_KEYS, setting.name);
    assert.equal(setting.isSet, true, setting.name);
    if (setting.secret) {
      assert.equal(setting.value, null, setting.name);
    } else {
      assert.equal(setting.value, env[setting.name], setting.name);
    }
  }
  for (const secret of secrets) {
    assert.equal(text.includes(secret), false, "a secret value appeared in the reply");
  }
});

test("a setting that is set, unset, and set to an empty string reads as three states", () => {
  const name = "AGNTI_CONTEXT_WORDS";
  const set = settingsFromEnv({ [name]: "1200" }).find((s) => s.name === name)!;
  assert.equal(set.value, "1200");
  assert.equal(set.isSet, true);

  const unset = settingsFromEnv({}).find((s) => s.name === name)!;
  assert.equal(unset.value, null);
  assert.equal(unset.isSet, false);

  const empty = settingsFromEnv({ [name]: "" }).find((s) => s.name === name)!;
  assert.equal(empty.value, "");
  assert.equal(empty.isSet, true);
});

test("a secret setting that is set never has its value, even when empty or non-empty", () => {
  const name = "AGNTI_HELPER_TOKEN_PATH";
  for (const raw of ["/a/private/file", ""]) {
    const found = settingsFromEnv({ [name]: raw }).find((s) => s.name === name)!;
    assert.equal(found.secret, true);
    assert.equal(found.value, null);
    assert.equal(found.isSet, true);
  }
  const unset = settingsFromEnv({}).find((s) => s.name === name)!;
  assert.equal(unset.value, null);
  assert.equal(unset.isSet, false);
});

function sourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "checks") continue;
      files.push(...sourceFiles(full));
    } else if (/\.(?:ts|mjs)$/.test(entry.name) && !/\.test\./.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

function agntiNamesIn(text: string): string[] {
  return [...text.matchAll(/AGNTI_[A-Z0-9_]+/g)].map((match) => match[0]);
}

test("every AGNTI name read by the source is in the registry, and the registry has no strays", () => {
  const files = [
    ...sourceFiles(join(ROOT, "apps/server/src")),
    ...sourceFiles(join(ROOT, "tools")),
  ].filter((file) => file !== REGISTRY_FILE);
  assert.ok(files.some((file) => file.endsWith("main.ts")));
  assert.ok(files.some((file) => file.endsWith("doctor.mjs")));

  const inSource = new Set<string>();
  for (const file of files) {
    for (const name of agntiNamesIn(readFileSync(file, "utf8"))) inSource.add(name);
  }
  const inRegistry = new Set(SETTINGS.map((s) => s.name));

  const missing = [...inSource].filter((name) => !inRegistry.has(name)).sort();
  assert.deepEqual(
    missing,
    [],
    `read by source but missing from the registry (${missing.join(", ")})`,
  );
  const stale = [...inRegistry].filter((name) => !inSource.has(name)).sort();
  assert.deepEqual(
    stale,
    [],
    `listed in the registry but read by no source (${stale.join(", ")})`,
  );
});

test("the configuration page lists every registry setting and no other AGNTI name", () => {
  const inPage = new Set(agntiNamesIn(readFileSync(CONFIG_PAGE, "utf8")));
  const inRegistry = new Set(SETTINGS.map((s) => s.name));

  const missing = [...inRegistry].filter((name) => !inPage.has(name)).sort();
  assert.deepEqual(
    missing,
    [],
    `in the registry but missing from configuration.md (${missing.join(", ")})`,
  );
  const extra = [...inPage].filter((name) => !inRegistry.has(name)).sort();
  assert.deepEqual(
    extra,
    [],
    `named in configuration.md but not in the registry (${extra.join(", ")})`,
  );
});

test("settingByName finds each registry entry and nothing else", () => {
  for (const setting of SETTINGS) {
    assert.equal(settingByName(setting.name), setting);
  }
  assert.equal(settingByName("AGNTI_NOT_A_SETTING"), undefined);
  assert.equal(relative(ROOT, REGISTRY_FILE).includes("settings/registry.ts"), true);
});

test("the four notice settings are editable, on by default and choose quiet hours", () => {
  const booleans = [
    ["AGNTI_NOTICE_JOB_FINISHED", "job finishes or fails"],
    ["AGNTI_NOTICE_APPROVAL", "job needs your yes"],
    ["AGNTI_NOTICE_BRIEF", "morning brief is ready"],
    ["AGNTI_NOTICE_FACTORY", "factory runs out of work"],
  ] as const;
  for (const [name, words] of booleans) {
    const setting = settingByName(name);
    assert.ok(setting, name);
    assert.equal(setting.group, "notices", name);
    assert.equal(setting.type, "boolean", name);
    assert.equal(setting.default, "true", name);
    assert.equal(setting.editable, true, name);
    assert.equal(setting.livesIn, "app", name);
    assert.equal(setting.needsRestart, false, name);
    assert.equal(setting.secret, false, name);
    assert.equal(setting.what.toLowerCase().includes(words), true, name);
  }
  const quiet = settingByName("AGNTI_NOTICE_QUIET_HOURS");
  assert.ok(quiet);
  assert.equal(quiet.group, "notices");
  assert.equal(quiet.type, "choice");
  assert.equal(quiet.default, "none");
  assert.equal(quiet.editable, true);
  assert.equal(quiet.livesIn, "app");
  assert.equal(quiet.needsRestart, false);
  assert.deepEqual(quiet.choices, ["none", "22:00-07:00", "20:00-08:00"]);
  assert.match(quiet.what, /record's own time/);
});

test("the chat model key path is a secret path and the headers setting is listed", () => {
  const model = settingByName("AGNTI_MODEL");
  assert.ok(model);
  assert.equal(model.group, "chat");
  assert.equal(model.type, "choice");
  assert.equal(model.editable, true);
  assert.equal(model.livesIn, "app");
  assert.equal(model.needsRestart, false);
  assert.equal(model.secret, false);
  const url = settingByName("AGNTI_MODEL_URL");
  assert.equal(url?.editable, false);
  assert.equal(url?.livesIn, "file");
  const keyPath = settingByName("AGNTI_MODEL_KEY_PATH");
  assert.ok(keyPath);
  assert.equal(keyPath.group, "chat");
  assert.equal(keyPath.type, "path");
  assert.equal(keyPath.secret, true);
  assert.equal(keyPath.editable, false);
  const headers = settingByName("AGNTI_MODEL_HEADERS");
  assert.ok(headers);
  assert.equal(headers.group, "chat");
  assert.equal(headers.secret, false);
  assert.equal(headers.editable, false);
});

test("the factory inbox setting is a path that lives in the file and is not editable", () => {
  const inbox = settingByName("AGNTI_FACTORY_INBOX");
  assert.ok(inbox);
  assert.equal(inbox.group, "other");
  assert.equal(inbox.type, "path");
  assert.equal(inbox.livesIn, "file");
  assert.equal(inbox.editable, false);
  assert.equal(inbox.needsRestart, true);
  assert.equal(inbox.secret, false);
  assert.equal(inbox.default, null);
});
