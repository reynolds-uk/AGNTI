// One row of work, the same wherever work is shown: how it stands, what it is, one line about it, and what can be done.
// Design: the state is a mark at the front, never a coloured label. What moves, moves; what is the owner's is yellow.
// Design: the one or two things done most stand on the row. The rest is behind its menu, always in the same order.
import { useId, useRef, useState } from "react";
import type { DragEvent } from "react";
import { ArrowDown, ArrowUp, Check, CircleAlert, CirclePlay, Clock, Eye, GripVertical, MessageSquarePlus, Pause, Pencil, Repeat, RotateCcw, Square, Trash2, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { WorkDo, WorkItem } from "../../../packages/shared/src/work-item.ts";
import { Dialog, Sheet } from "./overlays.tsx";
import { MoreMenu } from "./more-menu.tsx";
import type { MoreItem } from "./more-menu.tsx";
import { Button, ListGroup, cx, fieldBase, useDesk } from "./ui.tsx";
import { askFirst, doWords, elapsed, isOnce, mainDo, metaWords, moved, openWords, workLine } from "./work-list-model.ts";
import { doWork, moveWork, useSince, useWork } from "./work-live.ts";

const ICONS: Record<WorkDo, LucideIcon> = { stop: Square, pause: Pause, go: CirclePlay, more: MessageSquarePlus, now: CirclePlay, again: RotateCcw, away: Trash2, end: X, change: Pencil };
const said = (e: unknown): string => (e instanceof Error && e.message !== "" ? e.message : "That did not work. Try again.");

export function WorkMark({ item }: { item: Pick<WorkItem, "state" | "bad" | "can" | "line"> }) {
  const box = "flex size-5 shrink-0 items-center justify-center";
  const icon = (Icon: LucideIcon, tone: string) => <span aria-hidden className={box}><Icon className={cx("size-4", tone)} strokeWidth={2} /></span>;
  switch (item.state) {
    case "working": return <span aria-hidden className={box}><span className="size-2.5 rounded-pill bg-text pulse" /></span>;
    case "you": return item.bad ? icon(CircleAlert, "text-danger") : <span aria-hidden className={box}><span className="size-2.5 rounded-pill bg-mark" /></span>;
    case "next": return <span aria-hidden className={box}><span className="size-2.5 rounded-pill border-2 border-text-tertiary" /></span>;
    case "paused": return icon(Pause, item.bad ? "text-danger" : "text-text-secondary");
    case "repeat": return item.bad ? icon(CircleAlert, "text-danger") : icon(item.can.includes("go") ? Pause : isOnce(item) ? Clock : Repeat, "text-text-tertiary");
    case "failed": return icon(CircleAlert, "text-danger");
    case "stopped": return icon(Square, "text-text-tertiary");
    case "done": return icon(Check, "text-text-tertiary");
  }
}

/** What can be done to work anywhere, with what is asked first and what went wrong. `extra` does what only a page of its own can. */
export function useWorkDoing(tell: (words: string) => void, extra: Partial<Record<WorkDo, (i: WorkItem) => void>> = {}) {
  const [asking, setAsking] = useState<{ item: WorkItem; what: WorkDo } | null>(null);
  const [adding, setAdding] = useState<WorkItem | null>(null);
  const now = (i: WorkItem, what: WorkDo): void => { void doWork(i.key, what).catch((e: unknown) => tell(said(e))); };
  const press = (i: WorkItem, what: WorkDo): void => {
    const own = extra[what];
    if (own !== undefined) own(i);
    else if (what === "more") setAdding(i);
    else if (askFirst(i, what) !== null) setAsking({ item: i, what });
    else now(i, what);
  };
  const first = asking === null ? null : askFirst(asking.item, asking.what);
  const drawn = (
    <>
      <Dialog open={first !== null} title={first?.title ?? ""} body={first?.body ?? ""} action={first?.action ?? ""} cancel={first?.keep} danger
        onAction={() => { if (asking !== null) now(asking.item, asking.what); setAsking(null); }} onCancel={() => setAsking(null)} />
      <SayMore item={adding} onClose={() => setAdding(null)} />
    </>
  );
  return { press, drawn };
}

/** Something to add to work that is waiting, resting or going on. */
export function SayMore({ item, onClose, onSay }: { item: Pick<WorkItem, "key" | "state" | "title"> | null; onClose: () => void; /** Told in another way than through the list. */ onSay?: (words: string) => Promise<void> }) {
  const [words, setWords] = useState("");
  const [failed, setFailed] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const id = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const send = async (): Promise<void> => {
    if (item === null || waiting) return;
    if (words.trim() === "") { box.current?.focus(); return; }
    setWaiting(true);
    setFailed(null);
    try { await (onSay === undefined ? doWork(item.key, "more", words.trim()) : onSay(words.trim())); setWords(""); onClose(); } catch (e) { setFailed(said(e)); } finally { setWaiting(false); }
  };
  return (
    <Sheet open={item !== null} title="Say more" onClose={onClose}
      footer={<div className="flex w-full flex-col gap-2">{failed !== null && <p role="alert" className="break-words text-md text-danger">{failed}</p>}<Button wide waiting={waiting} onClick={() => { void send(); }}>Add it</Button></div>}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <p className="break-words text-md font-semibold text-text">{item?.title}</p>
        <div className="flex flex-col">
          <label htmlFor={id} className="mb-2 text-sm font-medium text-text">What should it also know or do?</label>
          <textarea ref={box} id={id} value={words} maxLength={4000} onChange={(e) => { setWords(e.target.value); setFailed(null); }} className={cx(fieldBase, "min-h-28 border-border-control py-2")} />
        </div>
        <p className="text-sm text-text-secondary">{item?.state === "working" ? "It stops where it is, keeps what it has done, and goes on at once with this added." : "It is added to what you asked for, and counts when it goes on."}</p>
      </form>
    </Sheet>
  );
}

export function WorkRow({ item, now, onOpen, onDo, order, selected = false, small = false }: {
  item: WorkItem; now: Date; onOpen: ((i: WorkItem) => void) | null; onDo: (i: WorkItem, what: WorkDo) => void;
  /** Where it stands in the line, and how it is moved. */
  order?: { up: (() => void) | null; down: (() => void) | null; first: (() => void) | null };
  selected?: boolean; /** Beside other things: nothing but what is done most. */ small?: boolean;
}) {
  const { at, busy } = useWork();
  const since = useSince(at, item.seconds !== null);
  const waiting = busy.has(item.key);
  const desk = useDesk();
  // On a phone what stands by keeps to its menu, or the list is mostly buttons.
  const main = desk || !["repeat", "failed", "stopped"].includes(item.state) ? mainDo(item) : [];
  const rest: MoreItem[] = [
    ...(onOpen !== null && item.opens !== null ? [{ label: openWords(item), icon: Eye, onPress: () => onOpen(item) }] : []),
    ...(order?.first ? [{ label: "Do this first", icon: ArrowUp, onPress: order.first }] : []),
    ...(order?.up ? [{ label: "Move up", icon: ArrowUp, onPress: order.up }] : []),
    ...(order?.down ? [{ label: "Move down", icon: ArrowDown, onPress: order.down }] : []),
    ...item.can.filter((w) => !main.includes(w)).map((w) => ({ label: doWords(item, w), icon: ICONS[w], onPress: () => onDo(item, w), danger: w === "end" || (w === "away" && askFirst(item, w) !== null) })),
  ];
  const meta = metaWords(item, now);
  const text = (
    <>
      <span className={cx("break-words text-md text-text", small ? "line-clamp-1" : "line-clamp-2", item.state === "you" || item.state === "working" ? "font-semibold" : "font-medium")}>{item.title}</span>
      <span className={cx("break-words text-sm", small ? "line-clamp-1" : "line-clamp-2", item.bad ? "text-danger" : "text-text-secondary")}>{workLine(item)}</span>
      {!small && meta !== "" && <span className="break-words text-sm text-text-tertiary">{meta}</span>}
    </>
  );
  const looks = main.length === 0 && item.state === "you" && onOpen !== null && item.opens !== null;
  return (
    <div className={cx("flex items-start gap-3 rounded-control px-4 py-3", selected && "bg-surface-selected")}>
      <span className="flex h-6 items-center"><WorkMark item={item} /></span>
      <div className="flex min-w-0 flex-1 flex-col gap-x-4 gap-y-2 sm:flex-row sm:items-start">
        {onOpen !== null ? (
          <button type="button" onClick={() => onOpen(item)} className="flex min-h-tap min-w-0 flex-1 flex-col gap-0.5 rounded-control text-left decoration-2 underline-offset-4 hover:underline active:text-text-secondary">{text}</button>
        ) : <div className="flex min-w-0 flex-1 flex-col gap-0.5">{text}</div>}
        <div className="flex shrink-0 items-center gap-2 empty:hidden">
          {item.seconds !== null && <span className="min-w-16 text-sm font-mono tabular text-text-secondary sm:text-right">{elapsed(item.seconds + since)}</span>}
          {looks && <Button look="secondary" onClick={() => onOpen(item)}>{openWords(item)}</Button>}
          {main.map((w) => <Button key={w} look={w === "stop" ? "quiet" : "secondary"} waiting={waiting} label={`${doWords(item, w)}: ${item.title}`} onClick={() => onDo(item, w)}>{doWords(item, w)}</Button>)}
        </div>
      </div>
      {!small && <div className="-mr-3 -mt-2.5 shrink-0 sm:-mt-0.5"><MoreMenu label={`More for ${item.title}`} items={rest} /></div>}
    </div>
  );
}

/** The rows of one group. What waits can be put in another order: by its handle on a desk, and by its menu everywhere. */
export function WorkRows({ title, items, now, onOpen, onDo, tell, selected = null, sorts = false }: {
  title: string; items: WorkItem[]; now: Date; onOpen: (i: WorkItem) => void; onDo: (i: WorkItem, what: WorkDo) => void; tell: (words: string) => void; selected?: string | null; /** These wait in line. */ sorts?: boolean;
}) {
  const desk = useDesk();
  const [held, setHeld] = useState<string | null>(null);
  const [over, setOver] = useState<{ key: string; after: boolean } | null>(null);
  // Only what waits in AGNTI's own line has a place to be moved to.
  const line = items.filter((i) => i.kind === "change" || i.kind === "standing");
  const move = (key: string, before: string | null): void => { void moveWork(key, before).catch((e: unknown) => tell(said(e))); };
  const step = (key: string, by: -1 | 1): (() => void) | null => { const to = moved(line, key, by); return to === null ? null : () => move(key, to.before); };
  const drop = (e: DragEvent): void => {
    e.preventDefault();
    if (held !== null && over !== null && over.key !== held) {
      const at = line.findIndex((i) => i.key === over.key), next = over.after ? line.slice(at + 1).find((i) => i.key !== held)?.key ?? null : over.key;
      move(held, next);
    }
    setHeld(null);
    setOver(null);
  };
  return (
    <ListGroup label={title}>
      {items.map((i) => {
        const mine = sorts && line.includes(i) && line.length > 1;
        return (
          <li key={i.key} className={cx("list-row", held === i.key && "opacity-50", over?.key === i.key && held !== i.key && (over.after ? "drop-after" : "drop-before"))}
            onDragOver={mine && held !== null ? (e) => { e.preventDefault(); const box = e.currentTarget.getBoundingClientRect(); setOver({ key: i.key, after: e.clientY > box.top + box.height / 2 }); } : undefined} onDrop={mine ? drop : undefined}>
            <div className="flex items-start">
              {mine && desk && (
                <span draggable aria-hidden title="Drag to another place" className="relative z-10 -mr-3 ml-1 flex h-12 w-5 shrink-0 cursor-grab items-center justify-center text-text-tertiary hover:text-text active:cursor-grabbing"
                  onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", i.title); const row = e.currentTarget.closest("li"); if (row) e.dataTransfer.setDragImage(row, 12, 20); setHeld(i.key); }} onDragEnd={() => { setHeld(null); setOver(null); }}>
                  <GripVertical className="size-4" strokeWidth={1.75} />
                </span>
              )}
              <div className="min-w-0 flex-1">
                <WorkRow item={i} now={now} onOpen={onOpen} onDo={onDo} selected={selected === i.key}
                  order={mine ? { first: line.indexOf(i) > 1 ? () => move(i.key, line[0]!.key) : null, up: step(i.key, -1), down: step(i.key, 1) } : undefined} />
              </div>
            </div>
          </li>
        );
      })}
    </ListGroup>
  );
}
