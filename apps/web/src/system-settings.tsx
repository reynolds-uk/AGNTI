// The System screen's settings list: every setting, grouped, searchable and editable where it lives.
import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { ChevronDown, CircleAlert } from "lucide-react";
import { deleteSetting, putSetting } from "./system-api.ts";
import {
  SETTING_BUSY_WHY,
  SETTING_CANCEL_LABEL,
  SETTING_DEFAULT_LABEL,
  SETTING_EDIT_LABEL,
  SETTING_SAVED_WORDS,
  SETTING_SAVE_LABEL,
  SETTING_SAVE_REFUSED_REASON,
  SYSTEM_EMPTY_SEARCH,
  cancelSettingEdit,
  changeSettingEdit,
  refusedSettingEdit,
  restingSettingEdit,
  savedSettingEdit,
  settingDiffersFromDefault,
  settingEditAnnouncement,
  settingEditInitialValue,
  settingEditReason,
  settingRangeWords,
  settingResetStart,
  settingSaveStart,
  settingValueWords,
  startSettingEdit,
} from "./system-model.ts";
import type {
  SettingEditState,
  SettingView,
  SystemSettingGroup,
  SystemView,
} from "./system-model.ts";
import {
  SETTING_CHOICE_LABEL,
  initialSettingChoice,
  settingCanChangeHere,
  settingChoiceOptions,
  settingGroupsToShow,
  settingRowHeading,
  settingRowLines,
} from "./system-settings-model.ts";
import type { SettingChoice } from "./system-settings-model.ts";
import {
  Button,
  Field,
  SectionHeader,
  Segmented,
} from "./ui.tsx";

function reasonWords(cause: unknown): string {
  return cause instanceof Error && cause.message ? cause.message : SETTING_SAVE_REFUSED_REASON;
}

function isOn(value: string): boolean {
  const text = value.trim().toLowerCase();
  return text === "true" || text === "1" || text === "on";
}

