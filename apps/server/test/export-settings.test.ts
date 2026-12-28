import { test } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { exportAll } from "../src/record/export-all.ts";
import { SETTINGS } from "../src/settings/registry.ts";
import { SettingsStore } from "../src/settings/store.ts";

function tempRoot(t: { after: (fn: () => void) => void }): string {
  const root = mkdtempSync(join(tmpdir(), "agnti-export-settings-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function makeStore(root: string): RecordStore {
  const data = join(root, "data");
  mkdirSync(data, { recursive: true });
  return new RecordStore({ path: join(data, "record.sqlite"), now: () => "2026-12-25T09:00:00.000Z" });
}

function readSettings(out: string): {
  changed: Array<{ name: string; value: string; changedAt: string }>;
  registry: Array<{ name: string; group: string; default: string | null }>;
} {
  return JSON.parse(readFileSync(join(out, "settings.json"), "utf8")) as {
    changed: Array<{ name: string; value: string; changedAt: string }>;
    registry: Array<{ name: string; group: string; default: string | null }>;
  };
}

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(full));
    else out.push(full);
  }
  return out;
}

function withEnv(extra: Record<string, string>): () => void {
  const saved = new Map<string, string | undefined>();
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("AGNTI_")) {
      saved.set(key, process.env[key]);
      delete process.env[key];
    }
  }
  for (const [key, value] of Object.entries(extra)) {
    if (!saved.has(key)) saved.set(key, process.env[key]);
    process.env[key] = value;
  }
  return () => {
    for (const key of Object.keys(process.env)) {
      if (key.startsWith("AGNTI_")) delete process.env[key];
    }
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

test("a changed setting appears in settings.json with its value and changed moment", (t) => {
  const root = tempRoot(t);
  const store = makeStore(root);
  try {
    const when = "2026-12-24T09:30:00.000Z";
    const settings = new SettingsStore(store.db, () => when);
    settings.set("AGNTI_CONTEXT_WORDS", "900");

    const out = join(root, "out");
    const result = exportAll(store, out);
    assert.ok(result.files.includes("settings.json"));
    assert.equal(statSync(join(out, "settings.json")).mode & 0o777, 0o600);

    const json = readSettings(out);
    assert.deepEqual(Object.keys(json).sort(), ["changed", "registry"]);
    assert.deepEqual(json.changed, [
      { name: "AGNTI_CONTEXT_WORDS", value: "900", changedAt: when },
    ]);
  } finally {
    store.close();
  }
});

test("settings.json lists name, group and default for every non-secret setting", (t) => {
  const root = tempRoot(t);
  const store = makeStore(root);
  try {
    const out = join(root, "out");
    exportAll(store, out);
    const json = readSettings(out);
    const nonSecret = SETTINGS.filter((setting) => !setting.secret);
    const hidden = SETTINGS.filter((setting) => setting.secret);
    assert.ok(hidden.length > 0);
    assert.deepEqual(
      json.registry,
      nonSecret.map((setting) => ({
        name: setting.name,
        group: setting.group,
        default: setting.default,
      })),
    );
    for (const setting of json.registry) {
      assert.deepEqual(Object.keys(setting).sort(), ["default", "group", "name"]);
    }
    for (const setting of hidden) {
      assert.equal(json.registry.some((entry) => entry.name === setting.name), false, setting.name);
    }
  } finally {
    store.close();
  }
});

test("a record with no changed settings still writes settings.json with an empty list", (t) => {
  const root = tempRoot(t);
  const store = makeStore(root);
  try {
    const out = join(root, "out");
    const result = exportAll(store, out);
    assert.ok(result.files.includes("settings.json"));
    assert.equal(existsSync(join(out, "settings.json")), true);
    const json = readSettings(out);
    assert.deepEqual(json.changed, []);
    assert.ok(json.registry.length > 0);
  } finally {
    store.close();
  }
});

test("the notes shape writes the same settings.json as the record shape", (t) => {
  const root = tempRoot(t);
  const store = makeStore(root);
  try {
    const settings = new SettingsStore(store.db, () => "2026-12-24T10:00:00.000Z");
    settings.set("AGNTI_MODEL_MAX_TOKENS", "321");

    const recordOut = join(root, "record-out");
    const notesOut = join(root, "notes-out");
    const recordResult = exportAll(store, recordOut);
    const notesResult = exportAll(store, notesOut, { as: "notes" });
    assert.ok(recordResult.files.includes("settings.json"));
    assert.ok(notesResult.files.includes("settings.json"));
    assert.equal(existsSync(join(notesOut, "settings.json")), true);
    assert.equal(
      readFileSync(join(notesOut, "settings.json"), "utf8"),
      readFileSync(join(recordOut, "settings.json"), "utf8"),
    );
  } finally {
    store.close();
  }
});

test("secret paths and environment values appear in no exported file", (t) => {
  const root = tempRoot(t);
  const store = makeStore(root);
  const modelFile = join(root, "private", "model-key.txt");
  const helperFile = join(root, "private", "helper-key.txt");
  const envValue = "1500";
  const restoreEnv = withEnv({
    AGNTI_MODEL_KEY_PATH: modelFile,
    AGNTI_HELPER_TOKEN_PATH: helperFile,
    AGNTI_CONTEXT_WORDS: envValue,
  });
  try {
    const settings = new SettingsStore(store.db, () => "2026-12-24T11:00:00.000Z");
    settings.set("AGNTI_MODEL_MAX_TOKENS", "123");
    const out = join(root, "out");
    exportAll(store, out, { includeConfidential: true });
    const files = filesUnder(out);
    for (const file of files) {
      const bytes = readFileSync(file);
      for (const value of [modelFile, helperFile, envValue, "AGNTI_MODEL_KEY_PATH", "AGNTI_HELPER_TOKEN_PATH"]) {
        assert.equal(bytes.includes(Buffer.from(value, "utf8")), false, `${value} appeared in ${file}`);
      }
    }
    assert.ok(readFileSync(join(out, "settings.json"), "utf8").includes("123"));
  } finally {
    restoreEnv();
    store.close();
  }
});

test("a secret setting row kept in the record is left out of settings.json", (t) => {
  const root = tempRoot(t);
  const store = makeStore(root);
  try {
    const where = join(root, "private", "helper-key.txt");
    const settings = new SettingsStore(store.db, () => "2026-12-24T12:00:00.000Z");
    settings.set("AGNTI_HELPER_TOKEN_PATH", where);
    settings.set("AGNTI_CONTEXT_WORDS", "700");

    const out = join(root, "out");
    exportAll(store, out);
    const json = readSettings(out);
    assert.deepEqual(json.changed.map((entry) => entry.name), ["AGNTI_CONTEXT_WORDS"]);
    for (const file of filesUnder(out)) {
      const bytes = readFileSync(file);
      assert.equal(bytes.includes(Buffer.from(where, "utf8")), false, file);
    }
  } finally {
    store.close();
  }
});

test("several changed settings are exported in name order with their latest change", (t) => {
  const root = tempRoot(t);
  const store = makeStore(root);
  try {
    const times = [
      "2026-12-24T09:00:00.000Z",
      "2026-12-24T09:01:00.000Z",
      "2026-12-24T09:02:00.000Z",
    ];
    let tick = 0;
    const settings = new SettingsStore(store.db, () => times[tick++] ?? times[2]);
    settings.set("AGNTI_MODEL_MAX_TOKENS", "200");
    settings.set("AGNTI_CONTEXT_WORDS", "900");
    settings.set("AGNTI_MODEL_MAX_TOKENS", "300");

    const out = join(root, "out");
    exportAll(store, out);
    const json = readSettings(out);
    assert.deepEqual(json.changed, [
      { name: "AGNTI_CONTEXT_WORDS", value: "900", changedAt: times[1] },
      { name: "AGNTI_MODEL_MAX_TOKENS", value: "300", changedAt: times[2] },
    ]);
  } finally {
    store.close();
  }
});

test("a project named settings.json does not collide with the settings file in notes", (t) => {
  const root = tempRoot(t);
  const store = makeStore(root);
  try {
    const project = store.addProject("settings.json");
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    store.save({
      kind: "note",
      text: "A note in a project named like the settings file.",
      origin: "said",
      sourceId: source,
      projectId: project,
    });

    const out = join(root, "out");
    const result = exportAll(store, out, { as: "notes" });
    assert.ok(result.files.includes("settings.json"));
    assert.equal(statSync(join(out, "settings.json")).isFile(), true);
    assert.equal(statSync(join(out, "settings.json-1")).isDirectory(), true);
    assert.deepEqual(readSettings(out).changed, []);
  } finally {
    store.close();
  }
});
