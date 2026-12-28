// The System screen: what AGNTI is using right now and every setting, editable where it lives in the app.
import { useCallback, useEffect, useRef, useState } from "react";
import { CloudOff, RefreshCw } from "lucide-react";
import { getSystem } from "./system-api.ts";
import { pushAddress } from "./address.ts";
import {
  SYSTEM_NO_WORKERS,
  SYSTEM_REFRESH_LABEL,
  SYSTEM_WORKERS_DOCS_HREF,
  SYSTEM_WORKERS_DOCS_LABEL,
  SYSTEM_WORKERS_TITLE,
  systemAnnouncement,
  systemNeedsLook,
  systemSurface,
  systemView,
} from "./system-model.ts";
import type {
  SetupItem,
  SetupState,
  StatusTone,
  SystemReply,
  SystemView,
  SystemWorkerView,
} from "./system-model.ts";
import {
  CHECKED_TICK_MS,
  attentionAbandon,
  attentionDue,
  attentionFinish,
  attentionStart,
  attentionWaitMs,
  changedRows,
  checkedWords,
  initialAttention,
  initialPulse,
  pulseClosed,
  pulseFinish,
  pulseStart,
  pulseVisible,
  pulseWaitMs,
} from "./system-pulse-model.ts";
import type { AttentionState, PulseState } from "./system-pulse-model.ts";
import {
  Button,
  Empty,
  ErrorState,
  Page,
  SectionHeader,
  SkeletonRows,
  cx,
  useOnline,
} from "./ui.tsx";
import { SettingsList } from "./system-settings.tsx";
import type { SettingPreview } from "./system-settings.tsx";

export type { SettingPreview };
import { NoticeTest } from "./notice-test.tsx";
import { Diagnostics } from "./diagnostics.tsx";
import { SystemParts } from "./system-parts.tsx";
import { SystemHubView, SystemSectionView } from "./system-hub.tsx";
import { SystemRequests } from "./system-requests.tsx";
import { systemHub, systemSection, systemSectionHref } from "./system-hub-model.ts";
import type { SystemSection } from "./system-hub-model.ts";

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
  lastCheckedAt: number | null;
  changedKeys: string[];
  reload: () => Promise<void>;
}

function pageVisible(): boolean {
  return typeof document === "undefined" || document.visibilityState !== "hidden";
}

function loadError(cause: unknown): string {
  return cause instanceof Error && cause.message ? cause.message : ERROR_FALLBACK;
}