function SettingItem({ view, preview }: { view: SettingView; preview?: SettingEditState }) {
  const source = view.setting;
  const [edit, setEdit] = useState<SettingEditState>(() => preview ?? restingSettingEdit(source));
  const sourceKey = `${source.name}|${source.label ?? ""}|${source.value ?? ""}|${source.isSet}|${source.default ?? ""}|${source.editable}|${source.needsRestart}`;
  const lastSourceKey = useRef(sourceKey);
  const lastPreview = useRef(preview);
  const editorRef = useRef<HTMLDivElement>(null);
  const editRef = useRef<HTMLSpanElement>(null);
  const wasEditing = useRef(edit.kind === "editing" || edit.kind === "checking" || edit.kind === "refused");

  useEffect(() => {
    if (preview !== lastPreview.current) {
      lastPreview.current = preview;
      if (preview !== undefined) setEdit(preview);
      return;
    }
    if (preview === undefined && lastSourceKey.current !== sourceKey) {
      lastSourceKey.current = sourceKey;
      setEdit(restingSettingEdit(source));
    }
  }, [preview, source, sourceKey]);

  const editing = edit.kind === "editing" || edit.kind === "checking" || edit.kind === "refused";
  const saving = edit.kind === "saving";
  const open = editing || saving;

  useEffect(() => {
    if (editing && !wasEditing.current) {
      requestAnimationFrame(() => {
        editorRef.current?.querySelector<HTMLElement>("input, button[role='radio'], select")?.focus();
      });
    }
    wasEditing.current = editing;
  }, [editing]);

  const current = edit.setting;
  const editValue = edit.kind === "resting" ? settingEditInitialValue(current) : edit.value;
  const reason = settingEditReason(edit);
  const differs = settingDiffersFromDefault(current);
  const range = settingRangeWords(current);
  const heading = settingRowHeading(current);
  const lines = settingRowLines(current);
  const canChange = settingCanChangeHere(current);

  const focusEdit = () => {
    requestAnimationFrame(() => {
      editRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    });
  };

  const cancel = () => {
    setEdit(cancelSettingEdit(edit));
    focusEdit();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape" && editing) {
      event.preventDefault();
      event.stopPropagation();
      setEdit(cancelSettingEdit(edit));
      focusEdit();
    }
  };

  const send = async (started: SettingEditState, mode: "save" | "default") => {
    if (started.kind !== "saving") return;
    setEdit(started);
    try {
      const changed = mode === "default"
        ? await deleteSetting(started.setting.name)
        : await putSetting(started.setting.name, started.value);
      setEdit(savedSettingEdit(started, changed));
    } catch (cause) {
      setEdit(refusedSettingEdit(started, reasonWords(cause)));
    }
  };

  const save = () => {
    const started = settingSaveStart(edit);
    if (started === null) return;
    void send(started, "save");
  };

  const reset = () => {
    const started = settingResetStart(edit);
    if (started === null) return;
    void send(started, "default");
  };

  const textControl = (disabled: boolean) => (
    <Field
      label="New value"
      type={current.type === "number" ? "number" : "text"}
      inputMode={current.type === "number" ? "numeric" : undefined}
      value={editValue}
      min={current.type === "number" && current.min !== null ? current.min : undefined}
      max={current.type === "number" && current.max !== null ? current.max : undefined}
      step={current.type === "number" ? 1 : undefined}
      disabled={disabled}
      hint={current.type === "number" ? range ?? undefined : undefined}
      error={reason}
      onChange={(event) => {
        if (!disabled) setEdit(changeSettingEdit(edit, event.target.value));
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && edit.kind === "editing") {
          event.preventDefault();
          save();
        }
      }}
    />
  );

  const control = () => {
    if (current.type === "boolean") {
      if (saving) {
        return <p className="min-w-0 break-words text-md text-text">{isOn(editValue) ? "On" : "Off"}</p>;
      }
      return (
        <Segmented
          label="New value"
          value={isOn(editValue) ? "true" : "false"}
          onChange={(value) => setEdit(changeSettingEdit(edit, value))}
          options={[
            { value: "true", label: "On" },
            { value: "false", label: "Off" },
          ]}
        />
      );
    }
    if (current.type === "choice" && (current.choices?.length ?? 0) > 0) {
      if (saving) {
        return <p className="min-w-0 break-words text-md text-text">{editValue}</p>;
      }
      const choices = current.choices ?? [];
      return (
        <Segmented
          label="New value"
          value={choices.includes(editValue) ? editValue : null}
          allowNone
          onChange={(value) => {
            if (value !== null) setEdit(changeSettingEdit(edit, value));
          }}
          options={choices.map((choice) => ({ value: choice, label: choice }))}
        />
      );
    }
    return textControl(saving);
  };

  const segmented = current.type === "boolean" ||
    (current.type === "choice" && (current.choices?.length ?? 0) > 0);
  const savingMode = edit.kind === "saving" ? edit.mode ?? "save" : null;
  const waitingSave = savingMode === "save";
  const waitingDefault = savingMode === "default";
  const saveBlocked = edit.kind === "checking" || edit.kind === "refused"
    ? edit.reason
    : saving && !waitingSave
      ? SETTING_BUSY_WHY
      : null;

  return (
    <li className="min-w-0 border-t border-border first:border-t-0">
      <div className="flex min-w-0 flex-col gap-1 px-4 py-3" onKeyDown={onKeyDown}>
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="break-words text-md text-text">{heading.title}</p>
          {heading.variableName !== null && (
            <p className="break-all font-mono text-sm text-text-secondary">{heading.variableName}</p>
          )}
        </div>
        <p className="break-words text-md text-text-secondary">{current.what}</p>
        <p className="min-w-0 break-words text-md text-text">{settingValueWords(current)}</p>
        {lines.note !== null && (
          <p className="break-words text-sm text-text-tertiary">{lines.note}</p>
        )}
        {canChange && (
          <>
            <p role="status" className="sr-only">{settingEditAnnouncement(edit)}</p>
            {edit.kind === "saved" && (
              <p className="break-words text-sm text-text-secondary">{SETTING_SAVED_WORDS}</p>
            )}
            {open && (
              <div ref={editorRef} className="mt-2 flex flex-col gap-3">
                {control()}
                {segmented && reason !== null && (
                  <p role={edit.kind === "refused" ? "alert" : undefined}
                    className="text-sm flex min-w-0 items-center gap-1 text-danger">
                    <CircleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.75} /><span className="min-w-0 break-words">{reason}</span>
                  </p>
                )}
                {!segmented && edit.kind === "refused" && reason !== null && (
                  <p role="alert" className="sr-only">{reason}</p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button look="primary" waiting={waitingSave}
                    disabled={saving || saveBlocked !== null}
                    why={saving && !waitingSave ? SETTING_BUSY_WHY : saveBlocked ?? undefined}
                    onClick={save}>
                    {SETTING_SAVE_LABEL}
                  </Button>
                  <Button look="secondary" disabled={saving}
                    why={saving ? SETTING_BUSY_WHY : undefined}
                    onClick={cancel}>
                    {SETTING_CANCEL_LABEL}
                  </Button>
                  {differs && (
                    <Button look="quiet" waiting={waitingDefault}
                      disabled={saving && !waitingDefault}
                      why={saving && !waitingDefault ? SETTING_BUSY_WHY : undefined}
                      onClick={reset}>
                      {SETTING_DEFAULT_LABEL}
                    </Button>
                  )}
                </div>
              </div>
            )}
            {!open && (
              <div className="mt-2 flex flex-wrap gap-2">
                <span ref={editRef} className="inline-flex">
                  <Button look="secondary"
                    onClick={() => setEdit(startSettingEdit(current))}>
                    {SETTING_EDIT_LABEL}
                  </Button>
                </span>
                {differs && (
                  <Button look="quiet" onClick={reset}>
                    {SETTING_DEFAULT_LABEL}
                  </Button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </li>
  );
}

export interface SettingPreview {
  name: string;
  state: SettingEditState;
}

function SettingGroupCard({ group, previewEdit }: {
  group: SystemSettingGroup;
  previewEdit?: SettingPreview;
}) {
  const [open, setOpen] = useState(true);
  return (
    <section className="min-w-0 rounded-card border border-border bg-surface">
      <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary className="flex min-h-tap cursor-pointer list-none items-center justify-between gap-3 rounded-card px-4 py-3 text-md font-medium text-text transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2">
          <span className="min-w-0 break-words">{group.title}</span>
          <span className="flex shrink-0 items-center gap-2 text-sm font-normal text-text-tertiary">
            <span className="font-mono tabular">{group.settings.length}</span>
            <ChevronDown aria-hidden className="size-4" strokeWidth={1.75} />
          </span>
        </summary>
        <ul className="min-w-0 border-t border-border">
          {group.settings.map((setting) => (
            <SettingItem key={setting.name} view={setting}
              preview={previewEdit?.name === setting.name ? previewEdit.state : undefined} />
          ))}
        </ul>
      </details>
    </section>
  );
}

export function SettingsList({ view, previewEdit }: {
  view: SystemView;
  previewEdit?: SettingPreview;
}) {
  const [query, setQuery] = useState("");
  const [choice, setChoice] = useState<SettingChoice>(() => initialSettingChoice(view.groups));
  const shown = settingGroupsToShow(view.groups, choice, query);
  const total = view.groups.reduce((sum, group) => sum + group.settings.length, 0);
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <SectionHeader title="Settings" count={total} />
      <div className="w-full lg:w-fit">
        <Segmented label={SETTING_CHOICE_LABEL} value={choice}
          onChange={setChoice} options={settingChoiceOptions(view.groups)} />
      </div>
      <Field label="Search settings" type="search" placeholder="Name or words"
        value={query} onChange={(event) => setQuery(event.target.value)} />
      {shown.length === 0 ? (
        <p role="status" className="break-words text-md text-text-secondary">{SYSTEM_EMPTY_SEARCH}</p>
      ) : (
        <div className="flex min-w-0 flex-col gap-3">
          {shown.map((group) => (
            <SettingGroupCard key={group.group} group={group} previewEdit={previewEdit} />
          ))}
        </div>
      )}
    </section>
  );
}

