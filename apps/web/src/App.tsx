// The shell (DS1 B7 to B10): a tab bar on a phone, a side bar at 1024 px and wider, a top bar on both.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { Sun, MessageSquare, FolderOpen, Briefcase, Search, Plus, User, LogOut, Monitor, Moon, ChevronRight, CloudOff, Settings } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { api } from "./api.ts";
import { pushAddress, replaceAddress } from "./address.ts";
import type { Item } from "./api.ts";
import { SignIn } from "./screens/SignIn.tsx";
import { Today } from "./screens/Today.tsx";
import { Chat } from "./screens/Chat.tsx";
import { Projects } from "./screens/Projects.tsx";
import { ProjectPage } from "./project-page.tsx";
import { projectPageAddress, readProjectPageId } from "./project-page-model.ts";
import { Work } from "./screens/Work.tsx";
import { SearchPanel } from "./screens/Search.tsx";
import { readItemId } from "./item-reader-model.ts";
import { applyChoice, followSystem, readChoice } from "./theme.ts";
import type { ThemeChoice } from "./theme.ts";
import { Button, IconButton, ListGroup, ListRow, Segmented, SkeletonRows, Empty, ErrorState, Page, fieldBase, useShowSkeleton, cx, useDesk } from "./ui.tsx";
import { Sheet, Toast } from "./overlays.tsx";
import type { ToastMessage } from "./overlays.tsx";
import { chatStore } from "./chat-store.ts";
import type { Said } from "./chat-store.ts";
import { shareCheck, shareState, shareWordsFromSearch } from "./share-model.ts";
import type { ShareState } from "./share-model.ts";
import { InstallHintSheet, useInstallHint } from "./install-hint.tsx";
import type { InstallHintControl } from "./install-hint.tsx";
import {
  initialOnline,
  onBrowserOffline,
  onBrowserOnline,
  onCallFailed,
  onCallSucceeded,
  onlineDeadline,
  onlinePhase,
  settleOnline,
} from "./online-model.ts";
import { FRAME_COUNTS_REFRESH_MS, frameCounts, frameMap, frameModel, accountSheetRows } from "./frame-model.ts";
import { galleryFrameStartPath } from "./gallery-frame-name.ts";
import type { AccountRowId, FrameAccountRow, FrameConnection, FrameDestination, FrameLayout, FrameNavItem, FrameTabCounts, Tab } from "./frame-model.ts";
import { getToday } from "./today-api.ts";
import { actionFor, isTypingTarget, matchShortcut } from "./keys.ts";
import { ShortcutsSheet } from "./shortcuts-sheet.tsx";
import type { PaletteAction } from "./palette-model.ts";
import { searchStore } from "./search-model.ts";
import { NewJobSheet } from "./new-job.tsx";
import type { NewJobBody } from "./new-job-model.ts";
import { CaptureSheet } from "./capture.tsx";
import { startJob } from "./work-api.ts";
import { deviceWords, passkeyTitle } from "./device-words.ts";
import { BeingBuiltSheet, useFactory } from "./factory.tsx";
import { factoryEntryLine } from "./factory-model.ts";
import { getAbout } from "./about-api.ts";
import { aboutLine } from "./about-model.ts";
import type { AboutReply } from "./about-model.ts";
import {
  Gallery,
  ItemReader,
  ModelRules,
  NoticeTest,
  Palette,
  PasskeySetupSheet,
  SchedulesSection,
  ShellLoading,
  System,
  Workers,
  closeItem,
  useAccountAttention,
} from "./lazy.tsx";
import { FACTORY_PATH, NOT_FOUND_ACTION_LABEL, NOT_FOUND_BODY, NOT_FOUND_TITLE, routeFromPath, routeTab } from "./route-model.ts";
import { parseWorkFocus } from "./work-focus-model.ts";
import type { WorkFocus } from "./work-focus-model.ts";
import { ScreenGuard } from "./screen-guard.tsx";

export type { Tab } from "./frame-model.ts";
export { routeFromPath };

const TAB_ICONS: { id: Tab; icon: LucideIcon }[] = [
  { id: "today", icon: Sun },
  { id: "chat", icon: MessageSquare },
  { id: "projects", icon: FolderOpen },
  { id: "work", icon: Briefcase },
];

const tabIcon = (tab: Tab): LucideIcon => TAB_ICONS.find((item) => item.id === tab)?.icon ?? Sun;

function NavBadge({ badge, className }: { badge: string; className?: string }) {
  return (
    <span aria-hidden
      className={cx(
        "pointer-events-none inline-flex h-4 min-w-4 items-center justify-center rounded-pill bg-attention-bg px-1 font-mono tabular text-xs text-attention",
        className,
      )}>
      {badge}
    </span>
  );
}

