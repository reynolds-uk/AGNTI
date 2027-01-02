// Parts of the app that are not needed for the first screen load only when they are opened.
import type { BuildingView, SaidBefore } from "./building-model.ts";
import { BUILDING_CODE } from "./building-model.ts";
import { useEffect, useRef, useState } from "react";
import { ErrorState, Page, SkeletonRows, useShowSkeleton } from "./ui.tsx";
import { replaceAddress } from "./address.ts";
import { partIsGone } from "./newer.ts";
import { Sheet } from "./overlays.tsx";
import { BRING_IN_TITLE } from "./start-words.ts";
import { START_TITLE } from "./start-model.ts";
import { TWO_WEEKS } from "./calendar-model.ts";
import { WAITING_TITLE } from "./mail-model.ts";
import { RECORDINGS_TITLE, RECORD_MEETING } from "./recordings-model.ts";
import type { RecordFor } from "./record-start.ts";
import { ITEM_READER_TITLE, itemAddress } from "./item-reader-model.ts";
import type { ChosenNote } from "./job-notes-model.ts";
import type { PaletteAction } from "./palette-model.ts";
import type { AttentionState } from "./system-pulse-model.ts";
import type { AccountAttention } from "./account-attention-model.ts";

const loadGallery = () => import("./gallery/index.tsx");
const loadSystem = () => import("./system.tsx");
const loadPalette = () => import("./palette.tsx");
const loadItemReader = () => import("./item-reader.tsx");
const loadModelRules = () => import("./rules.tsx");
const loadWorkers = () => import("./workers.tsx");
const loadSchedules = () => import("./schedules.tsx");
const loadPhoneNotices = () => import("./phone-notices.tsx");
const loadPasskeySetup = () => import("./passkey-setup.tsx");
const loadBringIn = () => import("./bring-in.tsx");
const loadChooseNotes = () => import("./choose-notes.tsx");
const loadChooseAi = () => import("./ais-choose.tsx");
const loadChats = () => import("./chats.tsx");
const loadChangePage = () => import("./change-page.tsx");
const loadCompare = () => import("./compare.tsx");
const loadCalendarPage = () => import("./calendar-page.tsx");
const loadMailPage = () => import("./mail-page.tsx");
const loadRecordings = () => import("./recordings.tsx");
const loadRecordSheet = () => import("./record-sheet.tsx");
const loadStart = () => import("./start.tsx");
const loadBuilding = () => import("./building.tsx");
const loadMarkedWrong = () => import("./marked-wrong.tsx");

/** The parts that are here already. A page whose part is among them is drawn at once. */
const HERE = new Map<unknown, unknown>();
async function fetchPart<M>(load: () => Promise<M>): Promise<M> { const part = await load(); HERE.set(load, part); return part; }

/** In the order they are likely to be wanted. What a key or the find box opens comes first. */
const SOON: readonly (() => Promise<unknown>)[] = [loadPalette, loadItemReader, loadSystem, loadChooseAi, loadCalendarPage, loadMailPage, loadBuilding, loadSchedules, loadChats, loadRecordSheet, loadRecordings, loadBringIn, loadCompare, loadChangePage];
/** The rest of the app is fetched one part after another once the first screen stands, so that no page opens with a wait. */
export function loadSoon(): () => void {
  let on = true;
  const timer = setTimeout(() => { void (async () => { for (const load of SOON) { if (!on) return; await fetchPart(load).catch(() => undefined); } })(); }, 600);
  return () => { on = false; clearTimeout(timer); };
}

type LazyState<M> =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; module: M };

function useLazyModule<M>(load: () => Promise<M>, active: boolean) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<LazyState<M>>(() => (HERE.has(load) ? { status: "ready", module: HERE.get(load) as M } : { status: "idle" }));

  useEffect(() => {
    if (!active) return;
    let live = true;
    setState((previous) => (previous.status === "ready" ? previous : { status: "loading" }));
    void fetchPart(load)
      .then((module) => {
        if (live) setState({ status: "ready", module });
      })
      .catch(() => {
        // After an update the part has another name. The page is loaded anew then, unless something is typed.
        void partIsGone().then((loading) => { if (live && !loading) setState({ status: "error" }); });
      });
    return () => {
      live = false;
    };
  }, [active, attempt, load]);

  // One that is opened by a press was drawn shut before its part came.
  const now: LazyState<M> = state.status !== "ready" && HERE.has(load) ? { status: "ready", module: HERE.get(load) as M } : state;
  return { state: now, retry: () => setAttempt((n) => n + 1) };
}

