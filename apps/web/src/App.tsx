// The shell (DS1 B7 to B10): a tab bar on a phone, a side bar at 1024 px and wider, a top bar on both.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { FolderPlus, PanelLeft, MessageSquare, Mic, Search, Plus, Settings, User } from "lucide-react";
import { api } from "./api.ts";
import { openAddress, pushAddress, replaceAddress } from "./address.ts";
import { beginWork } from "./begin.ts";
import { RECORD_CHANGED } from "./record-changed.ts";
import { takeSearchLink } from "./search-link.ts";
import { onNoticePressed } from "./phone-notices-here.ts";
import { SignIn } from "./screens/SignIn.tsx";
import { offerPasskey } from "./passkey-offer.ts";
import { Today } from "./screens/Today.tsx";
import { Chat } from "./screens/Chat.tsx";
import { Projects } from "./screens/Projects.tsx";
import { ProjectPage } from "./project-page.tsx";
import { projectPageAddress, readProjectPageId, readProjectPageLink } from "./project-page-model.ts";
import { Work } from "./screens/Work.tsx";
import { SearchPanel } from "./screens/Search.tsx";
import { itemAddress, readItemId } from "./item-reader-model.ts";
import { applyChoice, followSystem, readChoice } from "./theme.ts";
import type { ThemeChoice } from "./theme.ts";
import { Button, IconButton, useShowSkeleton, cx, useDesk, useMedia } from "./ui.tsx";
import { DESK_PANELS_ID, Toast } from "./overlays.tsx";
import type { ToastMessage } from "./overlays.tsx";
import { shareDontKeep, shareState, shareWordsFromSearch } from "./share-model.ts";
import type { ShareState } from "./share-model.ts";
import { InstallHintSheet, useInstallHint } from "./install-hint.tsx";
import type { InstallHintControl } from "./install-hint.tsx";
import {
  LOOK_AGAIN_MS,
  initialOnline,
  onBrowserOffline,
  onBrowserOnline,
  onCallFailed,
  onCallSucceeded,
  onlineDeadline,
  onlinePhase,
  settleOnline,
} from "./online-model.ts";
import { frameMap, frameModel, accountSheetRows } from "./frame-model.ts";
import { FrameSideNav, FrameTabs } from "./frame-nav.tsx";
import { FindButton, SideLists, useSideLists } from "./desk-side.tsx";
import { BESIDE_AUTO, BESIDE_KEY, BESIDE_LABEL, BESIDE_OPEN_QUERY, BESIDE_QUERY, besideOpen, besideTitle, dayPages, iconCount, SIDE_AWAY, SIDE_KEY, sideTitle } from "./desk-model.ts";
import { readDeviceItem, writeDeviceItem } from "./device-store.ts";
import { CALENDAR_PATH } from "./calendar-model.ts";
import { MAIL_PATH } from "./mail-model.ts";
import { onAskFrom } from "./picked-start.ts";
import { saidBack } from "./live.ts";
import { goesToNewer, useNewer } from "./newer.ts";
import { NowPanel } from "./now-panel.tsx";
import { useWork, useWorkWatch } from "./work-live.ts";
import { endedWords } from "./work-list-model.ts";
import type { WorkItem } from "../../../packages/shared/src/work-item.ts";
import { galleryFrameStartPath } from "./gallery-frame-name.ts";
import type { AccountRowId, FrameAccountRow, FrameDestination, PageTitleScreen, Tab } from "./frame-model.ts";
import { actionFor, isTypingTarget, matchShortcut } from "./keys.ts";
import { ShortcutsSheet } from "./shortcuts-sheet.tsx";
import type { PaletteAction } from "./palette-model.ts";
import { projectSummaryForm, webQuestionForm } from "./job-starters.ts";
import { NewJobSheet } from "./new-job.tsx";
import type { NewJobBody } from "./new-job-model.ts";
import { CaptureSheet } from "./capture.tsx";
import { CAPTURE_ANSWER_TITLE, CAPTURE_TITLE, savedToLine } from "./capture-model.ts";
import type { CaptureAnswer, CaptureProject, CaptureSaved, CaptureStart } from "./capture-model.ts";
import { startJob } from "./work-api.ts";
import { useWorkshopSetUp, workshopSetUpNow } from "./workshop-hook.ts";
import { startedToastLine } from "./workshop-model.ts";
import { BeingBuiltSheet, useFactory } from "./factory.tsx";
import { setActiveFactory } from "./factory-api.ts";
import { rememberChosenFactory } from "./factories-model.ts";
import { factoryEntryLine } from "./factory-model.ts";

import {
  BringInSheet,
  CalendarPage,
  ChangePage,
  ComparePage,
  Gallery,
  ItemReader,
  MailPage,
  Palette,
  PasskeySetupSheet,
  RecordSheet,
  RecordingsPage,
  ShellLoading,
  StartPage,
  System,
  closeItem,
  loadSoon,
  useAccountAttention,
} from "./lazy.tsx";
import { isCalendarLink, isMailLink, linkWithin, readChatLink, FACTORY_PATH, NOT_FOUND_TITLE, routeFromPath, routeTab } from "./route-model.ts";
import { settingHref, systemSectionHref } from "./system-hub-model.ts";
import type { SystemHubDoorKey } from "./system-hub-model.ts";
import { START_PATH, startSeen } from "./start-model.ts";
import { getFirstDay } from "./first-day-api.ts";
import { firstDayUntouched } from "./first-day-model.ts";
import { readBuildLink } from "./building-model.ts";
import { readRecordingLink } from "./recordings-model.ts";
import { onAskToRecord } from "./record-start.ts";
import type { RecordFor } from "./record-start.ts";
import { recorderNow, stopRecorder } from "./recorder.ts";
import { RecorderStrip } from "./recorder-parts.tsx";
import { COMPARE_PATH, readCompareLink } from "./compare-model.ts";
import { parseWorkFocus, workJobAddress } from "./work-focus-model.ts";
import type { WorkFocus } from "./work-focus-model.ts";
import { ScreenGuard } from "./screen-guard.tsx";
import { AccountSheet } from "./account-sheet.tsx";
import { FramePreview } from "./frame-preview.tsx";
import { ConnectionLine, NotFoundScreen } from "./frame-parts.tsx";
import type { StartGo } from "./start-rows.tsx";
import { ShareNote } from "./share-note.tsx";
import type { SavedNote } from "./share-note.tsx";
import { useAbout, useFrameCounts, usePageTitle, useScrolled, useTyping } from "./frame-hooks.ts";
import { askInFront, askIsCovered, frontPanel, usePanelRoom } from "./panel-room.ts";
import { watchMenus } from "./menu-beside.ts";
import { chatStore, notSent } from "./chat-store.ts";
import { readChatBox, writeChatBox } from "./chat-box.ts";
import { onSignedOut } from "./signed-out.ts";
import { wordsHeld } from "./typed-words.ts";
import { lostLine, withLimit } from "./went-wrong.ts";

