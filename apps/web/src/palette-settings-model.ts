// Loads the settings and factories the command palette may offer by name, without React,
// so the rules can be tested on their own.
import type { PaletteSetting } from "./palette-model.ts";
import { getFactories } from "./factory-api.ts";
import { factoriesView, parseFactoriesReply } from "./factories-model.ts";
import type { FactoryChoice } from "./factories-model.ts";
import { getSystem } from "./system-api.ts";

function paletteSettingOf(raw: unknown): PaletteSetting | null {
  if (typeof raw !== "object" || raw === null) return null;
  const value = raw as { name?: unknown; label?: unknown; livesIn?: unknown; editable?: unknown };
  if (typeof value.name !== "string" || value.name === "") return null;
  if (value.livesIn !== "app" && value.livesIn !== "file") return null;
  if (typeof value.editable !== "boolean") return null;
  return {
    name: value.name,
    label: typeof value.label === "string" ? value.label : null,
    livesIn: value.livesIn,
    editable: value.editable,
  };
}

function settingsListOf(reply: unknown): readonly unknown[] {
  if (typeof reply !== "object" || reply === null) return [];
  const settings = (reply as { settings?: unknown }).settings;
  return Array.isArray(settings) ? settings : [];
}

export interface PaletteSettingsLoader {
  load: () => Promise<readonly PaletteSetting[]>;
}

/** One loader asks for the settings once, keeps them while the app is open and never reports an error. */
export function paletteSettingsLoader(read: () => Promise<unknown> = getSystem): PaletteSettingsLoader {
  let outcome: readonly PaletteSetting[] | null = null;
  let inFlight: Promise<readonly PaletteSetting[]> | null = null;
  const empty: readonly PaletteSetting[] = [];
  const load = (): Promise<readonly PaletteSetting[]> => {
    if (outcome !== null) return Promise.resolve(outcome);
    if (inFlight !== null) return inFlight;
    inFlight = Promise.resolve()
      .then(read)
      .then((reply) => {
        const settings: PaletteSetting[] = [];
        for (const raw of settingsListOf(reply)) {
          const setting = paletteSettingOf(raw);
          if (setting !== null) settings.push(setting);
        }
        outcome = settings;
        return settings;
      })
      .catch(() => {
        outcome = empty;
        return empty;
      })
      .finally(() => {
        inFlight = null;
      });
    return inFlight;
  };
  return { load };
}

export interface PaletteFactoriesLoader {
  load: () => Promise<readonly FactoryChoice[]>;
}

/** One loader asks for the factory list once, keeps it while the app is open and never reports an error. */
export function paletteFactoriesLoader(
  read: () => Promise<unknown> = () => getFactories(),
): PaletteFactoriesLoader {
  let outcome: readonly FactoryChoice[] | null = null;
  let inFlight: Promise<readonly FactoryChoice[]> | null = null;
  const empty: readonly FactoryChoice[] = [];
  const load = (): Promise<readonly FactoryChoice[]> => {
    if (outcome !== null) return Promise.resolve(outcome);
    if (inFlight !== null) return inFlight;
    inFlight = Promise.resolve()
      .then(read)
      .then((reply) => {
        const parsed = parseFactoriesReply(reply);
        outcome = parsed === null ? empty : factoriesView(parsed).factories;
        return outcome;
      })
      .catch(() => {
        outcome = empty;
        return empty;
      })
      .finally(() => {
        inFlight = null;
      });
    return inFlight;
  };
  return { load };
}