/** The design system's skeleton, shown only when a load lasts long enough to see. */
function Loading({ label, rows = 3 }: { label: string; rows?: number }) {
  const show = useShowSkeleton(true);
  if (!show) return null;
  return <SkeletonRows rows={rows} label={label} />;
}

/** One plain line and Retry when a later part of the app cannot be fetched. */
function LoadFailed({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <ErrorState
      title={`Couldn't load ${what}`}
      reason="Check your connection and try again."
      onRetry={onRetry}
    />
  );
}

/** Before the first answer: the shell's shape, not a blank page (B15). */
export function ShellLoading({ label }: { label: string }) {
  const show = useShowSkeleton(true);
  if (!show) return null;
  return (
    <div className="mx-auto max-w-reading px-gutter pt-top-bar">
      <div className="mt-6"><SkeletonRows label={label} /></div>
    </div>
  );
}

/** The gallery loads only at /gallery, so its made-up data never weighs on the app. */
export function Gallery() {
  const { state, retry } = useLazyModule(loadGallery, true);
  if (state.status === "ready") {
    const Component = state.module.Gallery;
    return <Component />;
  }
  if (state.status === "error") {
    return (
      <Page title="Gallery">
        <LoadFailed what="the gallery" onRetry={retry} />
      </Page>
    );
  }
  return <ShellLoading label="Loading the gallery" />;
}

/** The System screen loads the first time it is opened. */
export function System() {
  const { state, retry } = useLazyModule(loadSystem, true);
  if (state.status === "ready") {
    const Component = state.module.System;
    return <Component />;
  }
  return (
    <Page title="System">
      {state.status === "error"
        ? <LoadFailed what="the system status" onRetry={retry} />
        : <Loading label="Loading the system status" rows={5} />}
    </Page>
  );
}

/** The command palette loads the first time it is opened. */
export function Palette({ open, onClose, onRun }: {
  open: boolean;
  onClose: () => void;
  onRun: (action: PaletteAction) => void;
}) {
  const { state, retry } = useLazyModule(loadPalette, open);
  if (state.status === "ready") {
    const Component = state.module.Palette;
    return <Component open={open} onClose={onClose} onRun={onRun} />;
  }
  if (!open) return null;
  return (
    <Sheet open title="Find or do anything" onClose={onClose}>
      {state.status === "error"
        ? <LoadFailed what="the find box" onRetry={retry} />
        : <Loading label="Loading the find box" rows={3} />}
    </Sheet>
  );
}

/** The item reader loads the first time an item is opened. */
export function ItemReader({ open, id, itemId, onClose, now }: {
  open: boolean;
  id?: number | null;
  itemId?: number | null;
  onClose: () => void;
  now?: Date;
}) {
  const { state, retry } = useLazyModule(loadItemReader, open);
  if (state.status === "ready") {
    const Component = state.module.ItemReader;
    return <Component open={open} id={id} itemId={itemId} onClose={onClose} now={now} />;
  }
  if (!open) return null;
  return (
    <Sheet open title={ITEM_READER_TITLE} onClose={onClose} byAddress>
      {state.status === "error"
        ? <LoadFailed what="the item" onRetry={retry} />
        : <Loading label="Loading the item" rows={3} />}
    </Sheet>
  );
}

