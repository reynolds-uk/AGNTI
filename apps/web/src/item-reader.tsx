// One item of the record read whole: a sheet on a phone, a side panel on a desk.
import { useEffect, useRef, useState } from "react";
import type { JSX } from "react";
import { ChevronDown, ChevronRight, CloudOff } from "lucide-react";
import { ApiError, api } from "./api.ts";
import { openAddress, pushAddress, replaceAddress } from "./address.ts";
import { getItem, getItemHistory, isReadItemReply, markItemChecked } from "./item-api.ts";
import type { CheckItemResult, ReadItemData } from "./item-api.ts";
import { CorrectSheet } from "./item-correct.tsx";
import { ITEM_CORRECT_HINT, ITEM_CORRECT_LABEL, correctionOffer } from "./item-correct-model.ts";
import { keepLastGood, readLastGood } from "./last-good.ts";
import { projectPageAddress } from "./project-page-model.ts";
import { isOfflineFailure, staleWords } from "./last-good-model.ts";
import type { LastGoodEntry } from "./last-good-model.ts";
import {
  ITEM_HISTORY_ERROR_REASON,
  ITEM_HISTORY_THIS_ONE_LABEL,
  itemHasHistory,
  itemHistorySurface,
} from "./item-history-model.ts";
import type { ItemHistoryProject } from "./item-history-model.ts";
import {
  ITEM_CHECKED_DONE_ANNOUNCEMENT,
  ITEM_CHECKED_ERROR_REASON,
  ITEM_CHECKED_LABEL,
  ITEM_READER_CONFIDENTIAL_LABEL,
  ITEM_READER_ERROR_REASON,
  ITEM_READER_OFFLINE_WHY,
  ITEM_READER_PROJECT_LABEL,
  ITEM_READER_REPLACED_BY_LABEL,
  ITEM_READER_REPLACES_LABEL,
  ITEM_READER_RETRY_LABEL,
  ITEM_READER_SOURCE_TITLE,
  ITEM_READER_TITLE,
  checkedActionSurface,
  itemAddress,
  itemReaderAnnouncement,
  itemReaderSurface,
  withCheckedReply,
} from "./item-reader-model.ts";
import type { ItemData, ItemReaderProjectView, ItemReaderView } from "./item-reader-model.ts";
import { useCopyButton } from "./copy.ts";
import { WrongButton } from "./feedback-button.tsx";
import { Sheet } from "./overlays.tsx";
import { PromiseHere } from "./promise-here.tsx";
import {
  Button,
  ErrorState,
  ListGroup,
  ListRow,
  SectionHeader,
  SkeletonRows,
  Tag,
  cx,
  useOnline,
} from "./ui.tsx";
import { frontPanel } from "./panel-room.ts";
import { useShownLoading } from "./use-shown-loading.ts";

/** Opens the reader for an item, putting its number in the address so a reload keeps it. */
export function openItem(id: number): void {
  if (typeof window === "undefined") return;
  if (!Number.isSafeInteger(id) || id < 1) return;
  const current = `${window.location.pathname}${window.location.search}`;
  const next = itemAddress(window.location.pathname, window.location.search, id);
  if (next !== current) {
    pushAddress(`${next}${window.location.hash}`);
  }
  window.dispatchEvent(new PopStateEvent("popstate"));
  frontPanel("item");
}

