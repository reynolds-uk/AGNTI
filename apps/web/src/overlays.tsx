// Things that float: toast, sheet (side panel on desk), dialog, and the source chip's card (DS1 B10 to B12, B17).
import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { createPortal } from "react-dom";
import { X, FileText, MessageSquare, Globe, ShieldCheck } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Button, IconButton, cx, useDesk } from "./ui.tsx";
import { when } from "./dates.ts";
import { useBackCloses } from "./sheet-back.ts";

// ---------------------------------------------------------------- B12 toast with Undo

export interface ToastMessage {
  id: number;
  text: string;
  onUndo?: () => Promise<void> | void;
  error?: boolean;
  onRetry?: () => void;
  /** Where to look at what it says. */
  onOpen?: () => void;
}

/** One toast at a time; a new one replaces the old. Hover or focus pauses it. */
export function Toast({ toast, onGone, above }: { toast: ToastMessage | null; onGone: () => void; above?: "composer" }) {
  const [undone, setUndone] = useState(false);
  const [paused, setPaused] = useState(false);
  const undoing = useRef(false);
  const left = useRef(0);
  const started = useRef(0);
  const words = toast ? toast.text.split(/\s+/).length : 0;
  const life = words > 8 ? 10000 : 6000;

  useEffect(() => { setUndone(false); setPaused(false); left.current = life; }, [toast?.id, life]);
  useEffect(() => {
    if (!toast || toast.error) return;
    if (undone) { const t = setTimeout(onGone, 2000); return () => clearTimeout(t); }
    if (paused) return;
    started.current = Date.now();
    const t = setTimeout(onGone, left.current);
    return () => { clearTimeout(t); left.current -= Date.now() - started.current; };
  }, [toast, paused, undone, onGone]);

  if (!toast) return null;
  const undo = async () => {
    // A second press while the first is on its way would ask for it twice. When it fails, whoever showed the toast says so.
    if (undoing.current) return;
    undoing.current = true;
    try { await toast.onUndo?.(); setUndone(true); } catch { /* said there */ } finally { undoing.current = false; }
  };

  return (
    <div className={cx("pointer-events-none z-(--z-toast) flex justify-center px-2 lg:px-0", above === "composer" ? "absolute inset-x-0 bottom-full mb-2" : "toast-place fixed inset-x-0")}>
      <div role={toast.error ? "alert" : "status"}
        onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}
        className={cx("toast pointer-events-auto relative flex w-full items-center gap-3 overflow-hidden rounded-card px-4 py-3 shadow-menu lg:w-auto lg:min-w-90 lg:max-w-120",
          toast.error ? "border border-danger bg-danger-bg text-danger" : "bg-action text-action-text")}>
        <span className={cx("text-sm min-w-0 flex-1", toast.error ? "break-words" : "truncate")}>{undone ? "Taken back" : toast.text}</span>
        {!undone && toast.onUndo && !toast.error && (
          <button type="button" onClick={undo}
            className="text-sm -my-3 min-h-tap px-2 font-medium hover:underline">Undo</button>
        )}
        {!undone && toast.onOpen && !toast.error && (
          <button type="button" onClick={() => { onGone(); toast.onOpen?.(); }}
            className="text-sm -my-3 min-h-tap px-2 font-medium hover:underline">Look</button>
        )}
        {toast.error && toast.onRetry && (
          <button type="button" onClick={toast.onRetry} className="text-sm -my-3 min-h-tap px-2 font-medium hover:underline">Retry</button>
        )}
        {toast.error && (
          <button type="button" aria-label="Close" onClick={onGone}
            className="-my-3 -mr-2 flex size-tap items-center justify-center"><X aria-hidden className="size-4" /></button>
        )}
        {!undone && !toast.error && (
          <span aria-hidden key={toast.id} className="toast-countdown absolute inset-x-0 bottom-0 h-0.5 origin-left"
            style={{ animationDuration: `${life}ms`, animationPlayState: paused ? "paused" : "running" }} />
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- B10 sheet / side panel

/** The place beside the page where the frame draws a desk's side panels, whichever screen opens them. */
export const DESK_PANELS_ID = "desk-panels";

function deskPanels(): HTMLElement | null {
  return typeof document === "undefined" ? null : document.getElementById(DESK_PANELS_ID);
}

/** True inside a desk side panel, where another sheet covers that panel rather than being squeezed into it. */
const InPanel = createContext(false);

/** A sheet from the bottom on a phone; a side panel beside the list on desk. */
export function Sheet({ open, title, onClose, children, footer, byAddress = false }: {
  open: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode;
  /** Opened by an address of its own, so that going back closes it already. */
  byAddress?: boolean;
}) {
  useBackCloses(open, onClose, byAddress);
  const desk = useDesk();
  const inPanel = useContext(InPanel);
  const ref = useRef<HTMLDialogElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  // Chosen once each time it opens, so an open panel never moves and loses what was typed.
  const placeRef = useRef<HTMLElement | null | undefined>(undefined);
  const openerRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });
  useEffect(() => {
    const d = ref.current;
    if (!d || desk) return;
    if (open && !d.open) {
      openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      d.showModal();
      // Start in the sheet's first field, not on Close: typing then Enter must never close it. With no field, start on
      // the sheet itself: the browser would pick Close, and draw a ring round it for a thumb that never asked for one.
      (d.querySelector<HTMLElement>("input, textarea, select") ?? d).focus();
    }
    if (!open && d.open) d.close();
  }, [open, desk]);
  // The browser gives the focus back when a dialog closes, but not when it is taken off the page while it is open.
  useEffect(() => {
    if (desk || !open) return;
    return () => {
      const opener = openerRef.current;
      openerRef.current = null;
      if (opener?.isConnected && (document.activeElement === null || document.activeElement === document.body)) opener.focus({ preventScroll: true });
    };
  }, [open, desk]);
  useEffect(() => {
    if (!desk || !open) return;
    const active = document.activeElement;
    openerRef.current = active instanceof HTMLElement ? active : null;
    const aside = asideRef.current;
    if (aside) {
      const field = aside.querySelector<HTMLElement>("input, textarea, select");
      (field ?? aside.querySelector<HTMLElement>('button[aria-label="Close"]'))?.focus();
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector("dialog[open]")) return;
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      const opener = openerRef.current;
      if (opener && opener.isConnected) opener.focus();
      openerRef.current = null;
    };
  }, [open, desk]);

  const head = (
    <div className="flex min-h-top-bar shrink-0 items-start justify-between gap-2 pl-4 pr-1 pt-1">
      <h2 className="text-lg line-clamp-3 min-w-0 self-center break-words">{title}</h2>
      <IconButton icon={X} label="Close" onClick={onClose} />
    </div>
  );

  if (desk) {
    if (!open) {
      placeRef.current = undefined;
      return null;
    }
    if (placeRef.current === undefined) placeRef.current = inPanel ? null : deskPanels();
    const panel = (
      <aside ref={asideRef} aria-label={title} className={cx(
        "flex max-h-[calc(100dvh-var(--spacing-top-bar))] w-detail-pane shrink-0 flex-col border-l border-border bg-surface",
        inPanel ? "absolute -left-px top-0 z-10 min-h-full" : "sticky top-top-bar self-start",
      )}>
        {head}
        <InPanel.Provider value={true}>
          <div className="-mt-1 flex-1 overflow-y-auto px-4 pb-4 pt-1">{children}</div>
        </InPanel.Provider>
        {footer && <div className="flex flex-col gap-2 border-t border-border p-4">{footer}</div>}
      </aside>
    );
    return placeRef.current ? createPortal(panel, placeRef.current) : panel;
  }
  return (
    <dialog ref={ref} tabIndex={-1} aria-label={title} onCancel={(e) => { if (e.target !== ref.current) return; e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className="sheet outline-none fixed inset-x-0 bottom-0 top-auto m-0 flex max-h-[90dvh] w-full max-w-none flex-col rounded-t-sheet bg-surface-raised p-0 text-text shadow-sheet open:flex not-open:hidden">
      <span aria-hidden className="mx-auto mt-2 block h-1 w-9 shrink-0 rounded-pill bg-border-strong" />
      {head}
      <div className="-mt-1 flex-1 overflow-y-auto px-4 pb-4 pt-1">{children}</div>
      {footer && <div className="sheet-foot flex flex-col gap-2 px-4">{footer}</div>}
    </dialog>
  );
}

// ---------------------------------------------------------------- B11 dialog

export function Dialog({ open, title, body, action, danger, onAction, onCancel, cancel = "Cancel" }: {
  open: boolean; title: string; body: ReactNode; action: string; danger?: boolean;
  onAction: () => void; onCancel: () => void; cancel?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const safe = useRef<HTMLButtonElement>(null);
  useBackCloses(open, onCancel);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) { d.showModal(); safe.current?.focus(); }
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} role="alertdialog" aria-label={title} onCancel={(e) => { if (e.target === ref.current) onCancel(); }}
      onClick={(e) => { if (e.target === ref.current) onCancel(); }}
      className="dialog m-auto w-[min(400px,calc(100%-32px))] rounded-card bg-surface-raised p-5 text-text shadow-sheet not-open:hidden">
      <h2 className="text-lg">{title}</h2>
      <div className="mt-2 text-md text-text-secondary">{body}</div>
      <div className="mt-5 flex flex-col-reverse gap-2 lg:flex-row lg:justify-end">
        <button ref={safe} type="button" onClick={onCancel}
          className="btn h-tap rounded-pill border border-border-control bg-surface px-5 text-md font-medium hover:bg-surface-hover active:bg-surface-selected lg:h-10 lg:px-4 lg:text-sm">
          {cancel}
        </button>
        <Button look={danger ? "danger" : "primary"} onClick={onAction}>{action}</Button>
      </div>
    </dialog>
  );
}