/** The phone tab bar, shared by the app and the gallery. */
export function FrameTabs({ items, onGo, typing = false, inline = false }: {
  items: readonly FrameNavItem[];
  onGo: (tab: Tab) => void;
  typing?: boolean;
  inline?: boolean;
}) {
  return (
    <nav aria-label="Main" className={cx(
      inline
        ? "relative order-last border-t border-border bg-canvas"
        : "tab-bar fixed inset-x-0 bottom-0 z-10 border-t border-border bg-canvas/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-lg backdrop-saturate-[1.8] lg:hidden",
      "transition-transform duration-base ease-out", !inline && typing && "translate-y-full")}>
      <ul className="mx-auto flex h-tab-bar max-w-reading gap-2 px-2">
        {items.map((item) => {
          const Icon = tabIcon(item.tab);
          return (
            <li key={item.tab} className="min-w-0 flex-1">
              <button type="button" onClick={() => onGo(item.tab)} aria-current={item.ariaCurrent ?? undefined}
                aria-label={item.ariaLabel}
                className={cx("relative flex h-full min-h-tap w-full flex-col items-center justify-center gap-1 rounded-control text-xs transition-colors duration-fast ease-out active:bg-surface-selected",
                  item.current ? "text-text" : "text-text-tertiary active:text-text-secondary")}>
                {item.current && <span aria-hidden className="absolute top-0 h-0.5 w-4 rounded-pill bg-accent" />}
                <span className="relative inline-flex shrink-0">
                  <Icon aria-hidden className="size-5" strokeWidth={item.current ? 2 : 1.75} />
                  {item.badge !== null && <NavBadge badge={item.badge} className="absolute -right-1 -top-1" />}
                </span>
                <span>{item.label}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** The side navigation list, shared by the app and the gallery. */
export function FrameSideNav({ items, onGo, quiet = [], onQuiet }: {
  items: readonly FrameNavItem[];
  onGo: (tab: Tab) => void;
  quiet?: readonly FrameDestination[];
  onQuiet?: (id: FrameDestination["id"]) => void;
}) {
  return (
    <nav aria-label="Main">
      <ul className="flex flex-col gap-2 px-2">
        {items.map((item) => {
          const Icon = tabIcon(item.tab);
          return (
            <li key={item.tab}>
              <button type="button" onClick={() => onGo(item.tab)} aria-current={item.ariaCurrent ?? undefined}
                aria-label={item.ariaLabel} title={`${item.label} (${item.shortcutHint})`}
                className={cx("btn relative flex h-9 min-h-tap w-full items-center gap-2 rounded-control px-3 text-sm font-medium transition-colors duration-fast ease-out lg:min-h-0",
                  "justify-center xl:justify-start",
                  item.current ? "bg-surface-selected text-text" : "text-text-secondary hover:bg-surface-hover hover:text-text active:bg-surface-selected")}>
                <span className="relative inline-flex shrink-0">
                  <Icon aria-hidden className="size-4" strokeWidth={item.current ? 2 : 1.75} />
                  {item.badge !== null && <NavBadge badge={item.badge} className="absolute -right-1 -top-1" />}
                </span>
                <span className="sr-only min-w-0 break-words xl:not-sr-only">{item.label}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {quiet.length > 0 && (
        <ul aria-label="More" className="mt-2 flex flex-col gap-2 border-t border-border px-2 pt-2">
          {quiet.map((item) => {
            const Icon = item.id === "search" ? Search : Settings;
            return (
              <li key={item.id}>
                <button type="button" onClick={() => onQuiet?.(item.id)} title={item.label}
                  className={cx("btn relative flex h-9 min-h-tap w-full items-center gap-2 rounded-control px-3 text-sm font-medium transition-colors duration-fast ease-out lg:min-h-0",
                    "justify-center xl:justify-start",
                    "text-text-secondary hover:bg-surface-hover hover:text-text active:bg-surface-selected")}>
                  <Icon aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
                  <span className="sr-only min-w-0 break-words xl:not-sr-only">{item.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </nav>
  );
}

/** The app frame with both navigation bars, for the gallery. */
export function FramePreview({ counts = null, tab = "work", title, updated = null, layout = "auto", children }: {
  counts?: FrameTabCounts | null;
  tab?: Tab;
  title?: string;
  updated?: string | null;
  layout?: FrameLayout | "auto";
  children?: ReactNode;
}) {
  const frame = frameModel({
    signedIn: true,
    tab,
    phase: "online",
    toast: null,
    share: null,
    galleryAddress: `/${tab}`,
    counts,
    updated,
  });
  if (frame.kind !== "app") return null;
  const stay = () => undefined;
  const phone = layout === "phone";
  const desk = layout === "desk";
  const deskMap = frameMap("desk");
  const quiet = deskMap.groups.find((group) => group.id === "quiet")?.items ?? [];
  const heading = title ?? frame.title;
  return (
    <div className={cx(
      "min-h-dvh bg-canvas text-text",
      desk && "flex",
      phone && "flex flex-col",
      layout === "auto" && "lg:flex",
    )}>
      {!desk && <FrameTabs items={frame.nav} onGo={stay} inline={layout !== "auto"} />}
      {!phone && (
        <aside aria-label="Main" className={cx(
          "shrink-0 flex-col border-r border-border bg-canvas",
          desk
            ? "sticky top-0 flex h-dvh w-side-bar-rail"
            : "sticky top-0 z-10 hidden h-dvh lg:flex lg:w-side-bar-rail xl:w-side-bar",
        )}>
          <div className="flex h-top-bar items-center px-4">
            <span className="text-md font-semibold tracking-wider"><span className="xl:hidden" aria-hidden>A</span><span className="hidden xl:inline">AGNTI</span></span>
          </div>
          <FrameSideNav items={frame.nav} onGo={stay} quiet={quiet} onQuiet={stay} />
          <div className="mt-auto flex flex-col gap-2 p-2 pb-4">
            <div className="flex justify-center xl:block">
              <IconButton side="right" icon={User} label={frame.header.accountLabel} onClick={stay} />
            </div>
          </div>
        </aside>
      )}
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-10 flex min-h-top-bar items-center border-b border-border bg-canvas px-gutter">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg lg:text-sm lg:font-medium">{heading}</h1>
            {frame.header.updated !== null && (
              <p className="truncate text-xs text-text-tertiary">{frame.header.updated}</p>
            )}
          </div>
          <div className="ml-auto flex items-center gap-2">
            <IconButton icon={Plus} label={frame.header.addNote.label} onClick={stay} />
            {phone && (
              <button type="button" aria-label={frame.header.accountLabel} onClick={stay}
                className="relative flex size-tap min-h-tap items-center justify-center rounded-control transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected">
                <span className="flex size-7 items-center justify-center rounded-pill bg-surface-selected text-text-secondary">
                  <User aria-hidden className="size-4" strokeWidth={1.75} />
                </span>
              </button>
            )}
          </div>
        </header>
        {children !== undefined ? children : (
          <main id="main-content" tabIndex={-1} className="px-gutter pb-24 pt-6 lg:pb-10 lg:pt-10">
            <p className="text-md text-text-secondary">The app frame around every screen.</p>
          </main>
        )}
      </div>
    </div>
  );
}

/** The page an address the app does not know shows inside the frame. */
export function NotFoundScreen({ onToday }: { onToday: () => void }) {
  return (
    <Page title={NOT_FOUND_TITLE}>
      <div className="rounded-card border border-border bg-surface p-6">
        <p className="break-words text-md text-text-secondary">{NOT_FOUND_BODY}</p>
        <div className="mt-4">
          <Button onClick={onToday}>{NOT_FOUND_ACTION_LABEL}</Button>
        </div>
      </div>
    </Page>
  );
}

export const FrameNavPreview = FramePreview;

const THEMES = [
  { value: "system" as const, label: "System", icon: Monitor },
  { value: "light" as const, label: "Light", icon: Sun },
  { value: "dark" as const, label: "Dark", icon: Moon },
];

const readShareRoute = (pathname = window.location.pathname): ShareState | null =>
  routeFromPath(pathname).kind === "share"
    ? shareState(shareWordsFromSearch(window.location.search))
    : null;

type SavedNote = { item: Item; undoUntil: string };

function ShareNote({ state, online, offlineWhy, onKept }: {
  state: ShareState;
  online: boolean;
  offlineWhy: string | null;
  onKept: (saved: SavedNote, text: string) => void;
}) {
  const [draft, setDraft] = useState(state.kind === "ready" ? state.text : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (state.kind === "empty") {
    return (
      <Page title="Share to AGNTI">
        <Empty icon={MessageSquare} title={state.title}>{state.body}</Empty>
      </Page>
    );
  }
  if (state.kind === "too-long") {
    return (
      <Page title="Share to AGNTI">
        <ErrorState title={state.title} reason={state.reason} />
      </Page>
    );
  }

  const check = shareCheck(draft);
  const reason = !online
    ? (offlineWhy ?? "You're offline")
    : check.kind === "empty"
      ? "Type what to keep"
      : check.kind === "too-long"
        ? check.reason
        : null;
  const off = reason !== null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const checked = shareCheck(draft);
    if (busy || !online || checked.kind !== "ready") return;
    setBusy(true);
    setError(null);
    try {
      const saved = await api.save(checked.text, "note");
      onKept(saved, checked.text);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <Page title="Share to AGNTI">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="rounded-card border border-border bg-surface p-4">
          <label htmlFor="share-note" className="mb-2 block text-sm font-medium text-text">Note</label>
          <textarea id="share-note" rows={5} value={draft} aria-label="Note" aria-describedby={state.source ? "share-note-source" : undefined}
            onChange={(e) => { setDraft(e.target.value); setError(null); }}
            className={cx(fieldBase, "min-h-tap resize-y py-2")} />
          {state.source && (
            <p id="share-note-source" className="mt-3 break-words text-md text-text-secondary lg:text-sm">
              From <span className="break-all">{state.source}</span>
            </p>
          )}
        </div>
        {error !== null && <p role="alert" className="break-words text-md text-danger lg:text-sm">Couldn't keep the note: {error}</p>}
        <p role="status" className="sr-only">{busy ? "Keeping the note" : ""}</p>
        <div className="flex justify-end">
          <Button type="submit" waiting={busy} disabled={off} why={reason ?? undefined}>Keep</Button>
        </div>
      </form>
    </Page>
  );
}

/** True while a phone's keyboard is likely open: a text field has focus. The tab bar hides then (B7). */
function useTyping(): boolean {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const isField = (t: EventTarget | null) =>
      t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && !["checkbox", "radio", "button"].includes(t.type));
    const on = (e: FocusEvent) => setTyping(isField(e.target));
    const off = () => setTyping(false);
    document.addEventListener("focusin", on);
    document.addEventListener("focusout", off);
    return () => { document.removeEventListener("focusin", on); document.removeEventListener("focusout", off); };
  }, []);
  return typing;
}

/** True once the page has scrolled past `threshold` px: the phone top bar shows its bottom edge then (B9). */
function useScrolled(threshold = 4): boolean {
  const [s, setS] = useState(false);
  useEffect(() => {
    const on = () => setS(window.scrollY > threshold);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, [threshold]);
  return s;
}

function useFrameCounts(active: boolean): FrameTabCounts {
  const [counts, setCounts] = useState<FrameTabCounts>({});
  useEffect(() => {
    if (!active) {
      setCounts({});
      return;
    }
    let live = true;
    let inFlight = false;
    const read = () => {
      if (inFlight) return;
      inFlight = true;
      void getToday()
        .then((today) => {
          if (live) setCounts(frameCounts(today, new Date()));
        })
        .catch(() => {
          if (live) setCounts({});
        })
        .finally(() => {
          inFlight = false;
        });
    };
    read();
    const timer = window.setInterval(read, FRAME_COUNTS_REFRESH_MS);
    const onReturn = () => {
      if (document.visibilityState !== "hidden") read();
    };
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    return () => {
      live = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
    };
  }, [active]);
  return counts;
}

function useAbout(active: boolean): { reply: AboutReply | null; loading: boolean; error: string | null } {
  const [reply, setReply] = useState<AboutReply | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!active) return;
    let live = true;
    setLoading(true);
    setError(null);
    setReply(null);
    void getAbout()
      .then((next) => { if (live) setReply(next); })
      .catch((cause) => {
        if (live) setError(cause instanceof Error ? cause.message : "The version could not be loaded.");
      })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [active]);
  return { reply, loading, error };
}

/** Sets a controlled field's value through React's own listener, for a screen opened with words ready. */
function setFieldValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) setter.call(el, value);
  else el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

/** One calm line for the whole app, in a live region that is always present. */
function ConnectionLine({ connection }: { connection: FrameConnection }) {
  return (
    <div role="status" aria-live={connection.live} aria-atomic="true">
      {connection.line !== null && (
        <p className={cx(
          "flex items-center gap-2 border-b border-border px-gutter py-2 text-md lg:text-sm",
          connection.tone === "offline" ? "bg-surface-selected text-text-secondary" : "bg-ok-bg text-ok",
        )}>
          {connection.phase === "offline" && <CloudOff aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />}
          <span className="min-w-0 break-words">{connection.line}</span>
        </p>
      )}
    </div>
  );
}

export function App() {
  const installHint = useInstallHint();
  // Inside one of the gallery's own frames there is no address: the frame's name says it is the gallery.
  const startPath = () =>
    galleryFrameStartPath(window.name, window.location.protocol, window.location.pathname);
  const [path, setPath] = useState(startPath);
  useEffect(() => {
    const on = () => setPath(startPath());
    window.addEventListener("popstate", on);
    return () => window.removeEventListener("popstate", on);
  }, []);
  const frame = frameModel({
    signedIn: null,
    tab: routeTab(routeFromPath(path)),
    phase: "online",
    toast: null,
    share: null,
    galleryAddress: path,
  });
  if (frame.kind === "gallery") return <Gallery />;
  return <MainApp path={path} installHint={installHint} />;
}

function MainApp({ path, installHint }: { path: string; installHint: InstallHintControl }) {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [projectId, setProjectId] = useState<number | null>(() => readProjectPageId(path));
  const [tab, setTab] = useState<Tab>(() =>
    readProjectPageId(path) !== null ? "projects" : routeTab(routeFromPath(path)));
  const [share, setShare] = useState<ShareState | null>(() => readShareRoute(path));
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [theme, setTheme] = useState<ThemeChoice>(readChoice);
  const [account, setAccount] = useState(false);
  const [accountRow, setAccountRow] = useState<AccountRowId | null>(null);
  const [systemOpen, setSystemOpen] = useState(() => routeFromPath(path).kind === "system");
  const [unknown, setUnknown] = useState(() =>
    readProjectPageId(path) === null && routeFromPath(path).kind === "not-found");
  const [passkeySetup, setPasskeySetup] = useState(false);
  const [beingBuilt, setBeingBuilt] = useState(() => routeFromPath(path).kind === "factory");
  const [factoryFrom, setFactoryFrom] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [itemId, setItemId] = useState<number | null>(() => readItemId(window.location.search));
  const [workFocus, setWorkFocus] = useState<WorkFocus | null>(() =>
    parseWorkFocus(`${window.location.pathname}${window.location.search}`));
  const [shortcuts, setShortcuts] = useState(false);
  const [palette, setPalette] = useState(false);
  const [newJob, setNewJob] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [searchVersion, setSearchVersion] = useState(0);
  const [workVersion, setWorkVersion] = useState(0);
  const [adding, setAdding] = useState(false);
  const [chatPrefill, setChatPrefill] = useState<string | null>(null);
  const [newJobFor, setNewJobFor] = useState<string | null>(null);
  const [net, setNet] = useState(() => initialOnline(typeof navigator === "undefined" || navigator.onLine !== false));
  const scrollByTab = useRef<Record<Tab, number>>({ today: 0, chat: 0, projects: 0, work: 0 });
  const restoreScroll = useRef<number | null>(null);
  const view = useRef({ tab, share });
  const desk = useDesk();
  const typing = useTyping() && !desk;
  const scrolled = useScrolled();
  const scrolledTitle = useScrolled(40);
  const phase = onlinePhase(net, Date.now());
  const factory = useFactory(account || beingBuilt);
  const factorySkeleton = useShowSkeleton(account && factory.loading && factory.reply === null && factory.error === null);
  const builtLine = factoryEntryLine(factory.reply);
  const about = useAbout(account || accountRow === "appearance");
  const versionLine = aboutLine(about.reply);
  const aboutSkeleton = useShowSkeleton((account || accountRow === "appearance") && about.loading && about.reply === null && about.error === null);
  const statusAttention = useAccountAttention(signedIn === true && !systemOpen);
  const counts = useFrameCounts(signedIn === true);
  const userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent;

  useEffect(() => { api.session().then((s) => setSignedIn(s.signedIn)).catch(() => setSignedIn(false)); }, []);
  useEffect(() => followSystem(), []);
  useEffect(() => {
    const up = () => setNet((s) => onBrowserOnline(s, Date.now()));
    const down = () => setNet((s) => onBrowserOffline(s, Date.now()));
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); };
  }, []);
  // Layout effect: installed before screens' own effect fetches start.
  useLayoutEffect(() => {
    if (typeof window === "undefined" || typeof window.fetch !== "function") return;
    const original = window.fetch;
    const report = (ok: boolean) => {
      const at = Date.now();
      setNet((s) => (ok ? onCallSucceeded(s, at) : onCallFailed(s, at)));
    };
    const watched: typeof fetch = async (input, init) => {
      try {
        const response = await original.call(window, input, init);
        report(true);
        return response;
      } catch (error) {
        report(false);
        throw error;
      }
    };
    window.fetch = watched;
    return () => {
      if (window.fetch === watched) window.fetch = original;
    };
  }, []);
  useEffect(() => {
    const deadline = onlineDeadline(net, Date.now());
    if (deadline === null) return;
    const timer = window.setTimeout(() => {
      setNet((current) => settleOnline(current, Math.max(Date.now(), deadline)));
    }, Math.max(0, deadline - Date.now()));
    return () => window.clearTimeout(timer);
  }, [net]);
  useEffect(() => { view.current = { tab, share }; }, [tab, share]);
  useEffect(() => {
    const back = () => {
      const previous = view.current;
      if (previous.share === null) scrollByTab.current[previous.tab] = window.scrollY;
      const nextRoute = routeFromPath(window.location.pathname);
      const nextProject = readProjectPageId(window.location.pathname);
      const nextTab = nextProject !== null ? "projects" : routeTab(nextRoute);
      const nextShare = readShareRoute();
      if (nextShare === null) restoreScroll.current = scrollByTab.current[nextTab] ?? 0;
      setProjectId(nextProject);
      setTab(nextTab);
      setShare(nextShare);
      setUnknown(nextProject === null && nextRoute.kind === "not-found");
      setItemId(readItemId(window.location.search));
      setWorkFocus(parseWorkFocus(`${window.location.pathname}${window.location.search}`));
      setSystemOpen(nextRoute.kind === "system");
      const nextBeingBuilt = nextRoute.kind === "factory";
      setBeingBuilt(nextBeingBuilt);
      if (!nextBeingBuilt) setFactoryFrom(null);
    };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);
  useLayoutEffect(() => {
    if (restoreScroll.current === null) return;
    window.scrollTo(0, restoreScroll.current);
    restoreScroll.current = null;
  }, [tab, share]);
  useEffect(() => {
    document.documentElement.toggleAttribute("data-typing", typing);
  }, [typing]);
  // The project page asks Chat a question for this project: fill the composer once Chat is open.
  useEffect(() => {
    if (tab !== "chat" || chatPrefill === null) return;
    let live = true;
    let frame = 0;
    let tries = 0;
    const fill = () => {
      if (!live) return;
      const box = document.querySelector<HTMLTextAreaElement>(
        'textarea[aria-label="Ask, or pick a kind to keep something"]',
      );
      if (!box) {
        if (tries < 60) {
          tries += 1;
          frame = requestAnimationFrame(fill);
        }
        return;
      }
      setFieldValue(box, chatPrefill);
      box.focus();
      setChatPrefill(null);
    };
    frame = requestAnimationFrame(fill);
    return () => {
      live = false;
      cancelAnimationFrame(frame);
    };
  }, [tab, chatPrefill]);
  // A new job opened from a project page starts from the project summary starter, filled with its name.
  useEffect(() => {
    if (!newJob && newJobFor !== null) {
      setNewJobFor(null);
      return;
    }
    if (!newJob || newJobFor === null) return;
    let live = true;
    let frame = 0;
    let tries = 0;
    let stage = 0;
    const fill = () => {
      if (!live) return;
      if (stage === 0) {
        const button = Array.from(document.querySelectorAll<HTMLButtonElement>("button"))
          .find((item) => (item.textContent ?? "").includes("Summarise a project"));
        if (button) {
          button.click();
          stage = 1;
          tries = 0;
        }
      } else {
        const sheet = Array.from(document.querySelectorAll<HTMLElement>("dialog[open], aside"))
          .find((item) => (item.textContent ?? "").includes("What to do"));
        const title = sheet?.querySelector<HTMLInputElement>("input");
        const ask = sheet?.querySelector<HTMLTextAreaElement>("textarea");
        if (title && ask) {
          setFieldValue(title, `Summarise ${newJobFor}`);
          setFieldValue(ask, `Summarise the project ${newJobFor} in a few lines and list what is still open.`);
          setNewJobFor(null);
          return;
        }
      }
      if (tries < 120) {
        tries += 1;
        frame = requestAnimationFrame(fill);
      }
    };
    frame = requestAnimationFrame(fill);
    return () => {
      live = false;
      cancelAnimationFrame(frame);
    };
  }, [newJob, newJobFor]);
  const moveToTab = (next: Tab, push: boolean) => {
    const current = view.current;
    if (current.share === null) scrollByTab.current[current.tab] = window.scrollY;
    restoreScroll.current = scrollByTab.current[next] ?? 0;
    setProjectId(null);
    setTab(next);
    setShare(null);
    setUnknown(false);
    setItemId(null);
    setWorkFocus(null);
    setSystemOpen(false);
    setAccountRow(null);
    setSearching(false);
    setAdding(false);
    setCaptureOpen(false);
    installHint.closeSheet();
    if (push) pushAddress(`/${next}`);
  };
  const go = (t: Tab) => moveToTab(t, true);
  const openProject = (id: number) => {
    const current = view.current;
    if (current.share === null) scrollByTab.current[current.tab] = window.scrollY;
    restoreScroll.current = 0;
    setProjectId(id);
    setTab("projects");
    setShare(null);
    setUnknown(false);
    setItemId(null);
    setWorkFocus(null);
    setSystemOpen(false);
    setAccountRow(null);
    setSearching(false);
    setAdding(false);
    setCaptureOpen(false);
    installHint.closeSheet();
    pushAddress(projectPageAddress(id));
  };
  const goToday = () => {
    setAccount(false);
    setAccountRow(null);
    setBeingBuilt(false);
    setFactoryFrom(null);
    setPasskeySetup(false);
    installHint.closeSheet();
    setShortcuts(false);
    setPalette(false);
    setNewJob(false);
    setCaptureOpen(false);
    setSearching(false);
    setAdding(false);
    moveToTab("today", true);
  };
  const openSystem = () => {
    setAccount(false);
    setAccountRow(null);
    setItemId(null);
    setWorkFocus(null);
    setUnknown(false);
    pushAddress("/system");
    setSystemOpen(true);
  };
  const openFactory = () => {
    const here = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    setFactoryFrom(here === FACTORY_PATH ? null : here);
    setAccount(false);
    setAccountRow(null);
    setPalette(false);
    moveToTab("today", false);
    pushAddress(FACTORY_PATH);
    setBeingBuilt(true);
  };
  const closeFactory = () => {
    const back = factoryFrom ?? "/";
    setBeingBuilt(false);
    setFactoryFrom(null);
    if (replaceAddress(back)) window.dispatchEvent(new PopStateEvent("popstate"));
  };
  const openAccountRow = (row: FrameAccountRow) => {
    setAccount(false);
    if (row.id === "system") { openSystem(); return; }
    if (row.id === "install") { installHint.openSheet(); return; }
    if (row.id === "shortcuts") { setShortcuts(true); return; }
    setAccountRow(row.id);
  };
  const runPalette = (action: PaletteAction) => {
    setPalette(false);
    setAccount(false);
    setAccountRow(null);
    setShortcuts(false);
    setSearching(false);
    setNewJob(false);
    setAdding(false);
    setCaptureOpen(false);
    if (action.type === "tab") { go(action.tab); return; }
    if (action.type === "new-job") { setNewJob(true); return; }
    if (action.type === "account") { setAccount(true); return; }
    if (action.type === "system") { openSystem(); return; }
    if (action.type === "factory") { openFactory(); return; }
    if (action.type === "shortcuts") { setShortcuts(true); return; }
    if (action.type === "capture") { setCaptureOpen(true); return; }
    if (action.type === "gallery") {
      setItemId(null);
      pushAddress("/gallery");
      window.dispatchEvent(new PopStateEvent("popstate"));
      return;
    }
    if (action.type === "search") {
      if (action.query.trim() === "") { setSearching(true); return; }
      if (!net) { setSearching(true); return; }
      const query = action.query;
      void api.search(query)
        .then(({ hits }) => {
          searchStore.save(query, hits);
          setSearchVersion((n) => n + 1);
          setSearching(true);
        })
        .catch((error) => {
          setToast({
            id: Date.now(),
            text: `Couldn't search your record: ${error instanceof Error && error.message ? error.message : "the search did not run."}`,
            error: true,
          });
        });
    }
  };
  const startNewJob = async (body: NewJobBody) => {
    const started = await startJob(body);
    setNewJob(false);
    const waitingForYes = Boolean(started.approvalId);
    setWorkVersion((n) => n + 1);
    moveToTab("work", true);
    setToast({ id: Date.now(), text: waitingForYes ? "Waiting for your yes" : "Started" });
  };

  // The keyboard shortcuts come from SHORTCUTS in keys.ts, so the sheet lists exactly what works.
  useEffect(() => {
    let pending: string | null = null;
    let prevAt = 0;
    const key = (e: KeyboardEvent) => {
      const now = Date.now();
      const target = e.target instanceof Element ? e.target : null;
      const next = matchShortcut(
        pending,
        { key: e.key, mod: e.metaKey || e.ctrlKey, alt: e.altKey },
        now,
        prevAt,
        { desk, typing: isTypingTarget(target) },
      );
      pending = next.pending;
      if (next.pending) prevAt = now;
      if (!next.id) return;
      const action = actionFor(next.id);
      if (action.type === "search") { e.preventDefault(); setPalette(true); return; }
      if (action.type === "tab") { go(action.tab); return; }
      if (action.type === "shortcuts") setShortcuts(true);
      if (action.type === "capture") { e.preventDefault(); setCaptureOpen(true); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [desk]);
  const pickTheme = (c: ThemeChoice) => { applyChoice(c); setTheme(c); };
  const signOut = async () => { await api.signOut().catch(() => undefined); setAccount(false); setSignedIn(false); };
  const keepShared = (saved: SavedNote, text: string) => {
    const key = chatStore.nextKey();
    const undoUntil = Date.parse(saved.undoUntil);
    const entry: Said = {
      key,
      text,
      kind: "note",
      state: "kept",
      item: saved.item,
      undoUntil: Number.isFinite(undoUntil) ? undoUntil : undefined,
    };
    chatStore.set((s) => ({ ...s, said: [...s.said, entry] }));
    replaceAddress("/chat");
    moveToTab("chat", false);
    setToast({
      id: key,
      text: "Kept as a note",
      onUndo: async () => {
        try {
          await api.undo(saved.item.id);
          chatStore.set((s) => ({
            ...s,
            said: s.said.map((one) => (one.key === key ? { ...one, state: "undone" as const } : one)),
          }));
        } catch (err) {
          setToast({
            id: Date.now(),
            text: `Not taken back: ${(err as Error).message}`,
            error: true,
          });
        }
      },
    });
  };

  const frame = frameModel({ signedIn, tab, phase, toast, share, galleryAddress: path, statusAttention, counts });
  if (frame.kind === "gallery") return <Gallery />;
  if (frame.kind === "loading") return <ShellLoading label={frame.label} />;
  if (frame.kind === "sign-in") return <SignIn onDone={() => setSignedIn(true)} />;

  const phoneAction = frame.header.phoneAction;
  const deskAction = frame.header.deskAction;
  const quietNav = frameMap("desk").groups.find((group) => group.id === "quiet")?.items ?? [];
  const accountRowsForView = accountSheetRows({ desk, install: installHint.state.visible });
  const openQuiet = (id: FrameDestination["id"]) => {
    if (id === "search") { setSearching(true); return; }
    if (id === "system") openSystem();
  };
  const openAccountControl = () => {
    if (frame.header.accountOpens === "system" && !systemOpen) openSystem();
    else setAccount(true);
  };

  return (
    <div className="min-h-full lg:flex">
      <a href={frame.skip.href}
        className={cx("sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-[env(safe-area-inset-top)] focus:z-(--z-toast)",
          "min-h-tap focus:mt-4 focus:inline-flex focus:items-center focus:rounded-control focus:border focus:border-border-control",
          "focus:bg-surface focus:px-4 focus:text-md focus:text-text focus:shadow-menu",
          "focus:hover:bg-surface-hover focus:active:bg-surface-selected",
          "transition-colors duration-fast ease-out")}>
        {frame.skip.label}
      </a>

      {/* B7: the tab bar, phone only; hides while typing. Placed before content so Tab meets navigation first. */}
      <FrameTabs items={frame.nav} onGo={go} typing={typing} />

      {/* B8: the side bar, desk only. A 64 px rail from 1024 to 1279 px. */}
      <aside aria-label="Main" className="sticky top-0 z-10 hidden h-dvh shrink-0 flex-col border-r border-border bg-canvas lg:flex lg:w-side-bar-rail xl:w-side-bar">
        <div className="flex h-top-bar items-center px-4">
          <span className="text-md font-semibold tracking-wider"><span className="xl:hidden" aria-hidden>A</span><span className="hidden xl:inline">AGNTI</span></span>
        </div>
        <FrameSideNav items={frame.nav} onGo={go} quiet={quietNav} onQuiet={openQuiet} />
        <div className="mt-auto flex flex-col gap-2 p-2 pb-4">
          <div className="hidden xl:block">
            <span className="relative inline-flex w-full">
              <Button look="quiet" icon={User} onClick={openAccountControl} label={frame.header.accountLabel} wide>Account</Button>
              {frame.header.accountAttention && (
                <span aria-hidden className="pointer-events-none absolute right-2 top-2 size-2 rounded-pill bg-attention" />
              )}
            </span>
          </div>
          <div className="xl:hidden flex justify-center">
            <span className="relative inline-flex items-center justify-center">
              <IconButton side="right" icon={User} label={frame.header.accountLabel} onClick={openAccountControl} />
              {frame.header.accountAttention && (
                <span aria-hidden className="pointer-events-none absolute right-1 top-1 size-2 rounded-pill bg-attention" />
              )}
            </span>
          </div>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        {/* B9: the top bar. */}
        <header className={cx("sticky top-0 z-10 flex items-center gap-2 pt-[env(safe-area-inset-top)] transition-[border-color] duration-fast",
          "border-b bg-canvas/85 pl-gutter pr-2 backdrop-blur-lg backdrop-saturate-[1.8] lg:bg-canvas lg:pr-gutter lg:backdrop-blur-none",
          scrolled || desk ? "border-border" : "border-transparent")}>
          <div className="flex h-top-bar min-w-0 flex-1 items-center gap-2">
            <span className={cx("text-lg truncate lg:text-sm lg:font-medium transition-opacity duration-fast",
              desk || scrolledTitle ? "opacity-100" : "opacity-0")}>{unknown ? NOT_FOUND_TITLE : systemOpen ? "System" : frame.title}</span>
            {frame.header.updated !== null && (
              <span className="truncate text-xs text-text-tertiary">{frame.header.updated}</span>
            )}
          </div>
          {desk ? (
            <>
              {deskAction.kind === "add-project" && <Button look="secondary" icon={Plus} onClick={() => setAdding(true)} disabled={deskAction.disabled} why={deskAction.why ?? undefined}>{deskAction.label}</Button>}
              <IconButton icon={Plus} label={frame.header.addNote.label} onClick={() => setCaptureOpen(true)} />
            </>
          ) : (
            <>
              {phoneAction.kind === "chat-search" && <IconButton icon={Search} label={phoneAction.label} onClick={() => setSearching(true)} />}
              {phoneAction.kind === "add-project" && <IconButton icon={Plus} label={phoneAction.label} onClick={() => setAdding(true)} disabled={phoneAction.disabled} why={phoneAction.why ?? undefined} />}
              <IconButton icon={Plus} label={frame.header.addNote.label} onClick={() => setCaptureOpen(true)} />
              <button type="button" aria-label={frame.header.accountLabel} onClick={openAccountControl}
                className="relative flex size-tap min-h-tap items-center justify-center rounded-control transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected">
                <span className="flex size-7 items-center justify-center rounded-pill bg-surface-selected text-text-secondary">
                  <User aria-hidden className="size-4" strokeWidth={1.75} />
                </span>
                {frame.header.accountAttention && (
                  <span aria-hidden className="pointer-events-none absolute right-1 top-1 size-2 rounded-pill bg-attention" />
                )}
              </button>
            </>
          )}
        </header>
        <ConnectionLine connection={frame.connection} />

        <div className="lg:flex">
          <div id="main-content" tabIndex={-1} className="min-w-0 flex-1">
            {unknown ? (
              <NotFoundScreen onToday={goToday} />
            ) : systemOpen ? (
              <ScreenGuard onToday={goToday}><System /></ScreenGuard>
            ) : frame.content.kind === "share" ? (
              <ScreenGuard onToday={goToday}>
                <ShareNote state={frame.content.state} online={frame.online} offlineWhy={frame.offlineWhy} onKept={keepShared} />
              </ScreenGuard>
            ) : (
              <>
                {frame.content.tab === "today" && <ScreenGuard onToday={goToday}><Today /></ScreenGuard>}
                {frame.content.tab === "chat" && <ScreenGuard onToday={goToday}><Chat /></ScreenGuard>}
                {frame.content.tab === "projects" && (projectId !== null ? (
                  <ScreenGuard onToday={goToday}>
                    <ProjectPage
                      id={projectId}
                      onBack={() => go("projects")}
                      onAsk={(prompt) => {
                        setChatPrefill(prompt);
                        moveToTab("chat", true);
                      }}
                      onNewJob={(name) => {
                        setNewJobFor(name);
                        setNewJob(true);
                      }}
                    />
                  </ScreenGuard>
                ) : (
                  <ScreenGuard onToday={goToday}><Projects adding={adding} onAdding={setAdding} onOpenProject={openProject} /></ScreenGuard>
                ))}
                {frame.content.tab === "work" && <ScreenGuard onToday={goToday}><Work key={workVersion} focus={workFocus} /></ScreenGuard>}
              </>
            )}
          </div>
          <ScreenGuard onToday={goToday}>
            <SearchPanel key={searchVersion} open={searching} onClose={() => setSearching(false)} />
          </ScreenGuard>
        </div>
      </div>

      {/* B10: the account sheet: the person button on a phone, Account in the side bar on a desk. */}
      {(
        <>
          <ScreenGuard onToday={goToday}>
            <Sheet open={account} title="Account" onClose={() => setAccount(false)}>
              <div className="flex flex-col gap-4">
                <ListGroup label="Account">
                  {accountRowsForView.map((row) => (
                    <ListRow key={row.id} title={row.title} line={row.line}
                      onClick={() => openAccountRow(row)}
                      trailing={<ChevronRight aria-hidden className="size-4 text-text-tertiary" strokeWidth={1.75} />} />
                  ))}
                </ListGroup>
                {factory.error !== null ? (
                  <ErrorState title="Couldn't load what's being built" reason={factory.error}
                    onRetry={() => { void factory.reload(); }} />
                ) : builtLine !== null ? (
                  <ListGroup label="Being built">
                    <ListRow title="Being built" line={builtLine}
                      onClick={openFactory}
                      trailing={<ChevronRight aria-hidden className="size-4 text-text-tertiary" strokeWidth={1.75} />} />
                  </ListGroup>
                ) : factorySkeleton ? (
                  <SkeletonRows rows={1} label="Checking what's being built" />
                ) : null}
              </div>
              {account && <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />}
            </Sheet>
          </ScreenGuard>
          {accountRow === "appearance" && (
            <ScreenGuard onToday={goToday}>
              <Sheet open title="Appearance" onClose={() => setAccountRow(null)}>
                <div className="flex flex-col gap-4">
                  <div>
                    <p className="mb-2 text-sm font-medium text-text">Theme</p>
                    <Segmented label="Theme" value={theme} onChange={pickTheme}
                      options={THEMES.map(({ value, label }) => ({ value, label }))} />
                  </div>
                  {versionLine !== null ? (
                    <p className="break-words text-sm text-text-secondary">{versionLine}</p>
                  ) : aboutSkeleton ? (
                    <SkeletonRows rows={1} label="Checking the version" />
                  ) : null}
                </div>
                <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />
              </Sheet>
            </ScreenGuard>
          )}
          {accountRow === "notices" && (
            <ScreenGuard onToday={goToday}>
              <Sheet open title="Notices" onClose={() => setAccountRow(null)}>
                <div className="flex flex-col gap-2">
                  <p className="break-words text-md text-text-secondary">Phone notices are sent when a job needs your yes or finishes.</p>
                  <NoticeTest />
                </div>
                <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />
              </Sheet>
            </ScreenGuard>
          )}
          {accountRow === "schedules" && (
            <ScreenGuard onToday={goToday}>
              <Sheet open title="Schedules" onClose={() => setAccountRow(null)}>
                <SchedulesSection />
                <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />
              </Sheet>
            </ScreenGuard>
          )}
          {accountRow === "model-rules" && (
            <ScreenGuard onToday={goToday}>
              <Sheet open title="Model rules" onClose={() => setAccountRow(null)}>
                <ModelRules />
                <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />
              </Sheet>
            </ScreenGuard>
          )}
          {accountRow === "workers" && (
            <ScreenGuard onToday={goToday}>
              <Sheet open title="Workers" onClose={() => setAccountRow(null)}>
                <Workers />
                <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />
              </Sheet>
            </ScreenGuard>
          )}
          {accountRow === "device" && (
            <ScreenGuard onToday={goToday}>
              <Sheet open title="This device and sign out" onClose={() => setAccountRow(null)}>
                <div className="flex flex-col gap-4">
                  <ListGroup label="This device">
                    <ListRow
                      title={`${passkeyTitle(deviceWords(userAgent))} for approvals`}
                      line="Set up the device's own sign-in so approving a spend asks for it."
                      onClick={() => { setAccountRow(null); setPasskeySetup(true); }}
                      trailing={<ChevronRight aria-hidden className="size-4 text-text-tertiary" strokeWidth={1.75} />} />
                  </ListGroup>
                  <Button look="secondary" icon={LogOut} onClick={signOut} disabled={frame.signOut.disabled} why={frame.signOut.why ?? undefined} wide>{frame.signOut.label}</Button>
                </div>
                <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />
              </Sheet>
            </ScreenGuard>
          )}
          <ScreenGuard onToday={goToday}>
            <PasskeySetupSheet open={passkeySetup} onClose={() => setPasskeySetup(false)}
              onAdd={async (name) => {
                const { addPasskey } = await import("./passkey-api.ts");
                await addPasskey(name);
              }} />
          </ScreenGuard>
          <ScreenGuard onToday={goToday}>
            <InstallHintSheet control={installHint} />
          </ScreenGuard>
          <ScreenGuard onToday={goToday}>
            <BeingBuiltSheet open={beingBuilt} reply={factory.reply} loading={factory.loading}
              error={factory.error} onClose={closeFactory}
              onRetry={() => { void factory.reload(); }} />
          </ScreenGuard>
          <ScreenGuard onToday={goToday}>
            <ShortcutsSheet open={shortcuts} onClose={() => setShortcuts(false)} />
          </ScreenGuard>
          <ScreenGuard onToday={goToday}>
            <NewJobSheet open={newJob} onClose={() => setNewJob(false)} onStart={startNewJob} />
          </ScreenGuard>
          <ScreenGuard onToday={goToday}>
            <CaptureSheet open={captureOpen} onClose={() => setCaptureOpen(false)} />
          </ScreenGuard>
          <ScreenGuard onToday={goToday}>
            <ItemReader open={itemId !== null} id={itemId} onClose={closeItem} />
          </ScreenGuard>
          <ScreenGuard onToday={goToday}>
            <Palette open={palette} onClose={() => setPalette(false)} onRun={runPalette} />
          </ScreenGuard>
        </>
      )}
      <Toast toast={frame.toast.visible ? toast : null} onGone={() => setToast(null)} />
    </div>
  );
}

