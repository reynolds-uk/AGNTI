// One project's own page: its name and life, what is due, what changed and what is running.
// Design: one primary action, Ask; Note, Job, Find and Rename are quiet.
// Design: the back control and Rename share the top line, and the actions stay on one row, each at least 44 px high.
// Design: Due, Recent and Jobs each show their true count, cap at five rows and offer Show all.
// Design: long project and row titles wrap to two lines; every date goes through dates.ts.
// Design: saving a note to the project reads the page again without leaving it.
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, MessageSquare, Plus, Search } from "lucide-react";
import { ChevronRight, FileUp } from "lucide-react";
import { signedOut } from "./signed-out.ts";
import { ProjectBrief } from "./project-brief.tsx";
import { ProjectCalendar } from "./calendar-project.tsx";
import { parseBrief } from "./project-brief-model.ts";
import { JobDetailSheet } from "./job-detail.tsx";
import { Toast } from "./overlays.tsx";
import type { ToastMessage } from "./overlays.tsx";
import { answerApproval, redirectJob, stopJob } from "./work-api.ts";
import type { ApprovalAnswer } from "./work-api.ts";
import { nextStep } from "./approve-flow.ts";
import type { FlowState } from "./approve-flow.ts";
import { approveWithPasskey } from "./passkey-api.ts";
import { passkeysAvailable } from "./passkey.ts";
import { frontPanel } from "./panel-room.ts";
import {
  Button,
  ErrorState,
  IconButton,
  ListGroup,
  ListRow,
  Page,
  SectionHeader,
  SkeletonRows,
  StatusPill,
  Tag,
  useOnline,
  useMedia,
} from "./ui.tsx";
import { BESIDE_QUERY } from "./desk-model.ts";
import {
  PROJECT_PAGE_ADD_NOTE_ARIA_LABEL,
  PROJECT_PAGE_ADD_NOTE_LABEL,
  PROJECT_PAGE_ASK_ARIA_LABEL,
  PROJECT_PAGE_ASK_LABEL,
  PROJECT_PAGE_BACK_ARIA_LABEL,
  PROJECT_PAGE_BACK_LABEL,
  PROJECT_PAGE_EMPTY_BODY,
  PROJECT_PAGE_EMPTY_TITLE,
  PROJECT_PAGE_FIND_ARIA_LABEL,
  PROJECT_PAGE_LOADING_LABEL,
  PROJECT_PAGE_NEW_JOB_ARIA_LABEL,
  PROJECT_PAGE_NEW_JOB_LABEL,
  PROJECT_PAGE_OFFLINE_WHY,
  PROJECT_PAGE_OPEN_ITEM_LABEL,
  PROJECT_PAGE_OPEN_JOB_LABEL,
  PROJECT_PAGE_RETRY_LABEL,
  PROJECT_PAGE_TAB_TITLE,
  PROJECTS_TAB_TITLE,
  parseProjectPageReply,
  projectJobLineWords,
  projectPageAnnouncement,
  projectPageRowAction,
  projectPageSurface,
  renameProjectInPageReply,
} from "./project-page-model.ts";
import type {
  ProjectPageExpanded,
  ProjectPageGroup,
  ProjectPageLine,
} from "./project-page-model.ts";
import { PROJECT_PAGE_BAD_DATA_REASON } from "./project-page-words.ts";
import type { ProjectItem } from "./projects-model.ts";
import type { JobRow } from "./work-model.ts";
import { BRING_IN_TITLE } from "./start-words.ts";
import { SampleNotice } from "./sample.tsx";
import { SAMPLE_TAKEN_OUT, holdsSample } from "./sample-model.ts";
import { ProjectRenameSheet } from "./project-rename.tsx";
import { PROJECT_RENAME_LABEL, PROJECT_RENAME_SAVED } from "./project-rename-model.ts";
import { renameCaptureProject } from "./capture-model.ts";
import { keepLastGood, readLastGood } from "./last-good.ts";
import { isOfflineFailure, staleWords } from "./last-good-model.ts";
import type { LastGoodEntry } from "./last-good-model.ts";
import { useShownLoading } from "./use-shown-loading.ts";
import { plainReason, statusReason } from "./went-wrong.ts";

