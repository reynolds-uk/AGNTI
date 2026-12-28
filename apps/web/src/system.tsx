// The System screen: what AGNTI is using right now and every setting, editable where it lives in the app.
import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { ChevronDown, CircleAlert, CloudOff, RefreshCw } from "lucide-react";
import { deleteSetting, getSystem, putSetting } from "./system-api.ts";
import {
  SETTING_BUSY_WHY,
  SETTING_CANCEL_LABEL,
  SETTING_DEFAULT_LABEL,
  SETTING_EDIT_LABEL,
  SETTING_FILE_NOTE,
  SETTING_RESTART_NOTE,
  SETTING_SAVED_WORDS,
  SETTING_SAVE_LABEL,
  SETTING_SAVE_REFUSED_REASON,
  SYSTEM_EMPTY_SEARCH,
  SYSTEM_REFRESH_LABEL,
  cancelSettingEdit,
  changeSettingEdit,
  filterSystemGroups,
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
  systemAnnouncement,
  systemSurface,
} from "./system-model.ts";
import type {
  SettingEditState,
  SettingView,
  StatusTone,
  SystemReply,
  SystemSettingGroup,
  SystemView,
} from "./system-model.ts";
import {
  Button,
  Empty,
  ErrorState,
  Field,
  Page,
  SectionHeader,
  Segmented,
  SkeletonRows,
  cx,
  useOnline,
} from "./ui.tsx";

const TONE_DOT: Record<StatusTone, string> = {
  good: "bg-ok-dot",
  attention: "bg-attention",
  off: "bg-text-tertiary",
  unknown: "bg-text-disabled",
};

const TONE_WORDS: Record<StatusTone, string> = {
  good: "Good",
  attention: "Needs attention",
  off: "Off",
  unknown: "Not known",
};

const ERROR_FALLBACK = "The system status could not be loaded.";

export interface SystemLoad {
  reply: SystemReply | null;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
}

export function useSystem(): SystemLoad {
  const [reply, setReply] = useState<SystemReply | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    setReply(null);
    try {
      setReply(await getSystem());
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : ERROR_FALLBACK);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { reply, loading, error, reload };
}

