// One item of the record read whole: a sheet on a phone, a side panel on a desk.
import { useEffect, useRef, useState } from "react";
import type { JSX } from "react";
import { ChevronRight } from "lucide-react";
import { ApiError } from "./api.ts";
import { pushAddress, replaceAddress } from "./address.ts";
import { getItem, isReadItemReply } from "./item-api.ts";
import type { ReadItemData } from "./item-api.ts";
import { keepLastGood, readLastGood } from "./last-good.ts";
import { isOfflineFailure, staleWords } from "./last-good-model.ts";
import type { LastGoodEntry } from "./last-good-model.ts";
import {
  ITEM_READER_CONFIDENTIAL_LABEL,
  ITEM_READER_ERROR_REASON,
  ITEM_READER_OFFLINE_WHY,
  ITEM_READER_PROJECT_LABEL,
  ITEM_READER_REPLACED_BY_LABEL,
  ITEM_READER_REPLACES_LABEL,
  ITEM_READER_RETRY_LABEL,
  ITEM_READER_SOURCE_TITLE,
  ITEM_READER_TITLE,
  itemAddress,
  itemReaderAnnouncement,
  itemReaderSurface,
} from "./item-reader-model.ts";
import type { ItemReaderProjectView, ItemReaderView } from "./item-reader-model.ts";
import { COPY_WORDS_MS, copyAnnouncement, copyLabel, copyStateAfter } from "./copy-model.ts";
import type { CopyState } from "./copy-model.ts";
import { WrongButton } from "./feedback-button.tsx";
import { Sheet } from "./overlays.tsx";
import {
  Button,
  ErrorState,
  ListGroup,
  ListRow,
  SectionHeader,
  SkeletonRows,
  Tag,
  useOnline,
} from "./ui.tsx";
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
}

/** Closes the reader and takes its number out of the address. */
export function closeItem(): void {
  if (typeof window === "undefined") return;
  const next = itemAddress(window.location.pathname, window.location.search, null);
  replaceAddress(`${next}${window.location.hash}`);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

function CopyButton({ text }: { text: string }) {
  const [state, setState] = useState<CopyState>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const copy = async () => {
    if (timer.current) clearTimeout(timer.current);
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      ok = false;
    }
    setState(copyStateAfter(ok));
    timer.current = setTimeout(() => setState("idle"), COPY_WORDS_MS);
  };

  return (
    <>
      <Button look="quiet" onClick={() => void copy()}>{copyLabel(state)}</Button>
      <span role="status" className="sr-only">{copyAnnouncement(state)}</span>
    </>
  );
}

function RefButton({ label, view }: { label: string; view: { id: number; kindWords: string; text: string } }) {
  return (
    <section aria-label={label} className="rounded-card border border-border bg-surface p-3">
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
        <a href={project.href}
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

function LoadedItem({ view, stale }: { view: ItemReaderView; stale: boolean }) {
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
        <p className="text-md text-text-secondary">This item was taken back. It stays in the record but is left out of search.</p>
      )}
      <p className="whitespace-pre-wrap break-words text-md text-text">{view.text}</p>
      {view.project && <ProjectRow project={view.project} />}
      {view.supersededBy && <RefButton label={ITEM_READER_REPLACED_BY_LABEL} view={view.supersededBy} />}
      {view.supersedes && <RefButton label={ITEM_READER_REPLACES_LABEL} view={view.supersedes} />}
      {extraDates.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm text-text-secondary">
          {extraDates.map((line) => <li key={line}>{line}</li>)}
        </ul>
      )}
      <section aria-label={ITEM_READER_SOURCE_TITLE}>
        <SectionHeader title={ITEM_READER_SOURCE_TITLE} />
        <div className="rounded-card border border-border bg-surface p-4">
          <p className="break-words text-md font-medium text-text">{view.source.title || "Source not named"}</p>
          <p className="mt-1 text-sm text-text-secondary">
            {[view.source.kindWords, view.source.originWords, view.source.dateLine].filter(Boolean).join(" · ")}
          </p>
          {view.source.locator && (
            <p className="mt-1 break-words text-sm text-text-secondary">{view.source.locator}</p>
          )}
          {view.source.passage && (
            <blockquote className="mt-3 whitespace-pre-wrap break-words border-l-2 border-border-strong pl-3 text-md text-text-secondary">
              {view.source.passage}
            </blockquote>
          )}
        </div>
      </section>
      <div className="flex flex-wrap items-center gap-2">
        <CopyButton text={view.copyText} />
        {stale ? (
          <Button look="quiet" disabled why={ITEM_READER_OFFLINE_WHY}>
            This was wrong
            <span className="sr-only">{". "}{ITEM_READER_OFFLINE_WHY}</span>
          </Button>
        ) : (
          <WrongButton kind="screen" about={`Item ${view.id}`} />
        )}
      </div>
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
  const online = useOnline();
  const [data, setData] = useState<ReadItemData | null>(null);
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [tries, setTries] = useState(0);
  const [lastGood, setLastGood] = useState<LastGoodEntry | null>(
    () => wanted !== null ? readLastGood("item", wanted) : null,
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
    setLastGood(open && wanted !== null ? readLastGood("item", wanted) : null);
    setOfflineFailure(false);
  }, [open, wanted]);

  useEffect(() => {
    if (!open || wanted === null) {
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
    const sameItem = requestedId.current === wanted;
    requestedId.current = wanted;
    let live = true;
    setFetching(true);
    if (!sameItem) setData(null);
    setError(null);
    setNotFound(false);
    void getItem(wanted)
      .then((reply) => {
        if (!live) return;
        setData(reply);
        setFetching(false);
        setOfflineFailure(false);
        const kept = keepLastGood("item", reply, wanted);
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
  }, [open, wanted, online, tries]);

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

  const surface = itemReaderSurface({
    online: stale !== null ? true : online,
    loading: stale !== null ? false : loading || shownLoading,
    error: stale !== null ? null : error,
    notFound: stale !== null ? false : notFound,
    data: stale !== null ? stale.data : data,
    now: now ?? new Date(),
  });
  const sheetTitle = surface.kind === "one" ? surface.view.title : ITEM_READER_TITLE;

  return (
    <Sheet open={open} title={sheetTitle} onClose={onClose}>
      <div className="flex flex-col gap-3">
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
        {surface.kind === "one" && <LoadedItem view={surface.view} stale={stale !== null} />}
      </div>
      {open && <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />}
    </Sheet>
  );
}