export type { Tab } from "./frame-model.ts";
export { routeFromPath };
export { FrameSideNav, FrameTabs } from "./frame-nav.tsx";

/*
  Navigation moved to frame-nav.tsx, with its tab icons (id: "today" and id: "work" among them).
  Both lists still put the badge on the icon's corner:
  export function FrameTabs: <span className="relative inline-flex shrink-0"><Icon aria-hidden /><NavBadge /></span>
  export function FrameSideNav: <span className="relative inline-flex shrink-0"><Icon aria-hidden /><NavBadge /></span>
*/
export const FrameNavPreview = FramePreview;

const readShareRoute = (pathname = window.location.pathname): ShareState | null =>
  routeFromPath(pathname).kind === "share"
    ? shareState(shareWordsFromSearch(window.location.search))
    : null;

const readProjectHere = (pathname: string): number | null =>
  typeof window === "undefined"
    ? readProjectPageId(pathname)
    : readProjectPageLink(pathname, window.location.search);

export function App() {
  // Before anything reads the address.
  const [searchFirst] = useState(takeSearchLink);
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
  if (frame.kind === "gallery") return <GalleryScreen />;
  return <MainApp path={path} installHint={installHint} searchFirst={searchFirst} />;
}

function GalleryScreen() {
  usePageTitle("gallery");
  return <Gallery />;
}

