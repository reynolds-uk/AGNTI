// T42-03: settings kept in the record, changed in the app.
// A setting stored here wins over the environment file; deleting the row
// puts the setting back to the environment value or its default.
import type { DatabaseSync } from "node:sqlite";
import { settingByName, settingsFromEnv } from "./registry.ts";
import type { Setting, SettingDefinition } from "./registry.ts";

type Row = Record<string, unknown>;

const activeDbs: DatabaseSync[] = [];

/** Makes a record database the one app readers use when no database is passed. */
export function activateSettingsDb(db: DatabaseSync): void {
  const at = activeDbs.indexOf(db);
  if (at >= 0) activeDbs.splice(at, 1);
  activeDbs.push(db);
}

/** Stops using a closed record database for app settings. */
export function deactivateSettingsDb(db: DatabaseSync): void {
  const at = activeDbs.indexOf(db);
  if (at >= 0) activeDbs.splice(at, 1);
}

function databaseFor(db?: DatabaseSync | null): DatabaseSync | null {
  if (db !== undefined) return db;
  return activeDbs.length > 0 ? activeDbs[activeDbs.length - 1] : null;
}

function readStored(db: DatabaseSync | null, name: string): string | null {
  if (db === null) return null;
  try {
    const row = db.prepare("SELECT value FROM settings WHERE name = ?").get(name) as Row | undefined;
    return row !== undefined && typeof row.value === "string" ? row.value : null;
  } catch {
    return null;
  }
}

/** The value kept in the app for one setting, or null when none is kept. */
export function appSetting(name: string, db?: DatabaseSync | null): string | null {
  return readStored(databaseFor(db), name);
}

/**
 * The one way code reads an editable setting: the app's kept value if there is one,
 * else the environment's own value, else the setting's default (or the fallback given).
 */
export function effectiveSetting(
  name: string,
  db?: DatabaseSync | null,
  env: Record<string, string | undefined> | null | undefined = process.env,
  fallback?: string | null,
): string | null {
  const definition = settingByName(name);
  if (definition === undefined) return fallback ?? null;
  const kept = readStored(databaseFor(db), name);
  if (kept !== null) return kept;
  if (env !== null && env !== undefined && (typeof env === "object" || typeof env === "function")) {
    try {
      if (Object.prototype.hasOwnProperty.call(env, name)) {
        const raw = (env as Record<string, unknown>)[name];
        if (typeof raw === "string") return raw;
      }
    } catch {
      // An unreadable environment value falls back like an unset one.
    }
  }
  return fallback !== undefined ? fallback : definition.default;
}

export class SettingsStore {
  private readonly db: DatabaseSync;
  private readonly now: () => string;

  constructor(db: DatabaseSync, now?: () => string) {
    this.db = db;
    this.now = now ?? (() => new Date().toISOString());
    activateSettingsDb(db);
  }

  get(name: string): string | null {
    return readStored(this.db, name);
  }

  set(name: string, value: string): void {
    // T90-05: a null character is kept by some builds of the database and cut by others, so a
    // value holding one would read back differently from machine to machine. It is refused.
    if (name.includes("\0") || value.includes("\0")) {
      throw new Error("a setting cannot hold a null character");
    }
    this.db.prepare(`
      INSERT INTO settings (name, value, changed_at) VALUES (?, ?, ?)
      ON CONFLICT(name) DO UPDATE SET value = excluded.value, changed_at = excluded.changed_at
    `).run(name, value, this.now());
  }

  delete(name: string): boolean {
    const result = this.db.prepare("DELETE FROM settings WHERE name = ?").run(name);
    return Number(result.changes) > 0;
  }

  all(): Map<string, string> {
    const out = new Map<string, string>();
    try {
      const rows = this.db.prepare("SELECT name, value FROM settings ORDER BY name").all() as Row[];
      for (const row of rows) {
        if (typeof row.name === "string" && typeof row.value === "string") {
          out.set(row.name, row.value);
        }
      }
    } catch {
      // A record without the settings table has no app values yet.
    }
    return out;
  }
}

