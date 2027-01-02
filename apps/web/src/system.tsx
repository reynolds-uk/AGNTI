// System: how AGNTI is doing, the AIs, the accounts it reads, the owner's notes as a whole, and the settings.
import { useEffect, useState } from "react";
import { CloudOff, RefreshCw } from "lucide-react";
import { AccountsScreen } from "./accounts.tsx";
import { pushAddress } from "./address.ts";
import { AisScreen } from "./ais.tsx";
import { Diagnostics } from "./diagnostics.tsx";
import { SYSTEM_SECTION_TITLES, settingFromAddress, systemHub, systemSection, systemSectionHref, systemWorkersLine } from "./system-hub-model.ts";
import type { SystemSection } from "./system-hub-model.ts";
import { SystemBack, SystemNav, SystemPages, SystemSectionView } from "./system-hub.tsx";
import { pageVisible, useSystem } from "./system-hooks.ts";
import { SYSTEM_NO_WORKERS, SYSTEM_REFRESH_LABEL, SYSTEM_WORKERS_DOCS_HREF, SYSTEM_WORKERS_DOCS_LABEL, systemAnnouncement, systemSurface, systemView } from "./system-model.ts";
import type { StatusTone, SystemReply, SystemView, SystemWorkerView } from "./system-model.ts";
import { NotesScreen } from "./system-notes.tsx";
import { SystemParts } from "./system-parts.tsx";
import { CHECKED_TICK_MS, checkedWords } from "./system-pulse-model.ts";
import { SystemRequests } from "./system-requests.tsx";
import type { SettingPreview } from "./system-settings.tsx";
import { SettingsScreen } from "./settings-page.tsx";
import { Button, Empty, ErrorState, Page, SkeletonRows, cx, useDesk, useOnline } from "./ui.tsx";
import { useShownLoading } from "./use-shown-loading.ts";

export type { SystemLoad } from "./system-hooks.ts";
export { useSystem } from "./system-hooks.ts";
export type { SettingPreview };

const TONE_DOT: Record<StatusTone, string> = { good: "bg-ok-dot", attention: "bg-attention", off: "bg-text-tertiary", unknown: "bg-text-disabled" };
const TONE_WORDS: Record<StatusTone, string> = { good: "Good", attention: "Needs attention", off: "Off", unknown: "Not known" };

interface DotRow { key: string; label: string; value: string; detail?: string; tone: StatusTone }
function DotRows({ rows }: { rows: readonly DotRow[] }) {
  return (
    <ul className="min-w-0">
      {rows.map((row) => (
        <li key={row.key} className="flex items-start gap-3 border-t border-border py-3 first:border-t-0">
          <span aria-hidden className={cx("mt-2 size-2 shrink-0 rounded-pill", TONE_DOT[row.tone])} />
          <span className="sr-only">{TONE_WORDS[row.tone]}</span>
          <div className="min-w-0 flex-1">
            <span className="block break-words text-sm text-text-secondary">{row.label}</span>
            <span className="block break-words text-md text-text">{row.value}</span>
            {row.detail !== undefined && <span className="block break-words text-sm text-text-tertiary">{row.detail}</span>}
          </div>
        </li>
      ))}
    </ul>
  );
}

function CheckedLine({ lastCheckedAt }: { lastCheckedAt: number | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (lastCheckedAt === null) return;
    setNow(Date.now());
    const timer = window.setInterval(() => { if (pageVisible()) setNow(Date.now()); }, CHECKED_TICK_MS);
    const back = (): void => { if (pageVisible()) setNow(Date.now()); };
    document.addEventListener("visibilitychange", back);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", back); };
  }, [lastCheckedAt]);
  return lastCheckedAt === null ? null : <p className="break-words text-sm text-text-tertiary">{checkedWords(lastCheckedAt, now)}</p>;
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
      ) : <DotRows rows={workers.map((w) => ({ key: w.key, label: w.name, value: w.value, tone: w.tone, ...(w.detail === undefined ? {} : { detail: w.detail }) }))} />}
    </section>
  );
}

