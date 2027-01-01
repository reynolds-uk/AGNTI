// Loads the settings and factories the command palette may offer by name, without React,
// so the rules can be tested on their own.
import type { PaletteSetting } from "./palette-model.ts";
import { freshList } from "./fresh-list.ts";
import type { FreshList } from "./fresh-list.ts";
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

export type PaletteSettingsLoader = FreshList<PaletteSetting>;
export const paletteSettingsLoader = (read: () => Promise<unknown> = getSystem): PaletteSettingsLoader =>
  freshList(read, (reply) => settingsListOf(reply).map(paletteSettingOf).filter((s) => s !== null));

export type PaletteFactoriesLoader = FreshList<FactoryChoice>;
export const paletteFactoriesLoader = (read: () => Promise<unknown> = () => getFactories()): PaletteFactoriesLoader =>
  freshList(read, (reply) => { const parsed = parseFactoriesReply(reply); return parsed === null ? [] : factoriesView(parsed).factories; });
