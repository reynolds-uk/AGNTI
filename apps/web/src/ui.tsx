// The app's components, to the design system (DS1, part B). Tokens only: no literal colours or sizes.
// Hover styles apply only on devices that can hover (Tailwind's hover: does this).
import { useEffect, useLayoutEffect, useRef, useState, useId } from "react";
import type { JSX, KeyboardEvent, ReactNode, InputHTMLAttributes } from "react";
import { CircleAlert, LoaderCircle } from "lucide-react";
import type { LucideIcon } from "lucide-react";

const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

/** True at 1024 px and wider: the desk layout. */
export function useDesk(): boolean {
  const q = "(min-width: 64rem)";
  const [desk, setDesk] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setDesk(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return desk;
}

/** Whether the screen is as asked, now and whenever it changes. */
export function useMedia(query: string): boolean {
  const [is, setIs] = useState(() => window.matchMedia(query).matches);
  useEffect(() => { const m = window.matchMedia(query), on = () => setIs(m.matches); on(); m.addEventListener("change", on); return () => m.removeEventListener("change", on); }, [query]);
  return is;
}

// ---------------------------------------------------------------- B0 / page

export function Page({ title, line, over, wide, actions, children, bottom, quiet }: {
  title: string; line?: ReactNode; /** Wider than a column to read; "full" for lists that stand beside each other on a very wide screen. */ wide?: boolean | "full"; /** What is done with the whole page: beside the title on a desk, under it on a phone. */ actions?: ReactNode; children: ReactNode; bottom?: "composer";
  /** A line above the title, such as the day. */
  over?: ReactNode;
  /** The title is read out and not drawn: what is on the page says enough. */
  quiet?: boolean;
}) {
  return (
    <main className={cx("page mx-auto w-full px-gutter lg:mx-0", quiet ? "pt-0 lg:pt-1" : "pt-2 lg:pt-3", wide === "full" ? "max-w-full-page" : wide ? "max-w-content" : "max-w-page",
      bottom === "composer" ? "page-composer flex min-h-[calc(100dvh-var(--spacing-top-bar))] flex-col" : "page-tabbar")}>
      {over && <div className="mb-3 text-md font-medium text-text-tertiary">{over}</div>}
      {actions ? (
        <div className={cx("flex flex-col gap-x-6 gap-y-4 sm:flex-row sm:items-end sm:justify-between", line ? "mb-3 lg:mb-1" : "mb-8 lg:mb-6")}>
          <h1 className="statement max-w-reading text-balance break-words">{title}</h1>
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        </div>
      ) : <h1 className={quiet ? "sr-only" : cx("statement max-w-reading text-balance break-words", line ? "mb-3 lg:mb-1" : "mb-8 lg:mb-6")}>{title}</h1>}
      {line && <div className="mb-8 lg:mb-6 text-md text-text-secondary">{line}</div>}
      {children}
    </main>
  );
}

export function SectionHeader({ title, count }: { title: string; count?: number }) {
  return (
    <h2 className="mb-1 flex items-baseline gap-2 text-md font-semibold text-text">
      {title}
      {count !== undefined && <span className="font-mono tabular font-normal text-text-tertiary">{count}</span>}
    </h2>
  );
}

// ---------------------------------------------------------------- B1 button

export type ButtonLook = "primary" | "secondary" | "quiet" | "danger" | "danger-quiet";

const LOOKS: Record<ButtonLook, string> = {
  primary: "bg-action text-action-text enabled:hover:bg-action-hover enabled:active:bg-action-pressed disabled:bg-surface-selected aria-disabled:bg-surface-selected",
  secondary: "border border-border-control bg-surface text-text enabled:hover:bg-surface-hover enabled:active:bg-surface-selected disabled:border-border",
  quiet: "text-text-secondary enabled:hover:bg-surface-hover enabled:hover:text-text enabled:active:bg-surface-selected",
  danger: "btn-danger bg-danger text-danger-text-on disabled:bg-surface-selected aria-disabled:bg-surface-selected",
  "danger-quiet": "text-danger enabled:hover:bg-danger-bg enabled:active:bg-danger-bg enabled:active:ring-1 enabled:active:ring-inset enabled:active:ring-danger",
};

export function Button({ children, onClick, type = "button", disabled, waiting, look = "primary", icon: Icon,
  hint, wide, label, why }: {
  children: ReactNode; onClick?: () => void; type?: "button" | "submit"; disabled?: boolean; waiting?: boolean;
  look?: ButtonLook; icon?: LucideIcon; hint?: string; wide?: boolean; label?: string;
  /** Why it is disabled: shown as a tooltip, and keeps it in the tab order. */
  why?: string;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  // Width is locked only when a button starts waiting, so the label never jumps; measured before the ring shows.
  const [width, setWidth] = useState<number | null>(null);
  const was = useRef(waiting);
  if (waiting && !was.current && ref.current && width === null) setWidth(ref.current.offsetWidth);
  useLayoutEffect(() => {
    was.current = waiting;
    if (!waiting) setWidth(null);
  }, [waiting]);
  const off = disabled && !waiting;
  return (
    <button ref={ref} type={type} aria-label={label} aria-busy={waiting || undefined}
      disabled={off && !why} aria-disabled={off && why ? true : undefined} title={off ? why : undefined}
      onClick={waiting || off ? undefined : onClick}
      style={width ? { width } : undefined}
      className={cx(
        "btn relative inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap",
        "h-tap rounded-pill px-5 text-md font-medium transition-colors duration-fast ease-out",
        "lg:h-10 lg:px-4 lg:text-sm",
        "disabled:cursor-not-allowed disabled:text-text-disabled aria-disabled:cursor-not-allowed aria-disabled:text-text-disabled",
        waiting && "cursor-progress overflow-hidden",
        wide && "w-full",
        LOOKS[look],
      )}>
      {waiting ? <Ring /> : Icon && <Icon aria-hidden className="size-5 lg:size-4" strokeWidth={1.75} />}
      <span className={waiting ? "min-w-0 truncate" : undefined}>{children}</span>
      {hint && (
        <kbd className="hidden lg:inline-flex h-5 items-center rounded-inner border border-border px-1 font-mono text-xs text-text-tertiary">
          {hint}
        </kbd>
      )}
    </button>
  );
}

/** The 16 px ring a waiting button shows. */
export function Ring() {
  return <LoaderCircle aria-hidden className="size-4 shrink-0 motion-safe:animate-spin" strokeWidth={2} />;
}

// ---------------------------------------------------------------- B2 icon button

export function IconButton({ icon: Icon, label, onClick, pressed, disabled, look = "quiet", tone, side = "below", why }: {
  icon: LucideIcon; label: string; onClick?: () => void; pressed?: boolean; disabled?: boolean;
  look?: "quiet" | "primary"; tone?: string; side?: "below" | "right" | "end";
  /** Why it is disabled: shown as a tooltip, and keeps it in the tab order. */
  why?: string;
}) {
  const off = !!disabled;
  return (
    <span className="inline-flex relative">
      <button type="button" aria-label={label} aria-pressed={pressed}
        disabled={off && !why} aria-disabled={off && why ? true : undefined}
        onClick={off ? undefined : onClick}
        className={cx(
          "btn relative inline-flex size-tap shrink-0 items-center justify-center rounded-pill transition-colors duration-fast ease-out lg:size-10",
          look === "primary"
            ? "bg-action text-action-text enabled:hover:bg-action-hover enabled:active:bg-action-pressed disabled:bg-surface-selected disabled:text-text-disabled aria-disabled:bg-surface-selected aria-disabled:text-text-disabled"
            : "text-text enabled:hover:bg-surface-hover enabled:active:bg-surface-selected disabled:text-text-disabled aria-disabled:text-text-disabled",
          pressed && "bg-surface-selected text-text",
          "disabled:cursor-not-allowed aria-disabled:cursor-not-allowed",
          tone,
        )}>
        <Icon aria-hidden className="size-5" strokeWidth={2} />
      </button>
      <span aria-hidden
        className={cx("pointer-events-none tooltip absolute whitespace-nowrap bg-surface-raised shadow-menu text-xs text-text rounded-control px-2 py-1 z-(--z-toast) opacity-0",
          side === "right" ? "left-full top-1/2 ml-2 -translate-y-1/2" : side === "end" || label === "Close" ? "-bottom-8 right-0" : "-bottom-8 left-1/2 -translate-x-1/2")}>
        {off && why ? why : label}
      </span>
    </span>
  );
}

// ---------------------------------------------------------------- B3 text field

export const fieldBase = cx(
  "w-full rounded-control border bg-surface px-3 text-md text-text placeholder:text-text-tertiary",
  "transition-colors duration-fast ease-out hover:border-text-secondary",
  "focus:border-accent focus:outline-2 focus:outline-offset-0 focus:outline-accent",
  "disabled:bg-canvas disabled:text-text-disabled disabled:border-border disabled:hover:border-border",
);

export function Field({ label, hint, error, code, ...input }: {
  label: string; hint?: ReactNode; error?: string | null; code?: boolean;
} & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  const below = `${id}-below`;
  return (
    <div className="flex flex-col">
      <label htmlFor={id} className="text-sm mb-2 font-medium text-text">{label}</label>
      <input id={id} {...input} aria-invalid={error ? true : undefined}
        aria-describedby={hint || error ? below : undefined}
        className={cx(fieldBase, "h-tap", error ? "border-danger hover:border-danger" : "border-border-control",
          code && "text-center font-mono text-lg tracking-[0.1em]")} />
      {error ? (
        <p id={below} className="text-sm mt-1 flex items-center gap-1 text-danger">
          <CircleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.75} /><span className="min-w-0">{error}</span>
        </p>
      ) : hint ? <p id={below} className="text-sm mt-1 text-text-secondary">{hint}</p> : null}
    </div>
  );
}

// ---------------------------------------------------------------- B5 card

export function Card({ children, onClick, current, className, label }: {
  children: ReactNode; onClick?: () => void; current?: boolean; className?: string; label?: string;
}) {
  const look = "block w-full border-t-2 border-text pb-2 pt-3 text-left";
  if (!onClick) return <section aria-label={label} className={cx(look, className)}>{children}</section>;
  return (
    <button type="button" onClick={onClick} aria-current={current || undefined}
      className={cx(look, "transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected",
        current && "bg-surface-hover", className)}>
      {children}
    </button>
  );
}

// ---------------------------------------------------------------- B6 list row

export function ListGroup({ children, label }: { children: ReactNode; label?: string }) {
  return <ul aria-label={label} className="list-group">{children}</ul>;
}

export function ListRow({ title, line, leading, trailing, onClick, selected }: {
  title: ReactNode; line?: ReactNode; leading?: ReactNode; trailing?: ReactNode; onClick?: () => void; selected?: boolean;
}) {
  const body = (
    <>
      {leading && <span className="flex shrink-0 items-center text-text-secondary">{leading}</span>}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-md text-text">{title}</span>
        {line && <span className="text-sm line-clamp-2 text-text-secondary">{line}</span>}
      </span>
      {trailing && <span className="flex shrink-0 items-center gap-2">{trailing}</span>}
    </>
  );
  const look = cx("relative flex w-full items-center gap-3 px-4 py-3 text-left lg:py-2", line ? "min-h-14" : "min-h-tap pointer-fine:lg:min-h-10");
  return (
    <li className="list-row">
      {onClick ? (
        <button type="button" onClick={onClick} aria-current={selected || undefined}
          className={cx(look, "transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2",
            selected && "row-selected bg-surface-selected")}>
          {body}
        </button>
      ) : <div className={look}>{body}</div>}
    </li>
  );
}

// ---------------------------------------------------------------- B13 status pill

export type Status = "running" | "needs-you" | "queued" | "passed" | "failed" | "stopped" | "stopping" | "refused";

const PILLS: Record<Status, { word: string; look: string; dot: string }> = {
  running: { word: "Running", look: "bg-accent-bg text-accent", dot: "size-2 rounded-pill bg-accent pulse" },
  "needs-you": { word: "Needs you", look: "bg-attention-bg text-attention", dot: "size-2 rounded-pill bg-attention" },
  queued: { word: "Queued", look: "bg-surface-selected text-text-secondary", dot: "size-2 rounded-pill border border-text-tertiary" },
  passed: { word: "Passed", look: "bg-ok-bg text-ok", dot: "size-2 rounded-pill bg-ok-dot" },
  failed: { word: "Failed", look: "bg-danger-bg text-danger", dot: "size-2 rounded-pill bg-danger" },
  stopped: { word: "Stopped", look: "bg-surface-selected text-text-secondary", dot: "size-2 bg-text-tertiary" },
  stopping: { word: "Stopping", look: "bg-surface-selected text-text-secondary", dot: "size-2 bg-text-tertiary pulse" },
  refused: { word: "Refused", look: "bg-danger-bg text-danger", dot: "size-2 rounded-pill bg-danger" },
};

export function StatusPill({ status }: { status: Status }) {
  const p = PILLS[status];
  return (
    <span className={cx("inline-flex h-5 shrink-0 items-center gap-1 rounded-pill px-2 text-xs", p.look)}>
      <span aria-hidden className={p.dot} />{p.word}
    </span>
  );
}

/** A pill for a kind of record item: Note, Decision, Fact, Promise. */
export function Tag({ children }: { children: ReactNode }) {
  return <span className="inline-flex h-5 items-center rounded-pill bg-surface-selected px-2 text-xs text-text-secondary">{children}</span>;
}

// ---------------------------------------------------------------- B14 segmented control

export function Segmented<T extends string>(props: {
  options: { value: T; label: string; icon?: LucideIcon }[]; value: T | null; onChange: (v: T | null) => void;
  label: string; small?: boolean; keepFocus?: boolean; allowNone: true;
}): JSX.Element;
export function Segmented<T extends string>(props: {
  options: { value: T; label: string; icon?: LucideIcon }[]; value: T; onChange: (v: T) => void;
  label: string; small?: boolean; keepFocus?: boolean; allowNone?: false;
}): JSX.Element;
export function Segmented<T extends string>({ options, value, onChange, label, small, keepFocus, allowNone }: {
  options: { value: T; label: string; icon?: LucideIcon }[]; value: T | null;
  onChange: ((v: T) => void) | ((v: T | null) => void); label: string; small?: boolean;
  /** Inside the composer: a press does not take focus from the text box, so a phone keyboard stays open. */
  keepFocus?: boolean;
  /** With it no option starts selected, and pressing the selected option again unselects it. */
  allowNone?: boolean;
}): JSX.Element {
  const send = onChange as (v: T | null) => void;
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const found = options.findIndex((o) => o.value === value);
  const at = allowNone ? found : Math.max(0, found);
  const tabAt = at < 0 ? 0 : at;
  const move = (e: KeyboardEvent) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const from = at < 0 ? (step > 0 ? -1 : 0) : at;
    const next = (from + step + options.length) % options.length;
    send(options[next].value);
    refs.current[next]?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} onKeyDown={move}
      className="segmented relative grid rounded-pill p-0.5"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      <span aria-hidden className={cx("segmented-thumb absolute inset-y-0.5 left-0.5 rounded-pill transition-transform duration-base ease-out", at < 0 && "opacity-0")}
        style={{ width: `calc((100% - 4px) / ${options.length})`, transform: `translateX(${Math.max(0, at) * 100}%)` }} />
      {options.map((o, i) => {
        const on = i === at;
        const Icon = o.icon;
        return (
          <button key={o.value} ref={(el) => { refs.current[i] = el; }} type="button" role="radio" aria-checked={on}
            aria-label={Icon ? o.label : undefined} title={Icon ? o.label : undefined}
            tabIndex={i === tabAt ? 0 : -1} onClick={() => send(allowNone && on ? null : o.value)}
            onMouseDown={keepFocus ? (e) => e.preventDefault() : undefined}
            className={cx("relative inline-flex items-center justify-center gap-1 rounded-pill px-3 font-medium",
              "transition-colors duration-fast ease-out focus-visible:-outline-offset-2",
              "before:absolute before:inset-x-0 before:-inset-y-1.5 before:content-['']",
              small ? "h-9 text-sm" : "h-10 text-sm",
              on ? "text-action-text" : "text-text-secondary hover:text-text")}>
            {Icon ? <Icon aria-hidden className="size-4" strokeWidth={on ? 2 : 1.75} /> : o.label}
          </button>
        );
      })}
    </div>
  );
}