/** Closes the reader and takes its number out of the address. */
export function closeItem(): void {
  if (typeof window === "undefined") return;
  const next = itemAddress(window.location.pathname, window.location.search, null);
  replaceAddress(`${next}${window.location.hash}`);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

function CopyButton({ text }: { text: string }) {
  const { label, announcement, copy } = useCopyButton();
  return (
    <>
      <Button look="quiet" onClick={() => void copy(text)}>{label}</Button>
      <span role="status" className="sr-only">{announcement}</span>
    </>
  );
}

function RefButton({ label, view }: { label: string; view: { id: number; kindWords: string; text: string } }) {
  return (
    <section aria-label={label} className="border-t border-border pt-3">
      <p className="text-sm font-medium text-text-secondary">{label}</p>
      <button type="button" onClick={() => openItem(view.id)}
        className="mt-1 flex min-h-tap w-full items-start gap-2 rounded-control text-left transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2">
        <span className="min-w-0 flex-1">
          <span className="block text-xs text-text-tertiary">{view.kindWords}</span>
          <span className="line-clamp-2 whitespace-normal break-words text-md text-link underline underline-offset-2">{view.text}</span>
        </span>
      </button>
    </section>
  );
}

function ProjectRow({ project }: { project: ItemReaderProjectView }) {
  return (
    <ListGroup label={ITEM_READER_PROJECT_LABEL}>
      <li className="list-row">
        <a href={projectPageAddress(project.id)}
          className="relative flex min-h-tap w-full items-center gap-3 px-4 py-3 text-left transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2">
          <span className="min-w-0 flex-1">
            <span className="block text-xs text-text-secondary">{ITEM_READER_PROJECT_LABEL}</span>
            <span className="line-clamp-2 whitespace-normal break-words text-md text-text" title={project.name}>
              {project.name}
            </span>
          </span>
          <ChevronRight aria-hidden className="size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />
        </a>
      </li>
    </ListGroup>
  );
}

function EarlierVersions({ view, online, now }: {
  view: ItemReaderView;
  online: boolean;
  now: Date;
}) {
  const [open, setOpen] = useState(false);
  const [started, setStarted] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offlineFailure, setOfflineFailure] = useState(false);
  const [history, setHistory] = useState<ItemData[] | null>(null);
  const [projects, setProjects] = useState<ItemHistoryProject[] | null>(null);
  const projectsAsked = useRef(false);
  const asked = useRef<number | null>(null);
  const requestSeq = useRef(0);

  useEffect(() => {
    if (!started || !online || history !== null) return;
    if (asked.current === attempt) return;
    asked.current = attempt;
    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    setOfflineFailure(false);
    void getItemHistory(view.id)
      .then((items) => {
        if (requestSeq.current !== seq) return;
        setLoading(false);
        setHistory(items ?? []);
      })
      .catch((cause) => {
        if (requestSeq.current !== seq) return;
        setLoading(false);
        if (isOfflineFailure(cause)) setOfflineFailure(true);
        setError(cause instanceof Error && cause.message !== ""
          ? cause.message
          : ITEM_HISTORY_ERROR_REASON);
      });
  }, [started, online, attempt, view.id, history]);

  useEffect(() => {
    if (!open || !online || projectsAsked.current) return;
    projectsAsked.current = true;
    let live = true;
    void api.projects()
      .then((reply) => {
        if (!live) return;
        setProjects(reply.projects.map((project) => ({ id: project.id, name: project.name })));
      })
      .catch(() => {
        if (live) setProjects(null);
      });
    return () => {
      live = false;
      projectsAsked.current = false;
    };
  }, [open, online]);

  useEffect(() => () => { requestSeq.current++; }, []);
  useEffect(() => {
    if (online) setOfflineFailure(false);
  }, [online]);

  const surface = itemHistorySurface({
    online: online && !offlineFailure,
    open,
    loading,
    error,
    history,
    view,
    projects,
    now,
  });
  if (surface.kind === "hidden") return null;

  const toggle = () => {
    if (!open) setStarted(true);
    setOpen(!open);
  };

  return (
    <section aria-label={surface.title} className="flex flex-col gap-2">
      <button type="button" onClick={toggle} aria-expanded={open}
        className="flex min-h-tap w-full items-center justify-between gap-2 rounded-control px-1 text-left transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2">
        <span className="flex items-center gap-2 text-sm font-medium text-text-secondary">
          <span>{surface.title}</span>
          {surface.count !== null && (
            <span className="font-mono tabular text-text-tertiary">{surface.count}</span>
          )}
        </span>
        <ChevronDown aria-hidden
          className={cx("size-4 shrink-0 text-text-tertiary transition-transform duration-fast ease-out",
            open && "rotate-180")} strokeWidth={1.75} />
      </button>
      {open && (
        <div className="flex flex-col gap-2">
          {surface.kind === "loading" && (
            <p role="status" className="text-sm text-text-secondary">{surface.label}</p>
          )}
          {surface.kind === "offline" && (
            <p role="status" className="flex items-start gap-2 text-sm text-text-secondary">
              <CloudOff aria-hidden className="mt-1 size-4 shrink-0" strokeWidth={1.75} />
              <span className="min-w-0 break-words">
                <span className="font-medium text-text">{surface.why}.</span> {surface.body}
              </span>
            </p>
          )}
          {surface.kind === "error" && (
            <div role="alert" className="flex flex-col items-start gap-2">
              <p className="break-words text-sm text-text-secondary">
                <span className="font-medium text-text">{surface.errorTitle}.</span> {surface.reason}
              </p>
              <Button look="quiet" onClick={() => setAttempt((n) => n + 1)}>
                {surface.retryLabel}
              </Button>
            </div>
          )}
          {surface.kind === "versions" && (
            <ListGroup label={surface.title}>
              {surface.rows.map((row) => (
                <li key={row.id} className="list-row">
                  <button type="button" onClick={() => openItem(row.id)}
                    aria-current={row.current || undefined}
                    className={cx("relative flex min-h-tap w-full items-start gap-3 px-4 py-3 text-left transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2",
                      row.current && "row-selected bg-surface-selected")}>
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-3 whitespace-normal break-words text-md text-text">
                        {row.text}
                      </span>
                      {(row.showKind || row.untilLine !== null || row.projectLine !== null || row.current || row.confidential) && (
                        <span className="mt-1 flex flex-wrap items-center gap-2 text-sm text-text-secondary">
                          {row.showKind && <span>{row.kindWords}</span>}
                          {row.untilLine !== null && <span>{row.untilLine}</span>}
                          {row.projectLine !== null && <span>{row.projectLine}</span>}
                          {row.current && <span>{ITEM_HISTORY_THIS_ONE_LABEL}</span>}
                          {row.confidential && <Tag>{ITEM_READER_CONFIDENTIAL_LABEL}</Tag>}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ListGroup>
          )}
        </div>
      )}
    </section>
  );
}

function LoadedItem({ view, promise, stale, online, now, onCorrected, onReplaced, onChecked }: {
  promise: ReadItemData["promise"];
  view: ItemReaderView;
  stale: boolean;
  online: boolean;
  now: Date;
  onCorrected: (id: number) => void;
  onReplaced: () => void;
  onChecked: (reply: CheckItemResult) => void;
}) {
  const [correcting, setCorrecting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkFailure, setCheckFailure] = useState<string | null>(null);
  const [marked, setMarked] = useState(false);
  const sending = useRef(false);
  const checkSeq = useRef(0);
  const offer = correctionOffer({
    kind: view.kind,
    supersededBy: view.supersededBy,
    retracted: view.retracted,
  });
  const checkState = checkedActionSurface({
    online: online && !stale,
    item: { supersededBy: view.supersededBy, retracted: view.retracted },
    waiting: checking,
    failure: checkFailure,
  });

  useEffect(() => {
    checkSeq.current++;
    sending.current = false;
    setChecking(false);
    setCheckFailure(null);
    setMarked(false);
  }, [view.id]);

  useEffect(() => () => { checkSeq.current++; }, []);

  const markChecked = async () => {
    if (sending.current || !online || stale) return;
    sending.current = true;
    setChecking(true);
    setCheckFailure(null);
    const seq = ++checkSeq.current;
    try {
      const reply = await markItemChecked(view.id);
      if (checkSeq.current !== seq) return;
      onChecked(reply);
      setMarked(true);
    } catch (error) {
      if (checkSeq.current !== seq) return;
      setCheckFailure(
        error instanceof Error && error.message.trim() !== ""
          ? error.message
          : ITEM_CHECKED_ERROR_REASON,
      );
    } finally {
      if (checkSeq.current === seq) {
        sending.current = false;
        setChecking(false);
      }
    }
  };
  const extraDates = [
    view.eventDateLine,
    view.checkedLine,
    view.validUntilLine,
  ].filter((line): line is string => line !== null);
  return (
    <article aria-label={view.label} className="flex min-w-0 max-w-reading flex-col gap-4 pt-1">
      <header className="flex flex-wrap items-center gap-2">
        {view.confidential && <Tag>{ITEM_READER_CONFIDENTIAL_LABEL}</Tag>}
        <span className="text-sm text-text-secondary">{view.dateLine}</span>
      </header>
      {view.retracted && (
        <p className="text-md text-text-secondary">This was taken back. It is kept, and left out of search.</p>
      )}
      <p className={cx("whitespace-pre-wrap break-words text-text", view.text.length <= 240 ? "text-xl" : "text-md")}>{view.text}</p>
      {promise && <PromiseHere key={view.id} id={view.id} text={view.text} state={promise} canAct={online && !stale} now={now} onChanged={onReplaced} />}
      {view.project && <ProjectRow project={view.project} />}
      {view.supersededBy && <RefButton label={ITEM_READER_REPLACED_BY_LABEL} view={view.supersededBy} />}
      {view.supersedes && <RefButton label={ITEM_READER_REPLACES_LABEL} view={view.supersedes} />}
      {view.supersedes && (
        <p className="text-sm text-text-secondary">{ITEM_CORRECT_HINT}</p>
      )}
      {extraDates.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm text-text-secondary">
          {extraDates.map((line) => <li key={line}>{line}</li>)}
        </ul>
      )}
      <section aria-label={ITEM_READER_SOURCE_TITLE}>
        <SectionHeader title={ITEM_READER_SOURCE_TITLE} />
        <div>
          <p className="break-words text-md font-medium text-text">{view.source.title || "Source not named"}</p>
          <p className="mt-1 text-sm text-text-secondary">
            {[view.source.kindWords, view.source.originWords, view.source.dateLine].filter(Boolean).join(" · ")}
          </p>
          {view.source.locator && (
            <p className="mt-1 break-words text-sm text-text-secondary">{view.source.locator}</p>
          )}
          {view.source.chat !== null && (
            <div className="-ml-4 lg:-ml-3"><Button look="quiet" onClick={() => openAddress(view.source.chat!)}>{view.source.chat.startsWith("/recordings/") ? "Open the recording" : "Open the conversation"}</Button></div>
          )}
          {view.source.passage && (
            <blockquote className="mt-3 whitespace-pre-wrap break-words border-l-2 border-border-strong pl-3 text-md text-text-secondary">
              {view.source.passage}
            </blockquote>
          )}
        </div>
      </section>
      {itemHasHistory(view) && <EarlierVersions key={view.id} view={view} online={online} now={now} />}
      <div className="-ml-4 flex flex-wrap items-center lg:-ml-3">
        <CopyButton text={view.copyText} />
        {offer.offered && (
          <Button look="quiet" onClick={() => setCorrecting(true)}>
            {ITEM_CORRECT_LABEL}
          </Button>
        )}
        {checkState.kind !== "not-offered" && (
          <>
            <Button
              look="quiet"
              waiting={checkState.kind === "waiting"}
              disabled={checkState.kind === "offline" || checkState.kind === "waiting"}
              why={checkState.kind === "offline" || checkState.kind === "waiting"
                ? checkState.why
                : undefined}
              onClick={() => { void markChecked(); }}>
              {checkState.kind === "waiting" ? checkState.label : ITEM_CHECKED_LABEL}
              {(checkState.kind === "offline" || checkState.kind === "waiting") && (
                <span className="sr-only">{". "}{checkState.why}</span>
              )}
            </Button>
            <span role="status" className="sr-only">
              {marked ? ITEM_CHECKED_DONE_ANNOUNCEMENT : ""}
            </span>
          </>
        )}
        {stale ? (
          <Button look="quiet" disabled why={ITEM_READER_OFFLINE_WHY}>
            This was wrong
            <span className="sr-only">{". "}{ITEM_READER_OFFLINE_WHY}</span>
          </Button>
        ) : (
          <WrongButton kind="screen" about={`Item ${view.id}`} />
        )}
        {checkState.kind === "error" && (
          <p role="alert" className="text-sm text-text-secondary">{checkState.reason}</p>
        )}
      </div>
      {!offer.offered && !promise && (
        <p className="text-sm text-text-secondary">{offer.why}</p>
      )}
      {correcting && (
        <CorrectSheet
          open
          view={view}
          onClose={() => setCorrecting(false)}
          onReplaced={onReplaced}
          onCorrected={(newId) => {
            setCorrecting(false);
            onCorrected(newId);
          }} />
      )}
    </article>
  );
}

export const ItemReaderSheet = ItemReader;
export function ItemReader({ open, id, itemId, onClose, now }: {
  open: boolean;
  id?: number | null;
  itemId?: number | null;
  onClose: () => void;
  now?: Date;
}): JSX.Element {
  const wanted = id ?? itemId ?? null;
  const [correctedId, setCorrectedId] = useState<number | null>(null);
  const activeId = correctedId ?? wanted;
  const online = useOnline();
  const [data, setData] = useState<ReadItemData | null>(null);
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [tries, setTries] = useState(0);
  const [lastGood, setLastGood] = useState<LastGoodEntry | null>(
    () => activeId !== null ? readLastGood("item", activeId) : null,
  );
  const [offlineFailure, setOfflineFailure] = useState(false);
  const requestedId = useRef<number | null>(null);

  const cached = lastGood !== null && isReadItemReply(lastGood.data) ? lastGood.data : null;
  const offlineNow = !online || offlineFailure;
  const stale = offlineNow && lastGood !== null && cached !== null
    ? { entry: lastGood, data: cached }
    : null;
  const loading = fetching && stale === null && data === null;
  const shownLoading = useShownLoading(loading);
  const staleLineText = stale !== null ? staleWords(stale.entry.savedAt) : null;

  useEffect(() => {
    setCorrectedId(null);
  }, [wanted]);

  useEffect(() => {
    if (!open) setCorrectedId(null);
  }, [open]);

  useEffect(() => {
    setLastGood(open && activeId !== null ? readLastGood("item", activeId) : null);
    setOfflineFailure(false);
  }, [open, activeId]);

  useEffect(() => {
    if (!open || activeId === null) {
      requestedId.current = null;
      setData(null);
      setFetching(false);
      setError(null);
      setNotFound(false);
      return;
    }
    if (!online) {
      setOfflineFailure(true);
      setFetching(false);
      return;
    }
    const sameItem = requestedId.current === activeId;
    requestedId.current = activeId;
    let live = true;
    setFetching(true);
    if (!sameItem) setData(null);
    setError(null);
    setNotFound(false);
    void getItem(activeId)
      .then((reply) => {
        if (!live) return;
        setData(reply);
        setFetching(false);
        setOfflineFailure(false);
        const kept = keepLastGood("item", reply, activeId);
        if (kept) setLastGood(kept);
      })
      .catch((cause) => {
        if (!live) return;
        setFetching(false);
        setData(null);
        if (isOfflineFailure(cause)) setOfflineFailure(true);
        else setOfflineFailure(false);
        if (cause instanceof ApiError && cause.status === 404) {
          setNotFound(true);
          setError(null);
        } else {
          setError(cause instanceof Error && cause.message ? cause.message : ITEM_READER_ERROR_REASON);
          setNotFound(false);
        }
      });
    return () => { live = false; };
  }, [open, activeId, online, tries]);

  useEffect(() => {
    if (!open || !online || !offlineFailure) return;
    const timer = window.setInterval(() => setTries((n) => n + 1), 15_000);
    const up = () => setTries((n) => n + 1);
    window.addEventListener("online", up);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", up);
    };
  }, [open, online, offlineFailure]);

  const anchor = now !== undefined && Number.isFinite(now.getTime()) ? now : new Date();
  const surface = itemReaderSurface({
    online: stale !== null ? true : online,
    loading: stale !== null ? false : loading || shownLoading,
    error: stale !== null ? null : error,
    notFound: stale !== null ? false : notFound,
    data: stale !== null ? stale.data : data,
    now: anchor,
  });
  const sheetTitle = surface.kind === "one" ? surface.view.title : ITEM_READER_TITLE;

  const handleCorrected = (newId: number) => {
    setCorrectedId(newId);
    setData(null);
    setError(null);
    setNotFound(false);
    setOfflineFailure(false);
    setFetching(true);
    setLastGood(readLastGood("item", newId));
    openItem(newId);
  };

  const handleChecked = (reply: CheckItemResult) => {
    setData((previous) => (previous === null ? previous : withCheckedReply(previous, reply)));
  };

  return (
    <Sheet open={open} title={sheetTitle} onClose={onClose} byAddress>
      <div data-panel="item" className="flex flex-col gap-3">
        <p role="status" className="sr-only">{itemReaderAnnouncement(surface)}</p>
        {staleLineText !== null && (
          <p role="status" className="text-md lg:text-sm text-text-secondary">{staleLineText}</p>
        )}
        {surface.kind === "loading" && shownLoading && <SkeletonRows rows={3} label={surface.label} />}
        {surface.kind === "offline" && (
          <ListGroup label={ITEM_READER_TITLE}>
            <ListRow title={surface.title} line={surface.body}
              trailing={(
                <Button look="secondary" disabled why={surface.why}>
                  {ITEM_READER_RETRY_LABEL}
                </Button>
              )} />
          </ListGroup>
        )}
        {surface.kind === "not-found" && (
          <ListGroup label={ITEM_READER_TITLE}>
            <ListRow title={surface.title} line={surface.body} />
          </ListGroup>
        )}
        {surface.kind === "error" && (
          <ErrorState title={surface.title} reason={surface.reason}
            onRetry={() => setTries((n) => n + 1)} />
        )}
        {surface.kind === "one" && (
          <LoadedItem view={surface.view} promise={(stale !== null ? stale.data : data)?.promise} stale={stale !== null} online={online} now={anchor}
            onCorrected={handleCorrected} onReplaced={() => setTries((n) => n + 1)} onChecked={handleChecked} />
        )}
      </div>
      {open && <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />}
    </Sheet>
  );
}