export interface ProjectPageProps {
  id: number;
  onBack?: () => void;
  onAsk?: (project: { id: number; name: string }) => void;
  onNewJob?: (projectName: string) => void;
  onAddNote?: (project: { id: number; name: string }) => void;
  /** Which project is in view once it can be read, and null when the page is left: what is kept meanwhile is for that project. */
  onShown?: (project: { id: number; name: string } | null) => void;
  /** Opens the Bring in notes sheet with this project already chosen. */
  onBringIn?: (project: { id: number; name: string }) => void;
  onFind?: (project: { id: number; name: string }) => void;
  /** Opens an item from a Due or Recent row in the item reader. */
  onOpenItem?: (id: number) => void;
  /** Opens a job from a Jobs row; when omitted the page shows the job's detail itself. */
  onOpenJob?: (id: string) => void;
  /** Changes when a note saved to this project means the page should read again. */
  refreshKey?: number;
  now?: Date;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function reasonFrom(data: unknown, status: number): string {
  if (isRecord(data) && typeof data.error === "string" && data.error.trim() !== "") {
    return plainReason(data.error);
  }
  return statusReason(status);
}

function itemList(data: unknown): ProjectItem[] | null {
  if (!isRecord(data) || !Array.isArray(data.items)) return null;
  return data.items as ProjectItem[];
}

export function ProjectPage({ id, onBack, onAsk, onNewJob, onAddNote, onShown, onBringIn, onFind, onOpenItem, onOpenJob, refreshKey = 0, now }: ProjectPageProps) {
  const online = useOnline();
  const asksBeside = useMedia(BESIDE_QUERY);
  const [reply, setReply] = useState<unknown>(null);
  const [fetching, setFetching] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [expanded, setExpanded] = useState<ProjectPageExpanded>({});
  const [allRecent, setAllRecent] = useState<ProjectItem[] | null>(null);
  const [loadingRecent, setLoadingRecent] = useState(false);
  const wholeRecent = useRef(false);
  wholeRecent.current = allRecent !== null;
  const shownId = useRef(id);
  shownId.current = id;
  const [recentError, setRecentError] = useState<string | null>(null);
  const [lastGood, setLastGood] = useState<LastGoodEntry | null>(() => readLastGood("project", id));
  const [offlineFailure, setOfflineFailure] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renamedNotice, setRenamedNotice] = useState("");
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [answering, setAnswering] = useState<{ id: string; answer: ApprovalAnswer } | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  useEffect(() => {
    setLastGood(readLastGood("project", id));
    setOfflineFailure(false);
    setReply(null);
    setRenameOpen(false);
    setRenamedNotice("");
    setSelectedJobId(null);
    setAnswering(null);
    setToast(null);
    setExpanded({});
    setAllRecent(null);
  }, [id]);

  useEffect(() => {
    if (!online) {
      setOfflineFailure(true);
      setFetching(false);
      return;
    }
    let live = true;
    setFetching(true);
    setError(null);
    setRecentError(null);
    void fetch(`/api/projects/${encodeURIComponent(String(id))}`, { credentials: "same-origin" })
      .then(async (res) => {
        let data: unknown = null;
        try { data = await res.json(); } catch { data = null; }
        if (res.status === 401) signedOut();
        if (!res.ok) throw new Error(reasonFrom(data, res.status));
        if (live) {
          if (parseProjectPageReply(data) === null) throw new Error(PROJECT_PAGE_BAD_DATA_REASON);
          setReply(data);
          setOfflineFailure(false);
          // What was opened stays open, with what is there now.
          if (wholeRecent.current) void loadAllRecent(true);
          const kept = keepLastGood("project", data, id);
          if (kept) setLastGood(kept);
        }
      })
      .catch((cause) => {
        if (!live) return;
        if (isOfflineFailure(cause)) setOfflineFailure(true);
        else setOfflineFailure(false);
        setReply(null);
        setError(cause instanceof Error && cause.message !== ""
          ? cause.message
          : "The project could not be loaded.");
      })
      .finally(() => {
        if (live) setFetching(false);
      });
    return () => { live = false; };
  }, [id, online, attempt, refreshKey]);