/** Closes the reader and takes its number out of the address. */
export function closeItem(): void {
  if (typeof window === "undefined") return;
  const next = itemAddress(window.location.pathname, window.location.search, null);
  replaceAddress(`${next}${window.location.hash}`);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

/** The account sheet's model rules load when the sheet opens. */
export function ModelRules() {
  const { state, retry } = useLazyModule(loadModelRules, true);
  if (state.status === "ready") {
    const Component = state.module.ModelRules;
    return <Component />;
  }
  return state.status === "error"
    ? <LoadFailed what="the model rules" onRetry={retry} />
    : <Loading label="Loading the model rules" rows={2} />;
}

/** The account sheet's workers load when the sheet opens. */
export function Workers() {
  const { state, retry } = useLazyModule(loadWorkers, true);
  if (state.status === "ready") {
    const Component = state.module.Workers;
    return <Component />;
  }
  return state.status === "error"
    ? <LoadFailed what="the workers" onRetry={retry} />
    : <Loading label="Loading the workers" rows={2} />;
}

/** The account sheet's marked-wrong notes load when the sheet opens. */
export function MarkedWrong() {
  const { state, retry } = useLazyModule(loadMarkedWrong, true);
  if (state.status === "ready") {
    const Component = state.module.MarkedWrong;
    return <Component />;
  }
  return state.status === "error"
    ? <LoadFailed what="what you marked wrong" onRetry={retry} />
    : <Loading label="Loading what you marked wrong" rows={2} />;
}

/** The account sheet's schedules load when the sheet opens. */
export function SchedulesSection() {
  const { state, retry } = useLazyModule(loadSchedules, true);
  if (state.status === "ready") {
    const Component = state.module.SchedulesSection;
    return <Component />;
  }
  return state.status === "error"
    ? <LoadFailed what="the schedules" onRetry={retry} />
    : <Loading label="Loading the schedules" rows={2} />;
}

/** Notices on this device load when the account sheet's row opens. */
export function PhoneNotices() {
  const { state, retry } = useLazyModule(loadPhoneNotices, true);
  if (state.status === "ready") {
    const Component = state.module.PhoneNotices;
    return <Component />;
  }
  return state.status === "error"
    ? <LoadFailed what="the phone notices" onRetry={retry} />
    : <Loading label="Loading the phone notices" rows={1} />;
}

/** Passkey set-up loads only when the device sheet asks for it. */
export function PasskeySetupSheet({ open, onClose, onAdd }: {
  open: boolean;
  onClose: () => void;
  onAdd: (name: string) => Promise<void>;
}) {
  const { state, retry } = useLazyModule(loadPasskeySetup, open);
  if (state.status === "ready") {
    const Component = state.module.PasskeySetupSheet;
    return <Component open={open} onClose={onClose} onAdd={onAdd} />;
  }
  if (!open) return null;
  return (
    <Sheet open title="This device" onClose={onClose}>
      {state.status === "error"
        ? <LoadFailed what="the device set-up" onRetry={retry} />
        : <Loading label="Loading the device set-up" rows={2} />}
    </Sheet>
  );
}

/** Bringing in notes loads only when it is opened. */
export function BringInSheet({ open, onClose, projectId, onSaved }: {
  open: boolean;
  onClose: () => void;
  projectId?: number | null;
  onSaved?: () => void;
}) {
  const { state, retry } = useLazyModule(loadBringIn, open);
  if (state.status === "ready") {
    const Component = state.module.BringInSheet;
    return <Component open={open} onClose={onClose} projectId={projectId} onSaved={onSaved} />;
  }
  if (!open) return null;
  return (
    <Sheet open title={BRING_IN_TITLE} onClose={onClose}>
      {state.status === "error"
        ? <LoadFailed what="bringing in notes" onRetry={retry} />
        : <Loading label="Loading bringing in notes" rows={2} />}
    </Sheet>
  );
}

/** The sheet that chooses the notes a job may read loads the first time it is opened. */
export function ChooseNotesSheet({ open, chosen, onAdd, onTakeOut, onClose }: {
  open: boolean;
  chosen: readonly ChosenNote[];
  onAdd: (note: ChosenNote) => void;
  onTakeOut: (id: number) => void;
  onClose: () => void;
}) {
  const { state, retry } = useLazyModule(loadChooseNotes, open);
  if (state.status === "ready") {
    const Component = state.module.ChooseNotesSheet;
    return <Component open={open} chosen={chosen} onAdd={onAdd} onTakeOut={onTakeOut} onClose={onClose} />;
  }
  if (!open) return null;
  return (
    <Sheet open title="Choose notes" onClose={onClose}>
      {state.status === "error"
        ? <LoadFailed what="the notes to choose from" onRetry={retry} />
        : <Loading label="Loading the notes to choose from" rows={3} />}
    </Sheet>
  );
}

/** The sheet that chooses who answers Chat loads the first time it is opened. */
export function ChooseAiSheet({ open, onClose, onChanged, onMore }: { open: boolean; onClose: () => void; onChanged: () => void; onMore?: () => void }) {
  const { state, retry } = useLazyModule(loadChooseAi, open);
  if (state.status === "ready") {
    const Component = state.module.ChooseAi;
    return <Component open={open} onClose={onClose} onChanged={onChanged} onMore={onMore} />;
  }
  if (!open) return null;
  return (
    <Sheet open title="Who answers Chat" onClose={onClose}>
      {state.status === "error" ? <LoadFailed what="your AIs" onRetry={retry} /> : <Loading label="Loading your AIs" rows={3} />}
    </Sheet>
  );
}

/** The kept conversations load the first time they are opened. */
export function ChatsSheet(props: { open: boolean; beside?: boolean; stamp?: string; current: string; onClose: () => void; onOpen: (id: string) => Promise<void>; onDeleted: (id: string) => void }) {
  const { state, retry } = useLazyModule(loadChats, props.open);
  if (state.status === "ready") {
    const Component = state.module.ChatsSheet;
    return <Component {...props} />;
  }
  if (!props.open) return null;
  // Beside a conversation it comes when it is there, and keeps its place meanwhile.
  if (props.beside) return <div className="w-72 shrink-0" />;
  return (
    <Sheet open title="Conversations" onClose={props.onClose}>
      {state.status === "error" ? <LoadFailed what="your conversations" onRetry={retry} /> : <Loading label="Loading your conversations" rows={4} />}
    </Sheet>
  );
}

/** One change to a project's code. */
export function ChangePage({ id }: { id: string }) {
  const { state, retry } = useLazyModule(loadChangePage, true);
  if (state.status === "ready") {
    const Component = state.module.ChangePage;
    return <Component id={id} />;
  }
  return <Page title="A change">{state.status === "error" ? <LoadFailed what="the change" onRetry={retry} /> : <Loading label="Loading the change" rows={4} />}</Page>;
}

/** One task for several AIs. */
export function ComparePage({ id }: { id: string }) {
  const { state, retry } = useLazyModule(loadCompare, true);
  if (state.status === "ready") {
    const Component = state.module.ComparePage;
    return <Component id={id} />;
  }
  return <Page title="Compare AIs">{state.status === "error" ? <LoadFailed what="the comparison" onRetry={retry} /> : <Loading label="Loading the comparison" rows={4} />}</Page>;
}

/** The recordings, or one of them. */
export function RecordingsPage({ id }: { id: string | null }) {
  const { state, retry } = useLazyModule(loadRecordings, true);
  if (state.status === "ready") {
    const Component = state.module.RecordingsPage;
    return <Component id={id} />;
  }
  return <Page title={RECORDINGS_TITLE}>{state.status === "error" ? <LoadFailed what="your recordings" onRetry={retry} /> : <Loading label="Loading your recordings" rows={4} />}</Page>;
}

/** Before a recording. */
export function RecordSheet({ open, from, onClose }: { open: boolean; from: RecordFor | null; onClose: () => void }) {
  const { state, retry } = useLazyModule(loadRecordSheet, open);
  if (state.status === "ready") {
    const Component = state.module.RecordSheet;
    return <Component open={open} from={from} onClose={onClose} />;
  }
  if (!open) return null;
  return <Sheet open title={RECORD_MEETING} onClose={onClose}>{state.status === "error" ? <LoadFailed what="recording" onRetry={retry} /> : <Loading label="Loading" rows={2} />}</Sheet>;
}

/** The first set-up, a page of its own. */
export function StartPage({ onLeave }: { onLeave: (to: string) => void }) {
  const { state, retry } = useLazyModule(loadStart, true);
  if (state.status === "ready") {
    const Component = state.module.StartPage;
    return <Component onLeave={onLeave} />;
  }
  return <Page title={START_TITLE}>{state.status === "error" ? <LoadFailed what="the set-up" onRetry={retry} /> : <Loading label="Loading the set-up" rows={5} />}</Page>;
}

/** The next two weeks. */
export function CalendarPage() {
  const { state, retry } = useLazyModule(loadCalendarPage, true);
  if (state.status === "ready") {
    const Component = state.module.CalendarPage;
    return <Component />;
  }
  return <Page title={TWO_WEEKS}>{state.status === "error" ? <LoadFailed what="your calendar" onRetry={retry} /> : <Loading label="Loading your calendar" rows={6} />}</Page>;
}

/** Everybody who is waiting for an answer. */
export function MailPage() {
  const { state, retry } = useLazyModule(loadMailPage, true);
  if (state.status === "ready") {
    const Component = state.module.MailPage;
    return <Component />;
  }
  return <Page title={WAITING_TITLE}>{state.status === "error" ? <LoadFailed what="your mail" onRetry={retry} /> : <Loading label="Loading your mail" rows={6} />}</Page>;
}

/** Asking for a change to a project's code, from Chat. */
export function BuildFromChat(props: { open: boolean; start: string; said: SaidBefore[]; projectId: number | null; onClose: () => void }) {
  const { state, retry } = useLazyModule(loadBuilding, props.open);
  if (state.status === "ready") {
    const Component = state.module.BuildFromChat;
    return <Component {...props} />;
  }
  if (!props.open) return null;
  return (
    <Sheet open title="New change" onClose={props.onClose}>
      {state.status === "error" ? <LoadFailed what="building" onRetry={retry} /> : <Loading label="Loading" rows={4} />}
    </Sheet>
  );
}

/** Saying where a project's code is, from Chat. */
export function CodeFromChat(props: { open: boolean; into: { id: number; name: string } | null; onClose: () => void; onView: (v: BuildingView) => void; onAdded: (project: { id: number; name: string }) => void }) {
  const { state, retry } = useLazyModule(loadBuilding, props.open);
  if (state.status === "ready") {
    const Component = state.module.CodeFromChat;
    return <Component {...props} />;
  }
  if (!props.open) return null;
  return (
    <Sheet open title={BUILDING_CODE} onClose={props.onClose}>
      {state.status === "error" ? <LoadFailed what="your code" onRetry={retry} /> : <Loading label="Loading" rows={4} />}
    </Sheet>
  );
}

/** What System's overview would say needs a look, or null; read at most once a minute and never blocking a screen. */
export function useAccountAttention(active: boolean): AccountAttention | null {
  const [attention, setAttention] = useState<AccountAttention | null>(null);
  const state = useRef<AttentionState | null>(null);

  useEffect(() => {
    if (!active) return;
    let live = true;
    let timer: number | undefined;
    let pulse: typeof import("./system-pulse-model.ts") | null = null;
    let api: typeof import("./system-api.ts") | null = null;
    let model: typeof import("./account-attention-model.ts") | null = null;
    const pageVisible = () => typeof document === "undefined" || document.visibilityState !== "hidden";
    const clear = () => {
      if (timer !== undefined) {
        window.clearTimeout(timer);
        timer = undefined;
      }
    };
    let schedule = () => {};
    const read = async () => {
      const currentPulse = pulse;
      const currentApi = api;
      const currentModel = model;
      if (!live || !pageVisible() || !currentPulse || !currentApi || !currentModel || state.current === null) return;
      if (!currentPulse.attentionDue(state.current, Date.now())) return;
      state.current = currentPulse.attentionStart(state.current, Date.now());
      try {
        const next = await currentApi.getSystem();
        if (!live || state.current === null) return;
        const found = currentModel.accountAttention(next, new Date());
        state.current = currentPulse.attentionFinish(state.current, Date.now(), found !== null, true);
        setAttention(found);
      } catch {
        if (!live || state.current === null) return;
        state.current = currentPulse.attentionFinish(state.current, Date.now(), false, false);
        // Nothing is known after a reading that failed, so nothing is claimed.
        setAttention(null);
      }
      schedule();
    };
    schedule = () => {
      clear();
      if (!live || !pageVisible() || !pulse || state.current === null) return;
      const wait = pulse.attentionWaitMs(state.current, Date.now());
      if (wait === null) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        void read();
      }, wait);
    };
    const onVisibility = () => {
      if (!pageVisible()) clear();
      else schedule();
    };
    document.addEventListener("visibilitychange", onVisibility);
    void Promise.all([
      import("./system-pulse-model.ts"),
      import("./system-api.ts"),
      import("./account-attention-model.ts"),
    ]).then(([p, a, m]) => {
      if (!live) return;
      pulse = p;
      api = a;
      model = m;
      state.current = state.current ?? p.initialAttention();
      schedule();
    }).catch(() => undefined);
    return () => {
      live = false;
      clear();
      if (pulse && state.current !== null) state.current = pulse.attentionAbandon(state.current);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [active]);

  return attention;
}