function Overview({ view, lastCheckedAt, onOpen, onRefresh }: { view: SystemView; lastCheckedAt: number | null; onOpen: (section: SystemSection) => void; onRefresh: () => void }) {
  const hub = systemHub(view);
  return (
    <SystemSectionView>
      <section aria-label="Summary"><p className="break-words text-lg text-text">{hub.sentence}</p></section>
      <SystemPages workers={view.workers.length > 0} attention={attentionOf(view)} onOpen={onOpen} />
      <SystemParts parts={view.parts} running={view.running} help={
        <div className="flex max-w-reading flex-col gap-4 pb-4">
          <DotRows rows={view.rows} />
          <SystemRequests refreshKey={lastCheckedAt} />
          <div className="flex flex-wrap items-center gap-2"><Diagnostics /><Button look="quiet" icon={RefreshCw} onClick={onRefresh}>{SYSTEM_REFRESH_LABEL}</Button><CheckedLine lastCheckedAt={lastCheckedAt} /></div>
          <p className="break-words text-sm text-text-tertiary">What is copied has no secrets in it. Paste it when you ask for help.</p>
        </div>
      } />
    </SystemSectionView>
  );
}
const attentionOf = (view: SystemView): ReadonlySet<SystemSection> => new Set(systemHub(view).needs.flatMap((n) => (n.door === null ? [] : [n.door])));

export function SystemPage({ reply, loading, error, onRetry, previewEdit, lastCheckedAt = null, section, onOpen, settingName, answers = null }: {
  reply: SystemReply | null; loading: boolean; error: string | null; onRetry: () => void; previewEdit?: SettingPreview; lastCheckedAt?: number | null;
  /** The part of System to show. Left out, the page keeps its own place, starting at the overview. */
  section?: SystemSection; onOpen?: (section: SystemSection) => void;
  /** The setting named in the address, to open Settings on. */
  settingName?: string | null; answers?: string | null;
}) {
  const [ownSection, setOwnSection] = useState<SystemSection>("overview");
  const shown = section ?? ownSection, open = onOpen ?? setOwnSection;
  const online = useOnline();
  const shownLoading = useShownLoading(loading);
  const state = systemSurface({ online, reply, loading: loading || shownLoading, error, now: new Date(), answers });
  const live = <p role="status" className="sr-only">{systemAnnouncement(state)}</p>;
  useEffect(() => {
    const heading = document.querySelector<HTMLElement>("main h1");
    if (heading === null) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }, [shown]);

  // These have a reading of their own, so they never wait for the rest of System.
  if (shown === "ais") return <AisScreen />;
  if (shown === "accounts") return <AccountsScreen />;
  if (shown === "notes") return <NotesScreen />;
  if (state.kind === "loading") return <>{live}{shownLoading && <SkeletonRows rows={5} label={state.label} />}</>;
  if (state.kind === "error") return <>{live}<ErrorState title={state.title} reason={state.reason} onRetry={onRetry} /></>;
  if (state.kind === "offline") {
    return (
      <>
        {live}
        <Empty icon={CloudOff} title={state.title}
          action={<Button look="secondary" disabled why={state.why}>{SYSTEM_REFRESH_LABEL}<span className="sr-only">{". "}{state.why}</span></Button>}>
          {state.body}
        </Empty>
      </>
    );
  }
  return (
    <>
      {live}
      {shown === "overview" && <Overview view={state.view} lastCheckedAt={lastCheckedAt} onOpen={open} onRefresh={onRetry} />}
      {shown === "settings" && <SettingsScreen view={state.view} previewEdit={previewEdit} settingName={settingName} onChanged={onRetry} />}
      {shown === "workers" && <WorkersBlock workers={state.view.workers} />}
    </>
  );
}

export function System() {
  const { reply, loading, error, lastCheckedAt, answers, reload } = useSystem();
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
  const desk = useDesk();
  const view = desk && reply !== null ? systemView(reply, new Date(), answers) : null;
  const page = (
    <Page title={pageTitle} wide={section === "ais" ? "full" : false} over={section === "overview" || desk ? undefined : <SystemBack onBack={() => open("overview")} />}>
      <SystemPage reply={reply} loading={loading} error={error} section={section} onOpen={open}
        settingName={settingName} answers={answers} onRetry={() => { void reload(); }} lastCheckedAt={lastCheckedAt} />
    </Page>
  );
  if (!desk) return page;
  return (
    <div className="flex items-start">
      <SystemNav section={section} onOpen={open} attention={view === null ? new Set() : attentionOf(view)} workers={view !== null && view.workers.length > 0} />
      <div className="min-w-0 flex-1">{page}</div>
    </div>
  );
}
