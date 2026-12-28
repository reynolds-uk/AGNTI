// The System screen: what AGNTI is using right now and every setting, read-only.
import { useCallback, useEffect, useState } from "react";
import { ChevronDown, CloudOff, RefreshCw } from "lucide-react";
import { getSystem } from "./system-api.ts";
import {
  SYSTEM_EMPTY_SEARCH,
  SYSTEM_REFRESH_LABEL,
  filterSystemGroups,
  systemAnnouncement,
  systemSurface,
} from "./system-model.ts";
import type {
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

function SettingGroupCard({ group }: { group: SystemSettingGroup }) {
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
            <li key={setting.name}
              className="flex flex-col gap-1 border-t border-border px-4 py-3 first:border-t-0">
              <p className="break-all font-mono text-sm text-text">{setting.name}</p>
              <p className="text-md text-text-secondary">{setting.what}</p>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="break-words text-md text-text">{setting.value}</p>
                <p className="text-sm text-text-tertiary">{setting.livesInWords}</p>
              </div>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

function SettingsList({ view }: { view: SystemView }) {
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
            <SettingGroupCard key={group.group} group={group} />
          ))}
        </div>
      )}
    </section>
  );
}

function ReadyContent({ view, onRefresh }: { view: SystemView; onRefresh: () => void }) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-md text-text-secondary">Everything AGNTI is using right now.</p>
        <Button look="secondary" icon={RefreshCw} onClick={onRefresh}>{SYSTEM_REFRESH_LABEL}</Button>
      </div>
      <StatusRows view={view} />
      <SettingsList view={view} />
    </div>
  );
}

export function SystemPage({ reply, loading, error, onRetry }: {
  reply: SystemReply | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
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
      <ReadyContent view={state.view} onRefresh={onRetry} />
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
