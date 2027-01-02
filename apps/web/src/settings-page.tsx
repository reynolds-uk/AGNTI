// Settings: what you are told and when, how the local AI answers, and every other setting folded away under its technical name.
import { useState } from "react";
import { Part, Wrong, useWork } from "./ais-parts.tsx";
import { PhoneNotices } from "./phone-notices.tsx";
import { putSetting } from "./system-api.ts";
import type { SystemView } from "./system-model.ts";
import { Fold } from "./system-parts.tsx";
import { SettingsList } from "./system-settings.tsx";
import type { SettingPreview } from "./system-settings.tsx";
import { TECHNICAL_TITLE, choiceOf, noticeSwitches } from "./settings-page-model.ts";
import type { ChoiceOf } from "./settings-page-model.ts";
import { SectionHeader, Segmented, Switch } from "./ui.tsx";

export function SettingsScreen({ view, previewEdit, settingName, onChanged }: { view: SystemView; previewEdit?: SettingPreview; settingName?: string | null; onChanged: () => void }) {
  const { doing, wrong, run } = useWork();
  /** What was just chosen stands at once, and the server's own word takes its place when the page is read again. */
  const [set, setSet] = useState<ReadonlyMap<string, string>>(new Map());
  const put = (name: string, value: string): void => { void run(name, async () => { await putSetting(name, value); setSet((was) => new Map([...was, [name, value]])); onChanged(); }); };
  const told = noticeSwitches(view, { factory: view.rows.some((r) => r.key === "factory"), workshop: view.rows.some((r) => r.key === "workshop") }).map((s) => ({ ...s, on: set.has(s.name) ? set.get(s.name) === "true" : s.on }));
  const quiet = choiceOf(view, "quiet"), length = choiceOf(view, "length"), notes = choiceOf(view, "notes");
  const choice = (c: ChoiceOf | null) => c === null ? null : (
    <Part title={c.title}>
      <div className="max-w-md"><Segmented allowNone label={c.title} value={set.get(c.name) ?? c.value} options={c.options} onChange={(v) => { if (v !== null) put(c.name, v); }} /></div>
      <p className="break-words text-sm text-text-secondary">{c.own !== null && !set.has(c.name) ? `It is set to ${c.own} now. ` : ""}{c.line}</p>
    </Part>
  );
  return (
    <div className="flex min-w-0 flex-col gap-12">
      <section aria-label="Notices" className="flex min-w-0 flex-col">
        <SectionHeader title="Notices on this device" />
        <div className="flex max-w-reading flex-col gap-6">
          <PhoneNotices onChanged={onChanged} />
          {told.length > 0 && <Part title="Tell me when"><ul className="list-group">{told.map((s) => <li key={s.name} className="list-row"><Switch title={s.title} on={s.on} waiting={doing === s.name} onChange={(on) => put(s.name, String(on))} /></li>)}</ul></Part>}
          {choice(quiet)}
        </div>
      </section>
      {(length !== null || notes !== null) && (
        <section aria-label="The local AI" className="flex min-w-0 flex-col">
          <SectionHeader title="The local AI, in Chat" />
          <div className="flex max-w-reading flex-col gap-6 pt-1">{choice(length)}{choice(notes)}</div>
        </section>
      )}
      {wrong !== null && <Wrong words={wrong} />}
      <Fold title={TECHNICAL_TITLE} open={settingName != null || previewEdit !== undefined}>
        <div className="pt-2"><SettingsList view={view} previewEdit={previewEdit} settingName={settingName} /></div>
      </Fold>
    </div>
  );
}