function MainApp({ path, installHint, searchFirst }: { path: string; installHint: InstallHintControl; /** Words that the address asked Search for. */ searchFirst: string | null }) {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [projectId, setProjectId] = useState<number | null>(() => readProjectHere(path));
  const [tab, setTab] = useState<Tab>(() =>
    readProjectHere(path) !== null ? "projects" : routeTab(routeFromPath(path)));
  const [share, setShare] = useState<ShareState | null>(() => readShareRoute(path));
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [theme, setTheme] = useState<ThemeChoice>(readChoice);
  const [account, setAccount] = useState(false);
  const [accountRow, setAccountRow] = useState<AccountRowId | null>(null);
  const [systemOpen, setSystemOpen] = useState(() => routeFromPath(path).kind === "system");
  const [unknown, setUnknown] = useState(() =>
    readProjectHere(path) === null && routeFromPath(path).kind === "not-found");
  const [starting, setStarting] = useState(() => routeFromPath(path).kind === "start");
  const [passkeySetup, setPasskeySetup] = useState(false);
  const [beingBuilt, setBeingBuilt] = useState(() => routeFromPath(path).kind === "factory");
  const [factoryFrom, setFactoryFrom] = useState<string | null>(null);
  const [factoryChoice, setFactoryChoice] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchProject, setSearchProject] = useState<{ id: number; name: string } | null>(null);
  const [itemId, setItemId] = useState<number | null>(() => readItemId(window.location.search));
  const [workFocus, setWorkFocus] = useState<WorkFocus | null>(() =>
    parseWorkFocus(`${window.location.pathname}${window.location.search}`));
  const [shortcuts, setShortcuts] = useState(false);
  const [palette, setPalette] = useState(false);
  const [newJob, setNewJob] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [captureProject, setCaptureProject] = useState<CaptureProject | null>(null);
  const [captureStart, setCaptureStart] = useState<CaptureStart | null>(null);
  /** The answer in Chat that is being made into a note. */
  const [keeping, setKeeping] = useState<CaptureAnswer | null>(null);
  const [bringIn, setBringIn] = useState<{ projectId: number | null } | null>(null);
  const [projectRefresh, setProjectRefresh] = useState(0);
  /** Words from the command box, for the sheet to look for. Each time is a new sheet. */
  const [searchAsk, setSearchAsk] = useState<string | null>(null);
  const [searchVersion, setSearchVersion] = useState(0);
  const [workVersion, setWorkVersion] = useState(0);
  const [adding, setAdding] = useState(false);
  const [chatFocus, setChatFocus] = useState(false);
  const [buildOpen, setBuildOpen] = useState<string | null>(() => readBuildLink(window.location.pathname));
  const [compareOpen, setCompareOpen] = useState<string | null>(() => readCompareLink(window.location.pathname));
  /** The recording that is open, null for the list of them, undefined for another page. */
  const [recordingOpen, setRecordingOpen] = useState(() => readRecordingLink(window.location.pathname));
  const [recordFor, setRecordFor] = useState<RecordFor | null>(null);
  const [calendarOpen, setCalendarOpen] = useState(() => isCalendarLink(window.location.pathname));
  const [mailOpen, setMailOpen] = useState(() => isMailLink(window.location.pathname));
  const [chatOpen, setChatOpen] = useState<string | null>(() => readChatLink(window.location.pathname));
  const [newJobFor, setNewJobFor] = useState<string | null>(null);
  const [newJobAsk, setNewJobAsk] = useState<string | null>(null);
  const [net, setNet] = useState(() => initialOnline(typeof navigator === "undefined" || navigator.onLine !== false));
  const scrollByTab = useRef<Record<Tab, number>>({ today: 0, chat: 0, projects: 0, work: 0 });
  const restoreScroll = useRef<number | null>(null);
  const view = useRef({ tab, share, itemId });
  /** Whether a question can be asked beside the page that is open. */
  const canBeside = useRef(false);
  const pressBeside = useRef(() => {});
  const desk = useDesk();
  usePanelRoom();
  const roomBeside = useMedia(BESIDE_QUERY), roomy = useMedia(BESIDE_OPEN_QUERY);
  const [sideAway, setSideAway] = useState(() => readDeviceItem(SIDE_KEY) === SIDE_AWAY);
  useLayoutEffect(() => { if (sideAway) document.documentElement.dataset.side = SIDE_AWAY; else delete document.documentElement.dataset.side; }, [sideAway]);
  const pressSide = useRef(() => {});
  pressSide.current = () => { if (!window.matchMedia("(min-width: 80rem)").matches) return; writeDeviceItem(SIDE_KEY, sideAway ? "open" : SIDE_AWAY); setSideAway(!sideAway); };
  const [besideKept, setBesideKept] = useState(() => readDeviceItem(BESIDE_KEY));
  /** A question that was put in its box from elsewhere: it is drawn anew with it. */
  const [besideTurn, setBesideTurn] = useState(0);
  const lists = useSideLists(signedIn === true && desk, tab === "chat" && !systemOpen);
  const conversation = useSyncExternalStore(chatStore.subscribe, () => chatStore.get().conversationId);
  const typing = useTyping() && !desk;
  const scrolled = useScrolled();
  const scrolledTitle = useScrolled(40);
  const phase = onlinePhase(net, Date.now());
  const factory = useFactory(signedIn === true && (desk || account || beingBuilt));
  const factorySkeleton = useShowSkeleton(account && factory.loading && factory.reply === null && factory.error === null);
  const builtLine = factoryEntryLine(factory.reply);
  const factoryReady = factory.error === null && builtLine !== null;
  const about = useAbout(account || accountRow === "appearance");
  const aboutSkeleton = useShowSkeleton((account || accountRow === "appearance") && about.loading && about.reply === null && about.error === null);
  const statusAttention = useAccountAttention(signedIn === true && !systemOpen);
  useNewer();
  const asked = useFrameCounts(signedIn === true);
  // What is being done is known on every page, and said when it is over, unless it is what the owner is looking at.
  useWorkWatch(signedIn === true, (over) => {
    const i = over.find((x) => x.opens !== window.location.pathname) ?? null;
    if (i === null || window.location.pathname === "/work") return;
    setToast({ id: Date.now(), text: endedWords(i), onOpen: () => openWork(i) });
  });
  const work = useWork().view;
  const working = (work?.items ?? []).filter((i) => i.state === "working").length;
  // What is ready to look at counts beside Work as well, and not only what waits for a yes.
  const counts = work === null ? asked : { ...asked, work: work.items.filter((i) => i.state === "you").length };
  const onIcon = iconCount(signedIn === true ? counts : null, desk);
  useEffect(() => {
    // Only an app that was installed has an icon to put it on, and not every browser can.
    if (!("setAppBadge" in navigator)) return;
    void (onIcon > 0 ? navigator.setAppBadge(onIcon) : navigator.clearAppBadge()).catch(() => { /* it is only a number */ });
  }, [onIcon]);
  // Only where a second computer runs jobs is one offered. Everybody else would write a job that nothing ever starts.
  const runsJobs = useWorkshopSetUp(signedIn === true) === true;
  const userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent;
  const openCapture = (project: CaptureProject | null = null, start: CaptureStart | null = null) => {
    setBringIn(null);
    setKeeping(null);
    setCaptureStart(start);
    setCaptureProject(project);
    setCaptureOpen(true);
    frontPanel(CAPTURE_TITLE);
  };
  useEffect(() => onAskToRecord((from) => { closeCapture(); setRecordFor(from); frontPanel("Record a meeting"); }), []);
  // A pressed notice opens its page here, over whatever stood open.
  useEffect(() => onNoticePressed((to) => {
    setAccount(false);
    setAccountRow(null);
    setPalette(false);
    setShortcuts(false);
    setSearching(false);
    setNewJob(false);
    setAdding(false);
    closeCapture();
    openAddress(to);
  }), []);
  const closeCapture = () => {
    setCaptureOpen(false);
    setCaptureProject(null);
    setCaptureStart(null);
    setKeeping(null);
    setBringIn(null);
  };
  const keepAnswer = (answer: CaptureAnswer) => {
    closeCapture();
    setKeeping(answer);
    frontPanel(CAPTURE_ANSWER_TITLE);
  };
  const undoNote = async (id: number) => {
    try {
      await api.undo(id);
      setProjectRefresh((n) => n + 1);
    } catch (error) {
      setToast({ id: Date.now(), text: `Not taken back. ${error instanceof Error ? error.message : "try again."}`, error: true, onRetry: () => { setToast(null); void undoNote(id).catch(() => {}); } });
      throw error;
    }
  };
  const noteSaved = (saved: CaptureSaved) => {
    setProjectRefresh((n) => n + 1);
    setToast({ id: Date.now(), text: savedToLine(saved.projectName, saved.confidential === true), onUndo: () => undoNote(saved.id) });
  };
  const openBringIn = (into: number | null = null) => {
    closeCapture();
    setBringIn({ projectId: into });
  };
  const openStart = (go: StartGo) => {
    if (go === "capture") openCapture();
    else if (go === "bring-in") openBringIn();
    else setPasskeySetup(true);
  };
  const openWebJob = !runsJobs ? undefined : (question: string) => {
    setNewJobAsk(question);
    setNewJob(true);
    frontPanel("New job");
  };
  const openSearch = (project: { id: number; name: string } | null = null, ask: string | null = null) => {
    setSearchProject(project);
    setSearchAsk(ask);
    if (ask !== null) setSearchVersion((n) => n + 1);
    setSearching(true);
    frontPanel("Find in your notes");
  };

  useEffect(() => { if (signedIn === true && searchFirst !== null) openSearch(null, searchFirst === "" ? null : searchFirst); }, [signedIn, searchFirst]);

  /** AGNTI was not there when the app opened, so nobody has said yet whether this device is signed in. */
  const unanswered = useRef(false);
  useEffect(() => { api.session().then((s) => setSignedIn(s.signedIn)).catch(() => { unanswered.current = true; setSignedIn(false); }); }, []);
  // Ended on another device. The page is read anew, unless something was typed: then it stays, and the words with it.
  useEffect(() => onSignedOut(() => setSignedIn(false)), []);
  // A new owner is met by the set-up, once on a device, and only where AGNTI was opened at its front door and holds nothing yet.
  useEffect(() => {
    if (signedIn !== true || startSeen() || !["/", "/today"].includes(window.location.pathname)) return;
    let live = true;
    void Promise.all([getFirstDay(), api.projects().then((r) => r.projects.length, () => 1)]).then(([facts, projects]) => {
      if (!live || facts === null || projects > 0 || !firstDayUntouched(facts) || !["/", "/today"].includes(window.location.pathname)) return;
      replaceAddress(START_PATH);
      setStarting(true);
    });
    return () => { live = false; };
  }, [signedIn]);
  useEffect(() => followSystem(), []);
  useEffect(() => watchMenus(), []);
  // Fetched before the press, which an iPhone wants to come right before Face ID.
  useEffect(() => { if (passkeySetup) void import("./passkey-api.ts").catch(() => { /* Said when it is pressed. */ }); }, [passkeySetup]);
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
        const response = await original.call(window, input, withLimit(input, init));
        report(true);
        return response;
      } catch (error) {
        report(false);
        throw lostLine(error);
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
  // The screens stop reading while AGNTI is away, so somebody has to ask whether it is back: a computer that starts again takes a minute.
  const away = phase === "offline" && net.browserOnline;
  const wasAway = useRef(false);
  useEffect(() => {
    // Back again: what stands on the screen is read anew, and not only when its own turn comes.
    if (!away && wasAway.current) { setProjectRefresh((n) => n + 1); saidBack(); }
    wasAway.current = away;
    if (!away) return;
    const timer = window.setInterval(() => { if (!document.hidden) void api.session().then((s) => { if (s.signedIn && unanswered.current) setSignedIn(true); }).catch(() => { /* not yet */ }); }, LOOK_AGAIN_MS);
    return () => window.clearInterval(timer);
  }, [away]);
  useEffect(() => { view.current = { tab, share, itemId }; }, [tab, share, itemId]);
  useEffect(() => {
    const back = () => {
      const previous = view.current;
      const nextItemId = readItemId(window.location.search);
      const closingReader = previous.itemId !== null && nextItemId === null;
      if (previous.share === null && !closingReader) scrollByTab.current[previous.tab] = window.scrollY;
      const nextRoute = routeFromPath(window.location.pathname);
      const nextProject = readProjectPageLink(window.location.pathname, window.location.search);
      const nextTab = nextProject !== null ? "projects" : routeTab(nextRoute);
      const nextShare = readShareRoute();
      if (nextShare === null) restoreScroll.current = scrollByTab.current[nextTab] ?? 0;
      setProjectId(nextProject);
      setTab(nextTab);
      setChatOpen(readChatLink(window.location.pathname));
      setBuildOpen(readBuildLink(window.location.pathname));
      setCompareOpen(readCompareLink(window.location.pathname));
      setRecordingOpen(readRecordingLink(window.location.pathname));
      setCalendarOpen(isCalendarLink(window.location.pathname));
      setMailOpen(isMailLink(window.location.pathname));
      setShare(nextShare);
      setUnknown(nextProject === null && nextRoute.kind === "not-found");
      setItemId(nextItemId);
      setWorkFocus(parseWorkFocus(`${window.location.pathname}${window.location.search}`));
      setSystemOpen(nextRoute.kind === "system");
      setStarting(nextRoute.kind === "start");
      const nextBeingBuilt = nextRoute.kind === "factory";
      setBeingBuilt(nextBeingBuilt);
      if (!nextBeingBuilt) setFactoryFrom(null);
    };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);
  // A link to another place in the app goes there without loading the page anew, which would lose what is typed.
  useEffect(() => {
    const follow = (e: MouseEvent): void => {
      const a = e.target instanceof Element ? e.target.closest("a") : null;
      if (a === null || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const to = linkWithin({ href: a.href, target: a.target, download: a.hasAttribute("download") }, window.location.href);
      if (to === null) return;
      e.preventDefault();
      openAddress(to);
    };
    document.addEventListener("click", follow);
    return () => document.removeEventListener("click", follow);
  }, []);
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (readProjectPageId(window.location.pathname) !== null) return;
    const id = readProjectPageLink(window.location.pathname, window.location.search);
    if (id !== null) replaceAddress(projectPageAddress(id));
  }, []);
  useLayoutEffect(() => {
    if (restoreScroll.current === null) return;
    window.scrollTo(0, restoreScroll.current);
    restoreScroll.current = null;
  }, [tab, share, itemId]);
  useEffect(() => {
    document.documentElement.toggleAttribute("data-typing", typing);
  }, [typing]);
  // The project page asks about this project: focus the empty composer once Chat is open.
  useEffect(() => {
    if (tab !== "chat" || !chatFocus) return;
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
      box.focus();
      setChatFocus(false);
    };
    // At once, while the press that asked for it lasts: an iPhone shows no keyboard for a focus that comes later.
    fill();
    return () => {
      live = false;
      cancelAnimationFrame(frame);
    };
  }, [tab, chatFocus]);
  // A new job opened from a project page starts from the project summary starter, filled with its name.
  useEffect(() => { if (!newJob) { setNewJobFor(null); setNewJobAsk(null); } }, [newJob]);
  /** A question from elsewhere in the app begins a conversation of its own, and is not added to what was talked about last. */
  const askAnew = (project: { id: number; name: string } | null = null) => {
    const { said, partial } = chatStore.get();
    // What did not get through yet is only here, so that conversation is not left.
    if ((said.length > 0 || partial === true) && !notSent(said)) chatStore.newConversation();
    chatStore.set((snap) => ({ ...snap, project }));
    if (canBeside.current) { showBeside(); return; }
    moveToTab("chat", true);
    setChatFocus(true);
  };
  const keepBeside = (open: boolean) => { askInFront(open); const kept = open ? "open" : "closed"; setBesideKept(kept); writeDeviceItem(BESIDE_KEY, kept); };
  /** Opens it with its box ready, or takes the focus there when it is open. */
  const showBeside = () => {
    if (besideKept !== "open") chatStore.leaveOld();
    keepBeside(true);
    setBesideTurn((n) => n + 1);
    requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>(".beside textarea")?.focus({ preventScroll: true })));
  };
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
    setBuildOpen(null);
    setCompareOpen(null);
    setRecordingOpen(undefined);
    setCalendarOpen(false);
    setMailOpen(false);
    setSystemOpen(false);
    setAccountRow(null);
    setSearching(false);
    setAdding(false);
    closeCapture();
    installHint.closeSheet();
    if (push) pushAddress(`/${next}`);
  };
  const go = (t: Tab) => { if (!goesToNewer(`/${t}`)) moveToTab(t, true); };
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
    closeCapture();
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
    closeCapture();
    setSearching(false);
    setAdding(false);
    moveToTab("today", true);
  };
  const openSystem = (section?: SystemHubDoorKey, setting?: string) => {
    setAccount(false);
    setAccountRow(null);
    setItemId(null);
    setWorkFocus(null);
    setUnknown(false);
    pushAddress(section === undefined
      ? "/system"
      : setting === undefined
        ? systemSectionHref(section)
        : settingHref(setting));
    if (systemOpen) window.dispatchEvent(new PopStateEvent("popstate"));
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
  const openFactoryFor = (name?: string) => {
    setFactoryChoice(name ?? null);
    if (name !== undefined) {
      rememberChosenFactory(name);
      setActiveFactory(name);
    }
    openFactory();
  };
  const closeFactory = () => {
    const back = factoryFrom ?? "/";
    setBeingBuilt(false);
    setFactoryFrom(null);
    setFactoryChoice(null);
    if (replaceAddress(back)) window.dispatchEvent(new PopStateEvent("popstate"));
  };
  const openAccountRow = (row: FrameAccountRow) => {
    setAccount(false);
    if (row.id === "system") { openSystem(); return; }
    if (row.id === "attention") { openSystem(statusAttention?.section ?? undefined); return; }
    if (row.id === "install") { installHint.openSheet(); return; }
    if (row.id === "shortcuts") { setShortcuts(true); return; }
    setAccountRow(row.id);
  };
  const openWork = (i: WorkItem) => { if (i.opens !== null) openAddress(i.opens); else go("work"); };
  const openWorkJob = (id: string) => {
    pushAddress(workJobAddress(id));
    window.dispatchEvent(new PopStateEvent("popstate"));
    window.scrollTo(0, 0);
  };
  const runPalette = (action: PaletteAction) => {
    setPalette(false);
    setAccount(false);
    setAccountRow(null);
    setShortcuts(false);
    setSearching(false);
    setNewJob(false);
    setAdding(false);
    closeCapture();
    if (action.type === "tab") { go(action.tab); return; }
    if (action.type === "begin") { beginWork(action.what); return; }
    if (action.type === "item") { openItem(action.id); return; }
    if (action.type === "conversation") { openAddress(`/chat/${action.id}`); return; }
    if (action.type === "new-job") { setNewJob(true); frontPanel("New job"); return; }
    if (action.type === "account") { openAccountControl(); return; }
    if (action.type === "compare") { openAddress(COMPARE_PATH); return; }
    if (action.type === "page") { openAddress(action.page === "mail" ? MAIL_PATH : CALENDAR_PATH); return; }
    if (action.type === "ask") { writeChatBox({ ...readChatBox(), text: action.query, kind: null, picked: null }); askAnew(pageProject); return; }
    if (action.type === "record") { setRecordFor({}); frontPanel("Record a meeting"); return; }
    if (action.type === "recordings") { openAddress("/recordings"); return; }
    if (action.type === "marked-wrong") { setAccountRow("marked-wrong"); return; }
    if (action.type === "system") { openSystem(action.section); return; }
    if (action.type === "setting") { openSystem("settings", action.name); return; }
    if (action.type === "factory") { openFactoryFor(action.name); return; }
    if (action.type === "project") { openProject(action.id); return; }
    if (action.type === "job") { openWorkJob(action.id); return; }
    if (action.type === "shortcuts") { setShortcuts(true); return; }
    if (action.type === "capture") { openCapture(null, action.text === undefined ? null : { text: action.text, kind: action.kind ?? "note" }); return; }
    if (action.type === "gallery") {
      setItemId(null);
      pushAddress("/gallery");
      window.dispatchEvent(new PopStateEvent("popstate"));
      return;
    }
    if (action.type === "search") {
      openSearch(null, action.query.trim() === "" ? null : action.query);
    }
  };
  const startNewJob = async (body: NewJobBody) => {
    const started = await startJob(body);
    setNewJob(false);
    const waitingForYes = Boolean(started.approvalId);
    setWorkVersion((n) => n + 1);
    moveToTab("work", true);
    setToast({ id: Date.now(), text: startedToastLine(waitingForYes, workshopSetUpNow()) });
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
      if (action.type === "side") { e.preventDefault(); pressSide.current(); return; }
      if (action.type === "beside") { e.preventDefault(); pressBeside.current(); return; }
      if (action.type === "tab") { go(action.tab); return; }
      if (action.type === "shortcuts") { setShortcuts(true); frontPanel("Keyboard shortcuts"); }
      if (action.type === "capture") { e.preventDefault(); openCapture(); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [desk]);
  useEffect(() => (signedIn === true ? loadSoon() : undefined), [signedIn]);
  // What is changed in an open note shows on the page beside or under it.
  useEffect(() => {
    if (itemId === null) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const changed = (): void => { clearTimeout(timer); timer = setTimeout(() => setProjectRefresh((n) => n + 1), 300); };
    window.addEventListener(RECORD_CHANGED, changed);
    return () => { window.removeEventListener(RECORD_CHANGED, changed); clearTimeout(timer); };
  }, [itemId]);
  const pickTheme = (c: ThemeChoice) => { applyChoice(c); setTheme(c); };
  const signOut = async () => { if (recorderNow().phase !== "idle") await stopRecorder(); await api.signOut().catch(() => undefined); setAccount(false); setSignedIn(false); };
  const openItem = (id: number) => {
    const current = `${window.location.pathname}${window.location.search}`;
    const next = itemAddress(window.location.pathname, window.location.search, id);
    if (next !== current) pushAddress(`${next}${window.location.hash}`);
    window.dispatchEvent(new PopStateEvent("popstate"));
    frontPanel("item");
  };
  const openSharedItem = (saved: SavedNote) => {
    openItem(saved.item.id);
  };
  const dontKeepShared = () => {
    const leave = shareDontKeep();
    replaceAddress(leave.path);
    moveToTab("today", false);
    setToast({ id: Date.now(), text: leave.line });
  };

  const frame = frameModel({
    signedIn,
    tab,
    phase,
    network: net.browserOnline,
    toast,
    share,
    galleryAddress: path,
    statusAttention: statusAttention !== null,
    attentionWords: statusAttention?.words ?? null,
    counts,
    factory: factoryReady ? factory.reply : null,
    factoryOpen: beingBuilt,
    systemOpen,
  });
  // Chat says it over its box, which stands where the frame would say it.
  const isBeside = roomBeside && !starting && (unknown || systemOpen || frame.kind !== "app" || frame.content.kind === "share" || frame.content.tab !== "chat");
  const besideShown = isBeside && frame.kind === "app" && besideOpen(besideKept, roomy, lists.projects.length > 0);
  useEffect(() => { if (besideShown && besideKept === null) { setBesideKept(BESIDE_AUTO); writeDeviceItem(BESIDE_KEY, BESIDE_AUTO); } }, [besideShown, besideKept]);
  pressBeside.current = () => { if (!isBeside) document.querySelector<HTMLTextAreaElement>(".composer textarea")?.focus(); else if (besideShown && !askIsCovered()) keepBeside(false); else showBeside(); };
  canBeside.current = isBeside && frame.kind === "app";
  // An empty conversation is about what the page is about, until something else is chosen for it.
  const pageProject = projectId === null ? null : lists.projects.find((p) => p.id === projectId) ?? null;
  const pageProjectId = pageProject?.id ?? null;
  useEffect(() => {
    if (!besideShown || chatStore.get().said.length > 0 || readChatBox().text.trim() !== "") return;
    chatStore.set((snap) => ({ ...snap, project: pageProject === null ? null : { id: pageProject.id, name: pageProject.name } }));
  }, [pageProjectId, besideShown]);
  useEffect(() => onAskFrom(() => { if (!canBeside.current) return false; showBeside(); return true; }), []);
  const chatShown = !unknown && !systemOpen && frame.kind === "app" && frame.content.kind !== "share" && frame.content.tab === "chat";
  const screen: PageTitleScreen = frame.kind === "gallery"
    ? "gallery"
    : frame.kind === "sign-in"
      ? "sign-in"
      : frame.kind === "loading"
        ? tab
        : starting
          ? "start"
        : unknown
          ? "not-found"
          : systemOpen
            ? "system"
            : beingBuilt
              ? "factory"
              : frame.content.kind === "share"
                ? "share"
                : searching
                  ? "search"
                  : frame.content.tab;
  usePageTitle(screen);
  if (frame.kind === "gallery") return <Gallery />;
  if (frame.kind === "loading") return <ShellLoading label={frame.label} />;
  if (frame.kind === "sign-in") return (
    <>
      {wordsHeld() && (
        <div className="bg-surface-selected pt-[env(safe-area-inset-top)]">
          <p role="status" className="px-gutter py-3 text-md text-text">You were signed out. What you typed is kept here, and is there when you sign in.</p>
        </div>
      )}
      <SignIn onDone={(how) => { unanswered.current = false; setSignedIn(true); if (how === "code") void offerPasskey().then((yes) => { if (yes) setPasskeySetup(true); }); }} />
    </>
  );

  if (starting) return (
    <ScreenGuard onToday={() => { setStarting(false); goToday(); }}>
      <StartPage onLeave={(to) => {
        setStarting(false);
        setProjectRefresh((n) => n + 1);
        if (to === "/chat") { replaceAddress("/today"); askAnew(); } else if (to !== "") { replaceAddress("/today"); if (to !== "/today") openAddress(to); else moveToTab("today", false); }
      }} />
    </ScreenGuard>
  );

  const phoneAction = frame.header.phoneAction;
  const quietNav = frameMap("desk", {
    factory: factoryReady ? factory.reply : null,
    factoryOpen: beingBuilt,
    systemOpen,
  }).groups.find((group) => group.id === "quiet")?.items ?? [];
  const accountRowsForView = accountSheetRows({
    desk,
    install: installHint.state.visible,
    jobs: runsJobs,
    attention: frame.header.accountAttentionWords,
  });
  /** Which page of the day is open in Today's place. */
  const dayPage = unknown || systemOpen || tab !== "today" ? null : calendarOpen ? "calendar" as const : mailOpen ? "mail" as const : null;
  const openQuiet = (id: FrameDestination["id"]) => {
    if (id === "calendar") { openAddress(CALENDAR_PATH); return; }
    if (id === "mail") { openAddress(MAIL_PATH); return; }
    if (id === "search") { openSearch(); return; }
    if (id === "system") openSystem();
    if (id === "factory") openFactory();
  };
  const openAccountControl = () => { setAccount(true); frontPanel("Account"); };

  return (
    <div className="app-frame min-h-full overflow-x-clip lg:flex">
      <a href={frame.skip.href}
        className={cx("sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-[env(safe-area-inset-top)] focus:z-(--z-toast)",
          "min-h-tap focus:mt-4 focus:inline-flex focus:items-center focus:rounded-control focus:border focus:border-border-control",
          "focus:bg-surface focus:px-4 focus:text-md focus:text-text focus:shadow-menu",
          "focus:hover:bg-surface-hover focus:active:bg-surface-selected",
          "transition-colors duration-fast ease-out")}>
        {frame.skip.label}
      </a>

      {/* B7: the tab bar, phone only; hides while typing. Placed before content so Tab meets navigation first. */}
      <FrameTabs items={frame.nav} onGo={go} working={working} typing={typing} />

      {/* B8: the side bar, desk only. A 64 px rail from 1024 to 1279 px. */}
      <aside aria-label="Main" className="sticky top-0 z-10 hidden h-dvh shrink-0 flex-col border-r border-border bg-side lg:flex lg:w-side-bar-rail side:w-side-bar">
        <div className={cx("flex shrink-0 items-center justify-center side:h-top-bar side:flex-row side:justify-between side:pl-6 side:pr-3", sideAway ? "h-top-bar xl:h-auto xl:flex-col xl:gap-1 xl:pb-1 xl:pt-3.5" : "h-top-bar")}>
          <span className="flex items-center gap-2.5 text-lg font-bold"><img src="/icon.svg" alt="" width={26} height={26} /><span className="hidden side:inline">AGNTI</span></span>
          <button type="button" onClick={() => pressSide.current()} aria-label={sideTitle(sideAway)} title={`${sideTitle(sideAway)} (${/Mac/.test(userAgent) ? "⌘B" : "Ctrl+B"})`} aria-expanded={!sideAway}
            className="btn hidden size-11 items-center justify-center rounded-control text-text-tertiary transition-colors duration-fast ease-out hover:bg-surface-selected hover:text-text pointer-fine:size-9 xl:inline-flex">
            <PanelLeft aria-hidden className="size-4" strokeWidth={1.75} />
          </button>
        </div>
        <div className="shrink-0 px-2 pb-1 side:px-3"><FindButton mac={/Mac|iPhone|iPad/.test(userAgent)} onPress={() => setPalette(true)} /></div>
        <FrameSideNav items={dayPage === null ? frame.nav : frame.nav.map((item) => ({ ...item, current: false }))} onGo={go} working={working}
          quiet={[...dayPages(dayPage), ...quietNav.filter((q) => q.id !== "search" && q.id !== "system")]} onQuiet={openQuiet} />
        <SideLists lists={lists} project={!unknown && !systemOpen && tab === "projects" ? projectId : null} chat={tab === "chat" && !systemOpen ? conversation : null}
          onProject={openProject} onProjects={() => go("projects")} onAddProject={() => { go("projects"); setAdding(true); }} onChat={(id) => openAddress(`/chat/${id}`)} onNewChat={() => askAnew()} />
        <NowPanel onOpen={openWork} onAll={() => go("work")} tell={(words) => setToast({ id: Date.now(), text: words, error: true })} />
        <div className="mt-auto flex shrink-0 flex-col gap-1 border-t border-border p-2 side:flex-row side:px-3">
          <button type="button" onClick={() => openSystem()} title="System" aria-current={systemOpen ? "page" : undefined}
            className={cx("btn flex h-11 flex-1 items-center justify-center gap-2 rounded-control px-3 text-sm transition-colors duration-fast ease-out pointer-fine:side:h-9 side:justify-start",
              systemOpen ? "bg-surface-selected font-medium text-text" : "text-text-secondary hover:bg-surface-hover hover:text-text active:bg-surface-selected")}>
            <Settings aria-hidden className="size-5 shrink-0 side:size-4" strokeWidth={1.75} /><span className="sr-only side:not-sr-only">System</span>
          </button>
          <div className="hidden flex-1 side:block">
            <span className="relative inline-flex w-full">
              <button type="button" onClick={openAccountControl} aria-label={frame.header.accountLabel}
                className="btn flex h-11 w-full items-center gap-2 rounded-control px-3 text-left text-sm text-text-secondary pointer-fine:h-9 transition-colors duration-fast ease-out hover:bg-surface-hover hover:text-text active:bg-surface-selected"><User aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />Account</button>
              {frame.header.accountAttention && (
                <span aria-hidden className="pointer-events-none absolute right-2 top-2 size-2 rounded-pill bg-attention" />
              )}
            </span>
          </div>
          <div className="side:hidden flex justify-center">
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
        <header className={cx("sticky top-0 z-10 pt-[env(safe-area-inset-top)] transition-[border-color] duration-fast border-b bg-canvas",
          scrolled ? "border-border" : "border-transparent")}>
          <div className="flex items-center gap-2 pl-gutter pr-3 lg:pr-gutter">
          <div className="flex h-top-bar min-w-0 flex-1 items-center gap-2">
            <span className={cx("text-lg truncate transition-opacity duration-fast",
              scrolledTitle ? "opacity-100" : "opacity-0")}>{unknown ? NOT_FOUND_TITLE : frame.title}</span>
            {frame.header.updated !== null && (
              <span className="truncate text-xs text-text-tertiary">{frame.header.updated}</span>
            )}
          </div>
          {desk ? (
            <>
              <Button look="quiet" icon={Mic} onClick={() => { closeCapture(); setRecordFor(pageProject === null ? {} : { project: pageProject }); frontPanel("Record a meeting"); }}>Record</Button>
              <Button look="quiet" icon={Plus} label={frame.header.addNote.label} onClick={() => openCapture(pageProject)}>Note</Button>
              {isBeside && <button type="button" onClick={() => pressBeside.current()} aria-pressed={besideShown} title={`${besideTitle(besideShown)} (${/Mac/.test(userAgent) ? "⌘J" : "Ctrl+J"})`}
                className={cx("btn inline-flex h-11 items-center gap-2 rounded-pill px-4 pointer-fine:h-9 text-sm font-medium transition-colors duration-fast ease-out", besideShown ? "bg-surface-selected text-text hover:bg-surface-hover" : "bg-action text-action-text hover:bg-action-hover active:bg-action-pressed")}>
                <MessageSquare aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />{BESIDE_LABEL}
              </button>}
            </>
          ) : (
            <>
              {share === null && <IconButton icon={Search} label={frame.header.search.label} onClick={() => openSearch()} />}
              {phoneAction.kind === "add-project" && <IconButton icon={FolderPlus} label={phoneAction.label} onClick={() => setAdding(true)} disabled={phoneAction.disabled} why={phoneAction.why ?? undefined} />}
              <IconButton icon={Plus} label={frame.header.addNote.label} onClick={() => openCapture()} />
              <button type="button" aria-label={frame.header.accountLabel} onClick={openAccountControl}
                className="relative flex size-tap min-h-tap items-center justify-center rounded-control transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected">
                <span className="flex size-8 items-center justify-center rounded-pill bg-action text-action-text">
                  <User aria-hidden className="size-4" strokeWidth={2.25} />
                </span>
                {frame.header.accountAttention && (
                  <span aria-hidden className="pointer-events-none absolute right-1 top-1 size-2 rounded-pill bg-attention" />
                )}
              </button>
            </>
          )}
          </div>
          <RecorderStrip here={recordingOpen ?? null} />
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
                <ShareNote state={frame.content.state} online={frame.online} offlineWhy={frame.offlineWhy} onDontKeep={dontKeepShared} onOpenItem={openSharedItem} />
              </ScreenGuard>
            ) : (
              <>
                {frame.content.tab === "today" && <ScreenGuard onToday={goToday}>{calendarOpen ? <CalendarPage /> : mailOpen ? <MailPage /> : <Today onStart={openStart} refreshKey={projectRefresh}
                  onAsk={() => askAnew()} />}</ScreenGuard>}
                {frame.content.tab === "chat" && <ScreenGuard onToday={goToday}><Chat open={chatOpen} onOpened={() => { setChatOpen(null); if (readChatLink(window.location.pathname) !== null) replaceAddress("/chat"); }} onStart={openStart} onWeb={openWebJob} onAis={() => openSystem("ais")} onKeep={keepAnswer} notice={toast} onNoticeGone={() => setToast(null)} refreshKey={projectRefresh} /></ScreenGuard>}
                {frame.content.tab === "projects" && (projectId !== null ? (
                  <ScreenGuard onToday={goToday}>
                    <ProjectPage
                      id={projectId}
                      refreshKey={projectRefresh}
                      onBack={() => go("projects")}
                      onAsk={(project) => askAnew({ id: project.id, name: project.name })}
                      onNewJob={!runsJobs ? undefined : (name) => {
                        setNewJobFor(name);
                        setNewJob(true);
                        frontPanel("New job");
                      }}
                      onAddNote={(project) => openCapture(project)}
                      onBringIn={(project) => openBringIn(project.id)}
                      onFind={(project) => openSearch(project)}
                      onOpenItem={openItem}
                    />
                  </ScreenGuard>
                ) : (
                  <ScreenGuard onToday={goToday}><Projects adding={adding} onAdding={setAdding} onOpenProject={openProject} onStart={openStart} refreshKey={projectRefresh}
                    onAskAll={() => askAnew()} /></ScreenGuard>
                ))}
                {frame.content.tab === "work" && <ScreenGuard onToday={goToday}>{buildOpen !== null ? <ChangePage id={buildOpen} /> : compareOpen !== null ? <ComparePage id={compareOpen} /> : recordingOpen !== undefined ? <RecordingsPage id={recordingOpen} /> : <Work key={workVersion} focus={workFocus} onAsk={() => askAnew()} />}</ScreenGuard>}
              </>
            )}
          </div>
          <ScreenGuard onToday={goToday}>
            <SearchPanel key={`${searchVersion}:${searchProject?.id ?? "all"}`} open={searching} project={searchProject} ask={searchAsk} onClose={() => setSearching(false)} onOpenProject={openProject} />
          </ScreenGuard>
        </div>
      </div>

      {/* B10: the account sheet: the person button on a phone, Account in the side bar on a desk. */}
      {(
        <>
          <ScreenGuard onToday={goToday}>
            <AccountSheet
              title="Account"
              open={account}
              onClose={() => setAccount(false)}
              rows={accountRowsForView}
              row={accountRow}
              onRow={openAccountRow}
              onCloseRow={() => setAccountRow(null)}
              about={about.reply}
              aboutSkeleton={aboutSkeleton}
              theme={theme}
              onTheme={pickTheme}
              factory={{
                error: factory.error,
                line: builtLine !== null ? builtLine : null,
                skeleton: factorySkeleton,
                onRetry: () => { void factory.reload(); },
                onOpen: openFactory,
              }}
              device={{
                userAgent,
                onPasskeySetup: () => { setAccountRow(null); setPasskeySetup(true); },
                onSignOut: () => { void signOut(); },
                signOutDisabled: frame.signOut.disabled,
                signOutWhy: frame.signOut.why ?? null,
              }}
            />
          </ScreenGuard>
          <ScreenGuard onToday={goToday}>
            <PasskeySetupSheet open={passkeySetup} onClose={() => setPasskeySetup(false)}
              onAdd={async (name) => {
                const { addPasskey } = await import("./passkey-api.ts");
                await addPasskey(name);
                setProjectRefresh((n) => n + 1);
              }} />
          </ScreenGuard>
          <ScreenGuard onToday={goToday}>
            <InstallHintSheet control={installHint} />
          </ScreenGuard>
          <ScreenGuard onToday={goToday}>
            <BeingBuiltSheet open={beingBuilt} reply={factory.reply} loading={factory.loading}
              error={factory.error} onClose={closeFactory} initialFactory={factoryChoice}
              onRetry={() => { void factory.reload(); }} />
          </ScreenGuard>
          <ScreenGuard onToday={goToday}>
            <ShortcutsSheet open={shortcuts} onClose={() => setShortcuts(false)} />
          </ScreenGuard>
          <ScreenGuard onToday={goToday}>
            <NewJobSheet open={newJob} onClose={() => setNewJob(false)} onStart={startNewJob}
              initial={newJobAsk !== null ? { step: "edit", form: webQuestionForm(newJobAsk) }
                : newJobFor === null ? undefined : { step: "edit", form: projectSummaryForm(newJobFor) }} />
          </ScreenGuard>
          <ScreenGuard onToday={goToday}>
            <CaptureSheet open={captureOpen} project={captureProject} start={captureStart} onClose={closeCapture} onSaved={noteSaved} />
          </ScreenGuard>
          <ScreenGuard onToday={goToday}>
            <CaptureSheet open={keeping !== null} answer={keeping} onClose={() => setKeeping(null)} onSaved={noteSaved} />
          </ScreenGuard>
          <ScreenGuard onToday={goToday}>
            <RecordSheet open={recordFor !== null} from={recordFor} onClose={() => setRecordFor(null)} />
          </ScreenGuard>
          <ScreenGuard onToday={goToday}>
            <BringInSheet open={bringIn !== null} projectId={bringIn?.projectId ?? null} onClose={() => setBringIn(null)}
              onSaved={() => setProjectRefresh((n) => n + 1)} />
          </ScreenGuard>
          <ScreenGuard onToday={goToday}>
            <ItemReader open={itemId !== null} id={itemId} onClose={closeItem} />
          </ScreenGuard>
          <ScreenGuard onToday={goToday}>
            <Palette open={palette} onClose={() => setPalette(false)} onRun={runPalette} />
          </ScreenGuard>
          <div id={DESK_PANELS_ID} className="contents" />
          {besideShown && (
            <aside aria-label="Ask" className="beside sticky top-0 h-dvh w-beside shrink-0 overflow-y-auto border-l border-border bg-canvas">
              <ScreenGuard onToday={goToday}>
                <Chat key={besideTurn} beside={{ onWhole: () => moveToTab("chat", true), onClose: () => keepBeside(false) }} onStart={openStart} onWeb={openWebJob} onAis={() => openSystem("ais")} onKeep={keepAnswer} refreshKey={projectRefresh} />
              </ScreenGuard>
            </aside>
          )}
        </>
      )}
      <Toast toast={frame.toast.visible && !chatShown ? toast : null} onGone={() => setToast(null)} />
    </div>
  );
}