function StatusRows({ view }: { view: SystemView }) {
  return (
    <section className="flex flex-col">
      <SectionHeader title="Status" />
      <ul className="overflow-hidden rounded-card border border-border bg-surface">
        {view.rows.map((row) => (
          <li key={row.key}
            className="flex items-start gap-3 border-t border-border px-4 py-3 first:border-t-0">
            <span aria-hidden
              className={cx("mt-2 size-2 shrink-0 rounded-pill", TONE_DOT[row.tone])} />
            <span className="sr-only">{TONE_WORDS[row.tone]}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm text-text-secondary">{row.label}</span>
              <span className="block break-words text-md text-text">{row.value}</span>
              {row.detail !== undefined && (
                <span className="block break-words text-sm text-text-tertiary">{row.detail}</span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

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
  const sourceKey = `${source.name}|${source.value ?? ""}|${source.isSet}|${source.default ?? ""}|${source.editable}|${source.needsRestart}`;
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
        return <p className="text-md text-text">{isOn(editValue) ? "On" : "Off"}</p>;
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
        return <p className="text-md text-text">{editValue}</p>;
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
    <li className="border-t border-border first:border-t-0">
      {/* Settings kept in the file show no control and the calm line "Set in the configuration file." */}
      <div className="flex flex-col gap-1 px-4 py-3" onKeyDown={onKeyDown}>
        <p className="break-all font-mono text-sm text-text">{current.name}</p>
        <p className="text-md text-text-secondary">{current.what}</p>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="break-words text-md text-text">{settingValueWords(current)}</p>
          <p className="text-sm text-text-tertiary">
            {current.livesIn === "file" ? SETTING_FILE_NOTE : "changed here"}
          </p>
        </div>
        {current.needsRestart && (
          <p className="text-sm text-text-tertiary">{SETTING_RESTART_NOTE}</p>
        )}
        {current.editable && current.livesIn === "app" && (
          <>
            <p role="status" className="sr-only">{settingEditAnnouncement(edit)}</p>
            {edit.kind === "saved" && (
              <p className="text-sm text-text-secondary">{SETTING_SAVED_WORDS}</p>
            )}
            {open && (
              <div ref={editorRef} className="mt-2 flex flex-col gap-3">
                {control()}
                {segmented && reason !== null && (
                  <p role={edit.kind === "refused" ? "alert" : undefined}
                    className="text-sm flex items-center gap-1 text-danger">
                    <CircleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />{reason}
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
    <section className="rounded-card border border-border bg-surface">
      <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary className="flex min-h-tap cursor-pointer list-none items-center justify-between gap-3 rounded-card px-4 py-3 text-md font-medium text-text transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2">
          <span>{group.title}</span>
          <span className="flex items-center gap-2 text-sm font-normal text-text-tertiary">
            <span className="font-mono tabular">{group.settings.length}</span>
            <ChevronDown aria-hidden className="size-4" strokeWidth={1.75} />
          </span>
        </summary>
        <ul className="border-t border-border">
          {group.settings.map((setting) => (
            <SettingItem key={setting.name} view={setting}
              preview={previewEdit?.name === setting.name ? previewEdit.state : undefined} />
          ))}
        </ul>
      </details>
    </section>
  );
}

function SettingsList({ view, previewEdit }: {
  view: SystemView;
  previewEdit?: SettingPreview;
}) {
  const [query, setQuery] = useState("");
  const shown = filterSystemGroups(view.groups, query);
  return (
    <section className="flex flex-col gap-3">
      <SectionHeader title="Settings" count={view.groups.reduce((sum, group) => sum + group.settings.length, 0)} />
      <Field label="Search settings" type="search" placeholder="Name or words"
        value={query} onChange={(event) => setQuery(event.target.value)} />
      {shown.length === 0 ? (
        <p role="status" className="text-md text-text-secondary">{SYSTEM_EMPTY_SEARCH}</p>
      ) : (
        <div className="flex flex-col gap-3">
          {shown.map((group) => (
            <SettingGroupCard key={group.group} group={group} previewEdit={previewEdit} />
          ))}
        </div>
      )}
    </section>
  );
}

function ReadyContent({ view, onRefresh, previewEdit }: {
  view: SystemView;
  onRefresh: () => void;
  previewEdit?: SettingPreview;
}) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-md text-text-secondary">Everything AGNTI is using right now.</p>
        <Button look="secondary" icon={RefreshCw} onClick={onRefresh}>{SYSTEM_REFRESH_LABEL}</Button>
      </div>
      <StatusRows view={view} />
      <SettingsList view={view} previewEdit={previewEdit} />
    </div>
  );
}

export function SystemPage({ reply, loading, error, onRetry, previewEdit }: {
  reply: SystemReply | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  previewEdit?: SettingPreview;
}) {
  const online = useOnline();
  const state = systemSurface({ online, reply, loading, error, now: new Date() });
  const live = <p role="status" className="sr-only">{systemAnnouncement(state)}</p>;

  if (state.kind === "loading") {
    return <>{live}<SkeletonRows rows={5} label={state.label} /></>;
  }
  if (state.kind === "error") {
    return <>{live}<ErrorState title={state.title} reason={state.reason} onRetry={onRetry} /></>;
  }
  if (state.kind === "offline") {
    return (
      <>
        {live}
        <Empty icon={CloudOff} title={state.title}
          action={
            <Button look="secondary" disabled why={state.why}>
              {SYSTEM_REFRESH_LABEL}<span className="sr-only">{". "}{state.why}</span>
            </Button>
          }>
          {state.body}
        </Empty>
      </>
    );
  }
  return (
    <>
      {live}
      <ReadyContent view={state.view} onRefresh={onRetry} previewEdit={previewEdit} />
    </>
  );
}

export function System() {
  const { reply, loading, error, reload } = useSystem();
  return (
    <Page title="System" line="What AGNTI is using right now.">
      <SystemPage reply={reply} loading={loading} error={error}
        onRetry={() => { void reload(); }} />
    </Page>
  );
}
