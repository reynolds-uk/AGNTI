// The System screen: what AGNTI is using right now and every setting, editable where it lives in the app.
import { useEffect, useRef, useState } from "react";
import { CloudOff, RefreshCw } from "lucide-react";
import { pushAddress } from "./address.ts";
import {
  SYSTEM_NO_WORKERS,
  SYSTEM_REFRESH_LABEL,
  SYSTEM_WORKERS_DOCS_HREF,
  SYSTEM_WORKERS_DOCS_LABEL,
  systemAnnouncement,
  systemSurface,
} from "./system-model.ts";
import type {
  FirstDayFacts,
  SetupItem,
  SetupState,
  StatusTone,
  SystemReply,
  SystemView,
  SystemWorkerView,
} from "./system-model.ts";
import { CHECKED_TICK_MS, checkedWords } from "./system-pulse-model.ts";
import { pageVisible, useSystem } from "./system-hooks.ts";
import { useShownLoading } from "./use-shown-loading.ts";

export type { SystemLoad } from "./system-hooks.ts";
export { useAccountAttention, useSystem } from "./system-hooks.ts";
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
import { useCopyButton } from "./copy.ts";
import {
  RECORD_OUT_COMMAND,
  RECORD_OUT_CONFIDENTIAL,
  RECORD_OUT_DOCS_HREF,
  RECORD_OUT_DOCS_LABEL,
  RECORD_OUT_LEAD,
  RECORD_OUT_TITLE,
} from "./record-out-model.ts";

export type { SettingPreview };
import { NoticeTest } from "./notice-test.tsx";
import { Diagnostics } from "./diagnostics.tsx";
import { SystemParts } from "./system-parts.tsx";
import { SystemBack, SystemHubView, SystemSectionView } from "./system-hub.tsx";
import { SystemRequests } from "./system-requests.tsx";
import { AisScreen } from "./ais.tsx";
import { CalendarsScreen } from "./calendars.tsx";
import { MailboxesScreen } from "./mailboxes.tsx";
import { SystemApps, useSystemAppsStatus } from "./system-apps.tsx";
import type { SystemAppsLoad } from "./system-apps.tsx";
import {
  SYSTEM_SECTION_TITLES,
  settingFromAddress,
  systemHub,
  systemSection,
  systemSectionHref,
  systemWorkersLine,
} from "./system-hub-model.ts";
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