export type SettingCheck =
  | { ok: true; value: string }
  | { ok: false; error: string };

function rangeWords(definition: SettingDefinition): string {
  if (definition.min !== null && definition.max !== null) {
    return `from ${definition.min} to ${definition.max}`;
  }
  if (definition.min !== null) return `of ${definition.min} or more`;
  if (definition.max !== null) return `of ${definition.max} or less`;
  return "";
}

/** Checks a value typed in the app against its setting's type, range or list. */
export function checkSettingValue(
  definition: SettingDefinition,
  raw: unknown,
): SettingCheck {
  const name = definition.name;
  if (typeof raw !== "string") return { ok: false, error: "value must be text" };
  const text = raw.trim();

  if (definition.type === "number") {
    const range = rangeWords(definition);
    const message = `${name} must be a whole number${range ? ` ${range}` : ""}`;
    if (text === "" || !/^\d+$/.test(text) || text.length > 15) {
      return { ok: false, error: message };
    }
    const value = Number(text);
    if (!Number.isSafeInteger(value)) return { ok: false, error: message };
    if (definition.min !== null && value < definition.min) return { ok: false, error: message };
    if (definition.max !== null && value > definition.max) return { ok: false, error: message };
    return { ok: true, value: String(value) };
  }

  if (definition.type === "boolean") {
    if (text === "true" || text === "false" || text === "1" || text === "0") {
      return { ok: true, value: text };
    }
    return { ok: false, error: `${name} must be true or false` };
  }

  if (definition.type === "choice") {
    const choices = definition.choices ?? [];
    if (!choices.includes(text)) {
      return {
        ok: false,
        error: `${name} must be one of: ${choices.join(", ")}`,
      };
    }
    return { ok: true, value: text };
  }

  if (text === "") return { ok: false, error: `${name} must not be empty` };
  if (text.length > 4000) return { ok: false, error: `${name} is too long` };
  return { ok: true, value: text };
}

/** Every setting with its value from the app, else the environment, and its set state. */
export function settingsWithStore(
  store: Pick<SettingsStore, "all"> | null | undefined,
  env: Record<string, string | undefined> = process.env,
): Setting[] {
  const base = settingsFromEnv(env);
  if (store === null || store === undefined) return base;
  let kept: Map<string, string>;
  try {
    kept = store.all();
  } catch {
    return base;
  }
  if (kept.size === 0) return base;
  return base.map((setting) => {
    if (!setting.editable) return setting;
    const value = kept.get(setting.name);
    if (value === undefined) return setting;
    return {
      ...setting,
      value: setting.secret ? null : value,
      isSet: true,
    };
  });
}

/** The live choices for a choice setting: the list given, plus the current value when it is missing. */
export function choicesWithCurrent(
  listed: readonly string[],
  current: string | null | undefined,
): string[] {
  const choices: string[] = [];
  for (const name of listed) {
    if (typeof name === "string" && name !== "" && !choices.includes(name)) choices.push(name);
  }
  if (typeof current === "string" && current !== "" && !choices.includes(current)) {
    choices.push(current);
  }
  return choices;
}

/** One setting with its live choices filled in, or unchanged when it is not a live choice. */
export function withChoices(
  setting: Setting | null,
  listed: readonly string[] | null | undefined,
): Setting | null {
  if (setting === null || listed === undefined || listed === null) return setting;
  if (setting.type !== "choice") return setting;
  return { ...setting, choices: choicesWithCurrent(listed, setting.value) };
}

/** Every setting, with live choices filled in for the names given. */
export function settingsWithChoices(
  settings: readonly Setting[],
  listedByName: ReadonlyMap<string, readonly string[]>,
): Setting[] {
  return settings.map((setting) => withChoices(setting, listedByName.get(setting.name)) ?? setting);
}

/** One setting with its current value from the app, else the environment. */
export function settingWithStore(
  name: string,
  store: Pick<SettingsStore, "all"> | null | undefined,
  env: Record<string, string | undefined> = process.env,
): Setting | null {
  return settingsWithStore(store, env).find((setting) => setting.name === name) ?? null;
}