export function useSystem(): SystemLoad {
  const [reply, setReply] = useState<SystemReply | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(null);
  const [changedKeys, setChangedKeys] = useState<string[]>([]);
  const pulse = useRef<PulseState>(initialPulse(true, pageVisible()));
  const previousRows = useRef<SystemView["rows"] | null>(null);
  const mounted = useRef(true);
  const timer = useRef<number | undefined>(undefined);
  const readRef = useRef<(initial: boolean, force?: boolean) => Promise<void>>(async () => {});

  const clearTimer = useCallback(() => {
    if (timer.current !== undefined) {
      window.clearTimeout(timer.current);
      timer.current = undefined;
    }
  }, []);

  const schedule = useCallback(() => {
    clearTimer();
    if (!mounted.current) return;
    const wait = pulseWaitMs(pulse.current, Date.now());
    if (wait === null) return;
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      void readRef.current(false);
    }, wait);
  }, [clearTimer]);

  const read = useCallback(async (initial: boolean, force = false) => {
    if (!mounted.current || !pageVisible()) return;
    const nowStart = Date.now();
    let started: PulseState | null;
    if (force) {
      if (pulse.current.inFlight || !pulse.current.open || !pulse.current.visible) return;
      started = { ...pulse.current, inFlight: true };
    } else {
      started = pulseStart(pulse.current, nowStart);
    }
    if (started === null) return;
    pulse.current = started;
    clearTimer();
    if (initial) {
      setLoading(true);
      setError(null);
      setReply(null);
      setChangedKeys([]);
    }
    try {
      const next = await getSystem();
      if (!mounted.current) return;
      const now = Date.now();
      const rows = systemView(next, new Date(now)).rows;
      const changed = changedRows(previousRows.current, rows);
      previousRows.current = rows;
      pulse.current = pulseFinish(pulse.current, now, true);
      setReply(next);
      setError(null);
      setLoading(false);
      setLastCheckedAt(pulse.current.lastCheckedAt);
      setChangedKeys(changed);
    } catch (cause) {
      if (!mounted.current) return;
      pulse.current = pulseFinish(pulse.current, Date.now(), false);
      setError(loadError(cause));
      setLoading(false);
    } finally {
      if (mounted.current) schedule();
    }
  }, [clearTimer, schedule]);

  readRef.current = read;

  useEffect(() => {
    mounted.current = true;
    pulse.current = initialPulse(true, pageVisible());
    previousRows.current = null;
    if (pageVisible()) void read(true);
    const onVisibility = () => {
      const visible = pageVisible();
      pulse.current = pulseVisible(pulse.current, visible);
      if (!visible) clearTimer();
      else schedule();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      mounted.current = false;
      pulse.current = pulseClosed(pulse.current);
      clearTimer();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [clearTimer, read, schedule]);

  const reload = useCallback(async () => {
    await read(true, true);
  }, [read]);

  return { reply, loading, error, lastCheckedAt, changedKeys, reload };
}

/** Whether the status has a known problem, read at most once a minute and never blocking a screen. */
export function useAccountAttention(active: boolean): boolean {
  const [problem, setProblem] = useState(false);
  const state = useRef<AttentionState>(initialAttention());

  useEffect(() => {
    if (!active) return;
    let live = true;
    let timer: number | undefined;
    const clear = () => {
      if (timer !== undefined) {
        window.clearTimeout(timer);
        timer = undefined;
      }
    };
    const schedule = () => {
      clear();
      if (!live || !pageVisible()) return;
      const wait = attentionWaitMs(state.current, Date.now());
      if (wait === null) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        void read();
      }, wait);
    };
    const read = async () => {
      if (!live || !pageVisible() || !attentionDue(state.current, Date.now())) return;
      state.current = attentionStart(state.current, Date.now());
      try {
        const next = await getSystem();
        if (!live) return;
        const problemNow = systemNeedsLook(systemView(next, new Date()).rows);
        state.current = attentionFinish(state.current, Date.now(), problemNow, true);
        setProblem(problemNow);
      } catch {
        if (!live) return;
        state.current = attentionFinish(state.current, Date.now(), false, false);
      }
      schedule();
    };
    const onVisibility = () => {
      if (!pageVisible()) clear();
      else schedule();
    };
    document.addEventListener("visibilitychange", onVisibility);
    schedule();
    return () => {
      live = false;
      clear();
      state.current = attentionAbandon(state.current);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [active]);

  return problem;
}

function StatusRows({ view, changedKeys }: {
  view: SystemView;
  changedKeys?: readonly string[];
}) {
  const changed = new Set(changedKeys ?? []);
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
            <div className="min-w-0 flex-1">
              <span className="block text-sm text-text-secondary">{row.label}</span>
              <span className="block break-words text-md text-text">{row.value}</span>
              {row.detail !== undefined && (
                <span className="block break-words text-sm text-text-tertiary">{row.detail}</span>
              )}
              {row.key === "notices" && <NoticeTest />}
              {changed.has(row.key) && (
                <span className="block text-sm text-text-tertiary">Changed since the last check</span>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function CheckedLine({ lastCheckedAt }: { lastCheckedAt: number | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (lastCheckedAt === null) return;
    let timer: number | undefined;
    const stop = () => {
      if (timer !== undefined) {
        window.clearInterval(timer);
        timer = undefined;
      }
    };
    const start = () => {
      stop();
      setNow(Date.now());
      if (!pageVisible()) return;
      timer = window.setInterval(() => {
        if (pageVisible()) setNow(Date.now());
      }, CHECKED_TICK_MS);
    };
    start();
    const onVisibility = () => {
      if (pageVisible()) start();
      else stop();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [lastCheckedAt]);
  if (lastCheckedAt === null) return null;
  return <p className="break-words text-sm text-text-tertiary">{checkedWords(lastCheckedAt, now)}</p>;
}

function SummaryBlock({ sentence, lastCheckedAt, onRefresh }: {
  sentence: string;
  lastCheckedAt: number | null;
  onRefresh: () => void;
}) {
  return (
    <section aria-label="Summary" className="flex flex-col gap-2">
      <p className="break-words text-xl font-medium text-text">{sentence}</p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <CheckedLine lastCheckedAt={lastCheckedAt} />
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <Diagnostics />
          <Button look="secondary" icon={RefreshCw} onClick={onRefresh}>
            {SYSTEM_REFRESH_LABEL}
          </Button>
        </span>
      </div>
    </section>
  );
}

const SETUP_DOT: Record<SetupState, string> = {
  done: "bg-ok-dot",
  todo: "bg-attention",
  unknown: "bg-text-disabled",
};

function SetupChecklist({ items }: { items: readonly SetupItem[] }) {
  return (
    <section className="flex flex-col">
      <SectionHeader title="Set-up checklist" />
      <ul className="overflow-hidden rounded-card border border-border bg-surface">
        {items.map((item) => (
          <li key={item.key}
            className="flex items-start gap-3 border-t border-border px-4 py-3 first:border-t-0">
            <span aria-hidden
              className={cx("mt-2 size-2 shrink-0 rounded-pill", SETUP_DOT[item.state])} />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="break-words text-md text-text">{item.title}</span>
                <span className="break-words text-sm text-text-secondary">{item.stateWords}</span>
              </span>
              <span className="block break-words text-sm text-text-secondary">{item.nextStep}</span>
              <a href={item.docsHref}
                className="mt-1 inline-flex min-h-tap items-center text-sm font-medium text-link underline underline-offset-2 transition-colors duration-fast ease-out hover:text-text active:text-text-secondary focus-visible:-outline-offset-2">
                {item.docsLabel}
              </a>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function WorkersBlock({ workers }: { workers: readonly SystemWorkerView[] }) {
  return (
    <section className="flex flex-col">
      <SectionHeader
        title={SYSTEM_WORKERS_TITLE}
        count={workers.length > 0 ? workers.length : undefined}
      />
      {workers.length === 0 ? (
        <div className="rounded-card border border-border bg-surface px-4 py-3">
          <p className="text-md text-text-secondary">{SYSTEM_NO_WORKERS}</p>
          <a href={SYSTEM_WORKERS_DOCS_HREF}
            className="mt-1 inline-flex min-h-tap items-center text-sm font-medium text-link underline underline-offset-2 transition-colors duration-fast ease-out hover:text-text active:text-text-secondary focus-visible:-outline-offset-2">
            {SYSTEM_WORKERS_DOCS_LABEL}
          </a>
        </div>
      ) : (
        <ul className="overflow-hidden rounded-card border border-border bg-surface">
          {workers.map((worker) => (
            <li key={worker.key}
              className="flex items-start gap-3 border-t border-border px-4 py-3 first:border-t-0">
              <span aria-hidden
                className={cx("mt-2 size-2 shrink-0 rounded-pill", TONE_DOT[worker.tone])} />
              <span className="sr-only">{TONE_WORDS[worker.tone]}</span>
              <span className="min-w-0 flex-1">
                <span className="block break-words text-sm text-text-secondary">{worker.name}</span>
                <span className="block break-words text-md text-text">{worker.value}</span>
                {worker.detail !== undefined && (
                  <span className="block break-words text-sm text-text-tertiary">{worker.detail}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ReadyContent({ view, section, onOpen, onRefresh, previewEdit, lastCheckedAt, changedKeys }: {
  view: SystemView;
  section: SystemSection;
  onOpen: (section: SystemSection) => void;
  onRefresh: () => void;
  previewEdit?: SettingPreview;
  lastCheckedAt: number | null;
  changedKeys: readonly string[];
}) {
  if (section === "overview") {
    const hub = systemHub(view);
    return (
      <SystemHubView hub={hub} onOpen={onOpen}
        header={<SummaryBlock sentence={hub.sentence} lastCheckedAt={lastCheckedAt} onRefresh={onRefresh} />} />
    );
  }
  return (
    <SystemSectionView onBack={() => onOpen("overview")}>
      {section === "setup" && <SetupChecklist items={view.checklist} />}
      {section === "settings" && <SettingsList view={view} previewEdit={previewEdit} />}
      {section === "health" && (
        <>
          <StatusRows view={view} changedKeys={changedKeys} />
          <SystemRequests refreshKey={lastCheckedAt} />
        </>
      )}
      {section === "workers" && <WorkersBlock workers={view.workers} />}
      {section === "parts" && <SystemParts parts={view.parts} />}
    </SystemSectionView>
  );
}

export function SystemPage({
  reply, loading, error, onRetry, previewEdit, lastCheckedAt = null, changedKeys = [], section, onOpen,
}: {
  reply: SystemReply | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  previewEdit?: SettingPreview;
  lastCheckedAt?: number | null;
  changedKeys?: readonly string[];
  /** The part of System to show. Left out, the page keeps its own place, starting at the overview. */
  section?: SystemSection;
  onOpen?: (section: SystemSection) => void;
}) {
  const [ownSection, setOwnSection] = useState<SystemSection>("overview");
  const shown = section ?? ownSection;
  const open = onOpen ?? setOwnSection;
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
      <ReadyContent view={state.view} section={shown} onOpen={open} onRefresh={onRetry}
        previewEdit={previewEdit} lastCheckedAt={lastCheckedAt} changedKeys={changedKeys} />
    </>
  );
}

export function System() {
  const { reply, loading, error, lastCheckedAt, changedKeys, reload } = useSystem();
  const [section, setSection] = useState<SystemSection>(() => systemSection(window.location.search));
  useEffect(() => {
    const onPop = () => setSection(systemSection(window.location.search));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const open = (next: SystemSection) => {
    pushAddress(systemSectionHref(next));
    setSection(next);
    window.scrollTo(0, 0);
  };
  return (
    <Page title="System">
      <SystemPage reply={reply} loading={loading} error={error} section={section} onOpen={open}
        onRetry={() => { void reload(); }} lastCheckedAt={lastCheckedAt} changedKeys={changedKeys} />
    </Page>
  );
}