function StatusRows({ view, changedKeys }: {
  view: SystemView;
  changedKeys?: readonly string[];
}) {
  const changed = new Set(changedKeys ?? []);
  return (
    <section className="flex flex-col">
      <ul className="min-w-0">
        {/* Jobs on a second computer are said here only where there is one. */}
        {view.rows.filter((row) => row.key !== "workshop" || row.tone !== "off").map((row) => (
          <li key={row.key}
            className="flex items-start gap-3 border-t border-border py-3 first:border-t-0">
            <span aria-hidden
              className={cx("mt-2 size-2 shrink-0 rounded-pill", TONE_DOT[row.tone])} />
            <span className="sr-only">{TONE_WORDS[row.tone]}</span>
            <div className="min-w-0 flex-1">
              <span className="block text-sm text-text-secondary">{row.label}</span>
              <span className="block break-words text-md text-text">{row.value}</span>
              {row.detail !== undefined && (
                <span className="block break-words text-sm text-text-tertiary">{row.detail}</span>
              )}
              {row.key === "notices" && <NoticeTest setUp={row.tone !== "off"} />}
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
      <p className="break-words text-lg text-text">{sentence}</p>
      <div className="flex flex-wrap items-center gap-1">
        <CheckedLine lastCheckedAt={lastCheckedAt} />
        <span className="flex flex-wrap items-center gap-2">
          <Button look="quiet" icon={RefreshCw} onClick={onRefresh}>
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
      <ul className="min-w-0">
        {items.map((item) => (
          <li key={item.key}
            className="flex items-start gap-3 border-t border-border py-3 first:border-t-0">
            <span aria-hidden
              className={cx("mt-2 size-2 shrink-0 rounded-pill", SETUP_DOT[item.state])} />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="break-words text-md text-text">{item.title}</span>
                <span className="break-words text-sm text-text-secondary">{item.stateWords}</span>
              </span>
              {!item.done && (
                <span className="block break-words text-sm text-text-secondary">{item.nextStep}</span>
              )}
              <a href={item.docsHref} target="_blank" rel="noreferrer"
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

function RecordOutCopy({ text }: { text: string }) {
  const { label, announcement, copy } = useCopyButton();
  return (
    <>
      <Button look="quiet" onClick={() => void copy(text)}>{label}</Button>
      <span role="status" className="sr-only">{announcement}</span>
    </>
  );
}

function RecordOutBlock() {
  return (
    <section className="flex min-w-0 flex-col">
      <SectionHeader title={RECORD_OUT_TITLE} />
      <div className="flex min-w-0 flex-col gap-2">
        <p className="break-words text-md text-text-secondary">{RECORD_OUT_LEAD}</p>
        <div className="flex min-w-0 items-center gap-2 rounded-card bg-field py-2 pl-4 pr-2">
          <code className="min-w-0 flex-1 break-all font-mono text-sm text-text">{RECORD_OUT_COMMAND}</code>
          <RecordOutCopy text={RECORD_OUT_COMMAND} />
        </div>
        <p className="break-words text-sm text-text-secondary">{RECORD_OUT_CONFIDENTIAL}</p>
        <a href={RECORD_OUT_DOCS_HREF} target="_blank" rel="noreferrer"
          className="inline-flex min-h-tap items-center self-start text-sm font-medium text-link underline underline-offset-2 transition-colors duration-fast ease-out hover:text-text active:text-text-secondary focus-visible:-outline-offset-2">
          {RECORD_OUT_DOCS_LABEL}
        </a>
      </div>
    </section>
  );
}

function WorkersBlock({ workers }: { workers: readonly SystemWorkerView[] }) {
  return (
    <section className="flex flex-col">
      <p className="mb-3 break-words text-sm text-text-secondary">{systemWorkersLine(workers)}</p>
      {workers.length === 0 ? (
        <div>
          <p className="text-md text-text-secondary">{SYSTEM_NO_WORKERS}</p>
          <a href={SYSTEM_WORKERS_DOCS_HREF} target="_blank" rel="noreferrer"
            className="mt-1 inline-flex min-h-tap items-center text-sm font-medium text-link underline underline-offset-2 transition-colors duration-fast ease-out hover:text-text active:text-text-secondary focus-visible:-outline-offset-2">
            {SYSTEM_WORKERS_DOCS_LABEL}
          </a>
        </div>
      ) : (
        <ul className="min-w-0">
          {workers.map((worker) => (
            <li key={worker.key}
              className="flex items-start gap-3 border-t border-border py-3 first:border-t-0">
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

function ReadyContent({ view, section, onOpen, onRefresh, previewEdit, lastCheckedAt, changedKeys, settingName, apps }: {
  view: SystemView;
  section: SystemSection;
  onOpen: (section: SystemSection) => void;
  onRefresh: () => void;
  previewEdit?: SettingPreview;
  lastCheckedAt: number | null;
  changedKeys: readonly string[];
  settingName?: string | null;
  apps: SystemAppsLoad;
}) {
  if (section === "overview") {
    const hub = systemHub(view, apps.view);
    return (
      <SystemHubView hub={hub} onOpen={onOpen}
        header={<SummaryBlock sentence={hub.sentence} lastCheckedAt={lastCheckedAt} onRefresh={onRefresh} />} />
    );
  }
  return (
    <SystemSectionView>
      {section === "setup" && <SetupChecklist items={view.checklist} />}
      {section === "settings" && (
        <SettingsList view={view} previewEdit={previewEdit} settingName={settingName} />
      )}
      {section === "health" && (
        <>
          <StatusRows view={view} changedKeys={changedKeys} />
          <SystemRequests refreshKey={lastCheckedAt} />
          <section aria-label="Diagnostics" className="flex flex-col items-start gap-2">
            <p className="break-words text-sm text-text-tertiary">
              A summary with no secrets, to paste when asking for help.
            </p>
            <Diagnostics />
          </section>
          <RecordOutBlock />
        </>
      )}
      {section === "workers" && <WorkersBlock workers={view.workers} />}
      {section === "parts" && <SystemParts parts={view.parts} />}
      {section === "apps" && (
        <SystemApps view={apps.view} lastGood={apps.lastGood} lastGoodAt={apps.lastGoodAt}
          loading={apps.loading} error={apps.error} onRetry={apps.reload} />
      )}
    </SystemSectionView>
  );
}

export function SystemPage({
  reply, loading, error, onRetry, previewEdit, lastCheckedAt = null, changedKeys = [], section, onOpen, settingName, firstDayFacts = null, answers = null,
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
  /** The setting named in the address, to open Settings on. */
  settingName?: string | null;
  firstDayFacts?: FirstDayFacts | null;
  answers?: string | null;
}) {
  const [ownSection, setOwnSection] = useState<SystemSection>("overview");
  const shown = section ?? ownSection;
  const open = onOpen ?? setOwnSection;
  const online = useOnline();
  const shownLoading = useShownLoading(loading);
  const apps = useSystemAppsStatus(lastCheckedAt);
  const state = systemSurface({ online, reply, loading: loading || shownLoading, error, now: new Date(), firstDayFacts, answers });
  const live = <p role="status" className="sr-only">{systemAnnouncement(state)}</p>;
  const previousSection = useRef<SystemSection | null>(null);
  useEffect(() => {
    const main = document.querySelector<HTMLElement>("main");
    const heading = main?.querySelector<HTMLElement>("h1");
    const before = previousSection.current;
    previousSection.current = shown;
    if (!main || !heading) return;
    if (shown === "overview" && before !== null && before !== "overview") {
      const title = SYSTEM_SECTION_TITLES[before];
      const door = Array.from(main.querySelectorAll<HTMLButtonElement>("button"))
        .find((button) => (button.textContent ?? "").trim().startsWith(title));
      if (door) {
        door.focus({ preventScroll: true });
        return;
      }
    }
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }, [shown]);

  // The AIs, the calendars and the mail have a reading of their own, so they never wait for the rest of System.
  if (shown === "ais") return <AisScreen />;
  if (shown === "calendars") return <CalendarsScreen />;
  if (shown === "mail") return <MailboxesScreen />;
  if (state.kind === "loading") {
    return (
      <>
        {live}
        {shownLoading && <SkeletonRows rows={5} label={state.label} />}
      </>
    );
  }
  if (state.kind === "error") {
    return <>{live}<ErrorState title={state.title} reason={state.reason} onRetry={onRetry} /></>;
  }
  if (state.kind === "offline") {
    if (shown === "apps") {
      return (
        <>
          {live}
          <SystemSectionView>
            <SystemApps view={apps.view} lastGood={apps.lastGood} lastGoodAt={apps.lastGoodAt}
              loading={apps.loading} error={apps.error} onRetry={apps.reload} />
          </SystemSectionView>
        </>
      );
    }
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
        previewEdit={previewEdit} lastCheckedAt={lastCheckedAt} changedKeys={changedKeys}
        settingName={settingName} apps={apps} />
    </>
  );
}

export function System() {
  const { reply, loading, error, lastCheckedAt, changedKeys, firstDayFacts, answers, reload } = useSystem();
  const [section, setSection] = useState<SystemSection>(() => systemSection(window.location.search));
  const [settingName, setSettingName] = useState<string | null>(() => settingFromAddress(window.location.search));
  useEffect(() => {
    const onPop = () => {
      setSection(systemSection(window.location.search));
      setSettingName(settingFromAddress(window.location.search));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const pageTitle = SYSTEM_SECTION_TITLES[section];
  useEffect(() => {
    document.title = SYSTEM_SECTION_TITLES[section];
    return () => {
      document.title = "AGNTI";
    };
  }, [section]);
  const open = (next: SystemSection) => {
    pushAddress(systemSectionHref(next));
    setSection(next);
    setSettingName(null);
    window.scrollTo(0, 0);
  };
  return (
    <Page title={pageTitle} over={section === "overview" ? undefined : <SystemBack onBack={() => open("overview")} />}>
      <SystemPage reply={reply} loading={loading} error={error} section={section} onOpen={open}
        settingName={settingName} firstDayFacts={firstDayFacts} answers={answers}
        onRetry={() => { void reload(); }} lastCheckedAt={lastCheckedAt} changedKeys={changedKeys} />
    </Page>
  );
}