// ---------------------------------------------------------------- B17 source chip

export interface SourceInfo {
  title: string;
  locator: string | null;
  kind: "document" | "said" | "web" | "checked";
  origin: "said" | "checked" | "inferred";
  at: Date;
  passage: string | null;
}

const SOURCE_ICON: Record<SourceInfo["kind"], LucideIcon> = {
  document: FileText, said: MessageSquare, web: Globe, checked: ShieldCheck,
};
const ORIGIN: Record<SourceInfo["origin"], string> = {
  said: "You said it", checked: "Checked against its source", inferred: "Inferred",
};

let anchors = 0;

/** A chip that opens where an answer came from: a card by the chip on desk, a sheet on a phone. One element, CSS decides. */
export function SourceChip({ source, number }: { source: SourceInfo; number?: number }) {
  const [id] = useState(() => `src-${++anchors}`);
  const Icon = SOURCE_ICON[source.kind];
  return (
    <>
      <button type="button" popoverTarget={id} style={{ anchorName: `--${id}` } as CSSProperties}
        className="relative inline-flex h-7 max-w-50 items-center gap-1 rounded-control border border-border bg-surface px-2 text-xs text-text-secondary transition-colors duration-fast ease-out hover:border-border-strong hover:text-text active:bg-surface-hover before:absolute before:inset-x-0 before:-inset-y-2 before:content-['']">
        {number !== undefined && <span className="cite">{number}</span>}
        <Icon aria-hidden className="size-3 shrink-0" strokeWidth={1.75} />
        <span className="truncate">{source.title}</span>
      </button>
      <div id={id} popover="auto" className="source-pop" style={{ positionAnchor: `--${id}` } as CSSProperties}>
        <SourceCard source={source} />
      </div>
    </>
  );
}

export function SourceCard({ source }: { source: SourceInfo }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-sm font-medium text-text">{source.title}</p>
      {source.locator && <p className="text-sm text-text-secondary">{source.locator}</p>}
      <p className="text-sm text-text-secondary">{ORIGIN[source.origin]} · <span className="font-mono tabular">{when(source.at)}</span></p>
      {source.passage && <blockquote className="text-sm mt-2 border-l-2 border-border-strong pl-3 text-text-secondary">{source.passage}</blockquote>}
    </div>
  );
}

/** The row of chips under an answer. */
export function Sources({ items }: { items: SourceInfo[] }) {
  if (items.length === 0) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <span className="text-xs text-text-tertiary">Sources</span>
      {items.map((s, i) => <SourceChip key={i} source={s} number={items.length > 1 ? i + 1 : undefined} />)}
    </div>
  );
}