/** One thing that is on or off. The whole line is the button. */
export function Switch({ title, line, on, waiting, disabled, onChange }: { title: string; line?: string; on: boolean; waiting?: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-busy={waiting || undefined} disabled={disabled} onClick={() => { if (!waiting) onChange(!on); }}
      className="btn flex min-h-tap w-full items-center justify-between gap-4 px-4 py-3 text-left text-md text-text transition-colors duration-fast ease-out enabled:hover:bg-surface-hover enabled:active:bg-surface-selected disabled:cursor-not-allowed disabled:text-text-disabled focus-visible:-outline-offset-2">
      <span className="min-w-0"><span className="block break-words">{title}</span>{line !== undefined && <span className="block break-words text-sm text-text-secondary">{line}</span>}</span>
      <span className="flex shrink-0 items-center gap-3">
        {waiting && <Ring />}
        <span aria-hidden className={cx("flex h-6 w-10 items-center rounded-pill border p-0.5 transition-colors duration-fast ease-out", on ? "justify-end border-action bg-action" : "justify-start border-border-control bg-surface")}>
          <span className={cx("size-4 rounded-pill", on ? "bg-action-text" : "bg-text-secondary")} />
        </span>
      </span>
    </button>
  );
}

// ---------------------------------------------------------------- B15 skeleton

