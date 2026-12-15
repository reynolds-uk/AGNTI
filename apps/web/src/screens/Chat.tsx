// C3 by hand: what you say shows at once, is kept in the record, and can be taken back (DS1 B4, B12, B20).
// Answers from a model arrive in order A3.
import { useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { ArrowUp, ChevronDown, MessageSquare, RotateCw } from "lucide-react";
import { api } from "../api.ts";
import type { Item, Kind } from "../api.ts";
import { Empty, Page, Segmented, Tag, cx, useDesk } from "../ui.tsx";
import { Toast } from "../overlays.tsx";
import type { ToastMessage } from "../overlays.tsx";

export const KIND_LABEL: Record<Kind, string> = { note: "Note", decision: "Decision", fact: "Fact", commitment: "Promise" };
const KINDS = (Object.keys(KIND_LABEL) as Kind[]).map((value) => ({ value, label: KIND_LABEL[value] }));

interface Said {
  key: number;
  text: string;
  kind: Kind;
  state: "sending" | "kept" | "failed" | "undone";
  item?: Item;
  undoUntil?: number;
}

let keys = 0;

export function Chat() {
  const [said, setSaid] = useState<Said[]>([]);
  const [text, setText] = useState("");
  const [kind, setKind] = useState<Kind>("note");
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [kindMenuOpen, setKindMenuOpen] = useState(false);
  const [, redraw] = useState(0);
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const kindMenu = useRef<HTMLDivElement>(null);
  const desk = useDesk();

  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [said.length]);
  // Re-draw once when the next Undo window closes; no ticking clock.
  useEffect(() => {
    const open = said.filter((s) => s.state === "kept" && s.undoUntil && s.undoUntil > Date.now());
    if (open.length === 0) return;
    const next = Math.min(...open.map((s) => s.undoUntil!)) - Date.now();
    const t = setTimeout(() => redraw((n) => n + 1), next + 50);
    return () => clearTimeout(t);
  }, [said]);
  // The text area grows from one line to six (24 to 144 px), then scrolls.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
  }, [text]);
  // The kind menu closes on Esc or a press outside it.
  useEffect(() => {
    if (!kindMenuOpen) return;
    const outside = (e: PointerEvent) => {
      if (!kindMenu.current?.contains(e.target as Node)) setKindMenuOpen(false);
    };
    const esc = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setKindMenuOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", esc);
    };
  }, [kindMenuOpen]);

  const patch = (key: number, p: Partial<Said>) => setSaid((all) => all.map((s) => (s.key === key ? { ...s, ...p } : s)));

  const undo = async (key: number, id: number) => {
    await api.undo(id);
    patch(key, { state: "undone" });
  };

  const send = async (words: string, k: Kind, key: number) => {
    try {
      const r = await api.save(words, k);
      patch(key, { state: "kept", item: r.item, undoUntil: Date.parse(r.undoUntil) });
      setToast({ id: key, text: `Kept as a ${KIND_LABEL[k].toLowerCase()}`, onUndo: () => undo(key, r.item.id) });
    } catch (err) {
      patch(key, { state: "failed" });
      setToast({ id: key, text: `Not kept: ${(err as Error).message}`, error: true, onRetry: () => { setToast(null); patch(key, { state: "sending" }); void send(words, k, key); } });
    }
  };

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const words = text.trim();
    if (!words) return;
    const key = ++keys;
    // Shown at once (rule 10); the server's answer follows.
    setSaid((s) => [...s, { key, text: words, kind, state: "sending" }]);
    setText("");
    void send(words, kind, key);
  };

  const keyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (desk && e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
  };

  return (
    <Page title="Chat" bottom="composer">
      {said.length === 0 ? (
        <Empty icon={MessageSquare} title="Ask, or tell me something to keep">
          What you say here is kept in your record at once, and can be taken back for five minutes. Answers from a model come next.
        </Empty>
      ) : (
        <ol className="flex flex-col gap-3" aria-label="What you said" aria-live="polite">
          {said.map((s) => {
            const open = s.state === "kept" && (s.undoUntil ?? 0) > Date.now();
            return (
              <li key={s.key} className="ml-auto flex max-w-[85%] flex-col items-end">
                <div className={cx("rounded-card bg-surface-selected px-4 py-2 text-md",
                  s.state === "undone" && "text-text-tertiary line-through", s.state === "sending" && "text-text-secondary")}>
                  {s.text}
                </div>
                <div className="text-sm mt-1 flex min-h-6 items-center gap-2 text-text-tertiary">
                  {s.state === "sending" && <span>Keeping…</span>}
                  {s.state === "kept" && <><Tag>{KIND_LABEL[s.kind]}</Tag><span>Kept</span></>}
                  {s.state === "undone" && <span>Taken back</span>}
                  {s.state === "failed" && <span className="text-danger">Not kept</span>}
                  {s.state === "failed" && (
                    <button type="button" className="-my-2 inline-flex min-h-tap items-center gap-1 px-1 font-medium text-text hover:underline"
                      onClick={() => { patch(s.key, { state: "sending" }); void send(s.text, s.kind, s.key); }}>
                      <RotateCw aria-hidden className="size-4" strokeWidth={1.75} />Retry
                    </button>
                  )}
                  {open && s.item && (
                    <button type="button" className="-my-2 min-h-tap px-1 font-medium text-text hover:underline"
                      onClick={() => undo(s.key, s.item!.id)}>Undo</button>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <div ref={end} className="h-6 shrink-0" />

      {/* B4: the composer. Sits above the tab bar on a phone, on the keyboard while typing, at the column's foot on desk. */}
      <form onSubmit={submit} className="composer sticky z-20 mt-auto rounded-card border border-border-strong bg-surface p-3 transition-colors duration-fast focus-within:border-accent">
        <textarea ref={box} rows={1} aria-label="Ask, or tell me something to keep" placeholder="Ask, or tell me something to keep"
          value={text} onChange={(e) => setText(e.target.value)} onKeyDown={keyDown} enterKeyHint={desk ? "send" : "enter"}
          className="block max-h-36 w-full resize-none bg-transparent text-md text-text placeholder:text-text-tertiary focus:outline-none" />
        <div className="mt-2 flex items-center justify-between gap-2">
          <div className="kind-segments">
            <Segmented label="Kind" small keepFocus value={kind} onChange={setKind} options={KINDS} />
          </div>
          <div ref={kindMenu} className="kind-compact relative">
            <button type="button" aria-label={`Kind: ${KIND_LABEL[kind]}`} aria-haspopup="menu" aria-expanded={kindMenuOpen}
              onClick={() => setKindMenuOpen((open) => !open)} onMouseDown={(e) => e.preventDefault()}
              className="btn inline-flex h-tap shrink-0 items-center gap-1 whitespace-nowrap rounded-control px-3 text-xs font-medium text-text-secondary transition-colors duration-fast ease-out enabled:hover:bg-surface-hover enabled:hover:text-text enabled:active:bg-surface-selected focus-visible:-outline-offset-2">
              {KIND_LABEL[kind]}
              <ChevronDown aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
            </button>
            {kindMenuOpen && (
              <div role="menu" aria-label="Kind"
                className="absolute bottom-full left-0 z-30 mb-2 flex min-w-full flex-col gap-1 rounded-card bg-surface-raised p-1 shadow-menu">
                {KINDS.map((o) => (
                  <button key={o.value} type="button" role="menuitemradio" aria-checked={o.value === kind}
                    onClick={() => { setKind(o.value); setKindMenuOpen(false); }}
                    onMouseDown={(e) => e.preventDefault()}
                    className={cx("flex min-h-tap w-full items-center whitespace-nowrap rounded-control px-3 text-left text-sm transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2",
                      o.value === kind ? "bg-surface-selected text-text" : "text-text-secondary")}>
                    {o.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <SendButton disabled={!text.trim()} />
        </div>
      </form>
      <Toast toast={toast} onGone={() => setToast(null)} above="composer" />
    </Page>
  );
}

function SendButton({ disabled }: { disabled: boolean }) {
  return (
    <button type="submit" aria-label="Keep" title="Keep" disabled={disabled} onMouseDown={(e) => e.preventDefault()}
      className="btn relative flex size-9 shrink-0 items-center justify-center rounded-control bg-action text-action-text transition-colors duration-fast ease-out enabled:hover:bg-action-hover enabled:active:bg-action-pressed disabled:bg-surface-selected disabled:text-text-disabled disabled:cursor-not-allowed before:absolute before:-inset-1 before:content-['']">
      <ArrowUp aria-hidden className="size-5" strokeWidth={2} />
    </button>
  );
}