  useEffect(() => {
    if (!online || !offlineFailure) return;
    const timer = window.setInterval(() => setAttempt((n) => n + 1), 15_000);
    const up = () => setAttempt((n) => n + 1);
    window.addEventListener("online", up);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", up);
    };
  }, [online, offlineFailure]);

  const cachedReply = lastGood !== null && parseProjectPageReply(lastGood.data) !== null
    ? lastGood.data
    : null;
  const offlineNow = !online || offlineFailure;
  const stale = offlineNow && lastGood !== null && cachedReply !== null
    ? { entry: lastGood, reply: cachedReply }
    : null;
  const parsedLive = parseProjectPageReply(reply);
  const hasLiveContent = parsedLive !== null && parsedLive.project.id === id;
  const loading = fetching && online && stale === null && !hasLiveContent;
  const shownLoading = useShownLoading(loading);
  const staleLineText = stale !== null ? staleWords(stale.entry.savedAt) : null;
  const canAct = online && !offlineNow;
  const replyForView = stale !== null ? stale.reply : reply;
  const shownReply = isRecord(replyForView) && allRecent !== null
    ? { ...replyForView, recent: allRecent }
    : replyForView;
  const inView = parseProjectPageReply(replyForView)?.project ?? null;
  const inViewName = inView !== null && inView.id === id ? inView.name : null;
  useEffect(() => {
    onShown?.(inViewName === null ? null : { id, name: inViewName });
    return () => onShown?.(null);
  }, [id, inViewName]);
  const anchor = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  const state = projectPageSurface({
    online: stale !== null ? true : online,
    loading: stale !== null ? false : loading,
    error: stale !== null ? null : error,
    reply: shownReply,
    now: anchor,
    expanded,
  });
  const brief = useMemo(() => (isRecord(replyForView) ? parseBrief(replyForView.brief) : null), [replyForView]);
  const jobLines: ProjectPageLine[] = state.kind === "one" || state.kind === "many"
    ? state.groups.find((group) => group.key === "jobs")?.lines ?? []
    : [];
  const selectedJob: JobRow | null = selectedJobId === null
    ? null
    : jobLines.find((line) => line.job?.id === selectedJobId)?.job ?? null;
  useEffect(() => {
    if (typeof document === "undefined") return;
    document.title = PROJECT_PAGE_TAB_TITLE;
  }, [state.kind, fetching]);
  useEffect(() => () => {
    if (typeof document !== "undefined") document.title = PROJECTS_TAB_TITLE;
  }, []);

  const renamed = (name: string) => {
    const clean = name.trim();
    if (clean === "") return;
    setReply((current: unknown) => renameProjectInPageReply(current, clean));
    setLastGood((current: LastGoodEntry | null) => {
      if (current === null) return current;
      const data = renameProjectInPageReply(current.data, clean);
      if (data === current.data) return current;
      return keepLastGood("project", data, id, current.savedAt) ?? { ...current, data };
    });
    renameCaptureProject(id, clean);
    setRenamedNotice(PROJECT_RENAME_SAVED);
    setRenameOpen(false);
  };

  const loadAllRecent = async (again = false): Promise<boolean> => {
    if (allRecent !== null && !again) return true;
    if (loadingRecent) return false;
    if (!canAct) return false;
    setLoadingRecent(true);
    setRecentError(null);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(String(id))}/items`, {
        credentials: "same-origin",
      });
      let data: unknown = null;
      try { data = await res.json(); } catch { data = null; }
      if (res.status === 401) signedOut();
      if (!res.ok) throw new Error(reasonFrom(data, res.status));
      const items = itemList(data);
      if (items === null) throw new Error("The answer from AGNTI could not be read. Try again.");
      // Another project was opened meanwhile.
      if (shownId.current !== id) return false;
      setAllRecent(items);
      return true;
    } catch (cause) {
      setRecentError(cause instanceof Error && cause.message !== ""
        ? cause.message
        : "The project's items could not be loaded.");
      return false;
    } finally {
      setLoadingRecent(false);
    }
  };

  const toggleGroup = async (group: ProjectPageGroup) => {
    if (group.expanded) {
      setExpanded((current) => ({ ...current, [group.key]: false }));
      return;
    }
    if (group.key === "recent") {
      const loaded = allRecent !== null
        || group.count <= (state.kind === "one" || state.kind === "many"
          ? (state.groups.find((entry) => entry.key === "recent")?.lines.length ?? 0)
          : 0);
      if (!loaded && !(await loadAllRecent())) return;
    }
    setExpanded((current) => ({ ...current, [group.key]: true }));
  };

  const stopOpenJob = async () => {
    if (!canAct || selectedJobId === null) return;
    await stopJob(selectedJobId);
    setSelectedJobId(null);
    setAttempt((n) => n + 1);
  };

  const redirectOpenJob = async (instruction: string) => {
    if (!canAct || selectedJobId === null) return;
    await redirectJob(selectedJobId, instruction);
  };

  const answerOpenJob = async (approvalId: string, value: ApprovalAnswer) => {
    if (!canAct) return;
    setAnswering({ id: approvalId, answer: value });
    let step: FlowState = { step: "ready" };
    try {
      const passkeys = value === "approve" ? await passkeysAvailable() : false;
      step = nextStep(step, { type: value, passkeys });
      if (step.step === "asking-passkey") {
        try {
          await approveWithPasskey(approvalId, value);
          step = nextStep(step, { type: "passkey-ok" });
          step = nextStep(step, { type: "sent" });
        } catch (err) {
          const text = err instanceof Error && err.message ? err.message : "Face ID did not work.";
          if (text === "cancelled") {
            step = nextStep(step, { type: "passkey-cancelled" });
            return;
          }
          step = nextStep(step, { type: "passkey-failed", words: text });
          if (step.step === "error") {
            setToast({ id: Date.now(), text: step.words, error: true });
          }
          return;
        }
      } else if (step.step === "sending") {
        try {
          await answerApproval(approvalId, value);
          step = nextStep(step, { type: "sent" });
        } catch (err) {
          const text = err instanceof Error && err.message ? err.message : "Couldn't answer the approval.";
          step = nextStep(step, { type: "send-failed", words: text });
          if (step.step === "error") {
            setToast({ id: Date.now(), text: step.words, error: true });
          }
          return;
        }
      }
      if (step.step === "done") setAttempt((n) => n + 1);
    } finally {
      setAnswering(null);
    }
  };

  const topLine = (withRename: boolean) => (
    <div className="-ml-4 -mr-5 -mt-2 flex items-center justify-between lg:-mr-4">
      <Button look="quiet" icon={ChevronLeft} onClick={onBack} label={PROJECT_PAGE_BACK_ARIA_LABEL}>
        {PROJECT_PAGE_BACK_LABEL}
      </Button>
      {withRename && (<span className="flex items-center">
        {asksBeside && state.kind !== "loading" && state.kind !== "offline" && state.kind !== "error" && (
          <Button look="quiet" icon={Search} label={PROJECT_PAGE_FIND_ARIA_LABEL} onClick={() => onFind?.(state.project)} disabled={!canAct} why={!canAct ? PROJECT_PAGE_OFFLINE_WHY : undefined}>Find in it</Button>
        )}
        <Button look="quiet" label={PROJECT_RENAME_LABEL}
          onClick={() => { setRenamedNotice(""); setRenameOpen(true); }}>
          {PROJECT_RENAME_LABEL}
        </Button>
      </span>)}
    </div>
  );

  // With the room for a question beside the page, Ask and Note stand in the bar above it already.
  const actions = (project: { id: number; name: string }) => asksBeside && onNewJob === undefined ? null : (
    <div className="project-actions mb-6 flex items-center gap-1">
      <Button icon={MessageSquare} label={PROJECT_PAGE_ASK_ARIA_LABEL}
        onClick={() => onAsk?.(project)}
        disabled={!canAct} why={!canAct ? PROJECT_PAGE_OFFLINE_WHY : undefined}>
        {PROJECT_PAGE_ASK_LABEL}
      </Button>
      <Button look="quiet" icon={Plus} label={PROJECT_PAGE_ADD_NOTE_ARIA_LABEL}
        onClick={() => onAddNote?.(project)}
        disabled={!canAct} why={!canAct ? PROJECT_PAGE_OFFLINE_WHY : undefined}>
        {PROJECT_PAGE_ADD_NOTE_LABEL}
      </Button>
      {onNewJob && <Button look="quiet" icon={Plus} label={PROJECT_PAGE_NEW_JOB_ARIA_LABEL}
        onClick={() => onNewJob(project.name)}
        disabled={!canAct} why={!canAct ? PROJECT_PAGE_OFFLINE_WHY : undefined}>
        {PROJECT_PAGE_NEW_JOB_LABEL}
      </Button>}
      <div className="ml-auto">
        <IconButton icon={Search} label={PROJECT_PAGE_FIND_ARIA_LABEL}
          onClick={() => onFind?.(project)}
          disabled={!canAct} why={!canAct ? PROJECT_PAGE_OFFLINE_WHY : undefined} />
      </div>
    </div>
  );

  const holdingSkeleton = shownLoading && !loading && error === null
    && online && !offlineFailure && stale === null
    && (state.kind === "empty" || state.kind === "one" || state.kind === "many");
  if (state.kind === "loading" || holdingSkeleton) {
    const loadingLabel = state.kind === "loading" ? state.label : PROJECT_PAGE_LOADING_LABEL;
    const announcement = state.kind === "loading"
      ? projectPageAnnouncement(state)
      : PROJECT_PAGE_LOADING_LABEL;
    return (
      <Page title="Project" over={topLine(false)}>
        <p role="status" className="sr-only">{announcement}</p>
        {shownLoading && <SkeletonRows rows={4} label={loadingLabel} />}
      </Page>
    );
  }

  if (state.kind === "offline") {
    return (
      <Page title="Project" over={topLine(false)}>
        <p role="status" className="sr-only">{projectPageAnnouncement(state)}</p>
        <ListGroup label="Project">
          <ListRow title={state.title} line={state.body}
            trailing={<Button look="secondary" disabled why={PROJECT_PAGE_OFFLINE_WHY}>{PROJECT_PAGE_RETRY_LABEL}</Button>} />
        </ListGroup>
      </Page>
    );
  }

  if (state.kind === "error") {
    return (
      <Page title="Project" over={topLine(false)}>
        <p role="status" className="sr-only">{projectPageAnnouncement(state)}</p>
        <ErrorState title={state.title} reason={state.reason}
          onRetry={() => setAttempt((n) => n + 1)} />
      </Page>
    );
  }

  const lineView = (line: ProjectPageLine) => {
    const action = projectPageRowAction(state.project.id, line);
    const trailing = line.overdue ? <Tag>Overdue</Tag>
      : line.status ? <StatusPill status={line.status} /> : null;
    const rowLine = line.job
      ? projectJobLineWords(line.job.status, line.job.lane, line.overdue === true || Boolean(line.status))
      : line.line;
    return (
      <ListRow key={line.key}
        title={<span className="line-clamp-2 whitespace-normal break-words">{line.title}</span>}
        line={<span className="break-words">{rowLine}</span>}
        onClick={action === null ? undefined
          : action.kind === "item"
            ? () => onOpenItem?.(action.id)
            : () => {
              if (onOpenJob) onOpenJob(action.id);
              else { setSelectedJobId(action.id); frontPanel("job"); }
            }}
        trailing={action === null ? (trailing ?? undefined) : (
          <>
            {trailing}
            <span className="sr-only">
              {action.kind === "item" ? PROJECT_PAGE_OPEN_ITEM_LABEL : PROJECT_PAGE_OPEN_JOB_LABEL}
            </span>
            <ChevronRight aria-hidden className="size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />
          </>
        )} />
    );
  };
  const two = brief !== null && brief.readable;
  const needsRecentServer = (group: ProjectPageGroup) =>
    !canAct && group.key === "recent" && allRecent === null && group.count > group.lines.length;

  return (
    // On a desk an open job stands beside the page, not under it.
    <div className="lg:flex [&>main]:min-w-0">
    <Page title={state.header.name} wide={two ? "full" : false} line={[state.header.countsLine, state.header.lastChangedLine].map((line) => line.replace(/\.$/, "")).join(". ") + "."} over={topLine(true)}>
      <p role="status" className="sr-only">{projectPageAnnouncement(state)}</p>
      {renamedNotice !== "" && (
        <p role="status" className="sr-only">{renamedNotice}</p>
      )}
      {staleLineText !== null && (
        <p role="status" className="mb-4 text-md lg:text-sm text-text-secondary">{staleLineText}</p>
      )}
      {actions(state.project)}
      {holdsSample(replyForView) && (
        <SampleNotice why={canAct ? undefined : PROJECT_PAGE_OFFLINE_WHY}
          onTakenOut={() => {
            setToast({ id: Date.now(), text: SAMPLE_TAKEN_OUT });
            setAttempt((n) => n + 1);
          }} />
      )}
      {state.kind === "empty" && (
        <ListGroup label="Project">
          <ListRow title={PROJECT_PAGE_EMPTY_TITLE} line={PROJECT_PAGE_EMPTY_BODY} />
          <ListRow title={BRING_IN_TITLE} leading={<FileUp aria-hidden className="size-5" strokeWidth={1.75} />}
            onClick={canAct ? () => onBringIn?.(state.project) : undefined}
            trailing={<ChevronRight aria-hidden className="size-4 text-text-tertiary" strokeWidth={1.75} />} />
        </ListGroup>
      )}
      {/* Where it stands, and beside it, where there is room, what is in it. */}
      <div className={two ? "project-columns columns-that-fit items-start gap-x-16" : "max-w-reading"}>
      {two && (
        <ProjectBrief key={id} projectId={id} brief={brief} why={canAct ? undefined : PROJECT_PAGE_OFFLINE_WHY} onOpenItem={onOpenItem} />
      )}
      <div className="min-w-0">
      <ProjectCalendar key={`calendar-${id}`} projectId={id} name={state.project.name} />
      {(state.kind === "one" || state.kind === "many") && (
        <div className="flex flex-col gap-10">
          {state.groups.map((group) => (
            <section key={group.key} aria-label={group.title}>
              <SectionHeader title={group.title} count={group.count} />
              <ListGroup label={group.title}>
                {group.shown.map(lineView)}
              </ListGroup>
              {group.showAllLabel !== null && (
                <div className="-ml-5 mt-1 lg:-ml-4">
                  <Button look="quiet" waiting={loadingRecent && group.key === "recent"}
                    disabled={needsRecentServer(group)}
                    why={needsRecentServer(group) ? PROJECT_PAGE_OFFLINE_WHY : undefined}
                    onClick={() => { void toggleGroup(group); }}>
                    {group.showAllLabel}
                  </Button>
                </div>
              )}
              {group.key === "recent" && group.expanded && allRecent !== null && group.count > group.lines.length && (
                <p className="mt-2 text-sm text-text-secondary">And {(group.count - group.lines.length).toLocaleString("en-GB")} older. Search finds them.</p>
              )}
              {group.key === "recent" && recentError !== null && (
                <p role="alert" className="mt-2 break-words text-md text-danger">{recentError}</p>
              )}
            </section>
          ))}
        </div>
      )}
      </div>
      </div>
    </Page>
    <ProjectRenameSheet
      open={renameOpen}
      project={state.project}
      onClose={() => setRenameOpen(false)}
      onRenamed={renamed} />
    <JobDetailSheet
      key={selectedJob?.id ?? "none"}
      job={selectedJob}
      open={selectedJob !== null}
      onClose={() => setSelectedJobId(null)}
      onStop={stopOpenJob}
      onRedirect={redirectOpenJob}
      onAnswer={answerOpenJob}
      answering={answering}
      now={anchor} />
    <Toast toast={toast} onGone={() => setToast(null)} />
    </div>
  );
}