/** True once loading has lasted 150 ms; then stays true for at least 300 ms, so nothing flashes. */
export function useShowSkeleton(loading: boolean): boolean {
  const [show, setShow] = useState(false);
  const since = useRef(0);
  useEffect(() => {
    if (loading) {
      const t = setTimeout(() => { since.current = Date.now(); setShow(true); }, 150);
      return () => clearTimeout(t);
    }
    if (!show) return;
    const t = setTimeout(() => setShow(false), Math.max(0, 300 - (Date.now() - since.current)));
    return () => clearTimeout(t);
  }, [loading, show]);
  return show;
}

export function SkeletonRows({ rows = 3, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <div aria-busy="true" className="list-group">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="list-row flex min-h-14 flex-col justify-center gap-2 px-4 py-3">
          <span className="skeleton block h-3 w-1/2 rounded-inner" />
          <span className="skeleton block h-2.5 w-3/4 rounded-inner" />
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- B16 empty, error, offline

export function Empty({ icon: Icon, title, children, action }: {
  icon?: LucideIcon; title: string; children?: ReactNode; action?: ReactNode;
}) {
  return (
    <section className="border-t-2 border-text pt-5">
      <div className="max-w-form">
        {Icon && <Icon aria-hidden className="mb-3 size-6 text-text" strokeWidth={2} />}
        <h2 className="text-xl">{title}</h2>
        {children && <div className="mt-2 text-md text-text-secondary">{children}</div>}
        {action && <div className="mt-5 flex">{action}</div>}
      </div>
    </section>
  );
}

export function ErrorState({ title, reason, onRetry }: { title: string; reason: string; onRetry?: () => void }) {
  return (
    <section role="alert" className="border-t-2 border-danger pt-5">
      <div className="max-w-form">
        <CircleAlert aria-hidden className="mb-3 size-6 text-danger" strokeWidth={2} />
        <h2 className="text-xl">{title}</h2>
        <p className="mt-2 text-md text-text-secondary">{reason}</p>
        {onRetry && <div className="mt-5 flex"><Button look="secondary" onClick={onRetry}>Try again</Button></div>}
      </div>
    </section>
  );
}

/** Online or not, as the browser knows it. */
export function useOnline(): boolean {
  const [on, setOn] = useState(() => navigator.onLine);
  useEffect(() => {
    const up = () => setOn(true);
    const down = () => setOn(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); };
  }, []);
  return on;
}

export { cx };
