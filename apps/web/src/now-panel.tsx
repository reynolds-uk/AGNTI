// What is being done right now, at the side of every page on a desk: how long it has been going, and a way to stop it.
import { Pause, Square } from "lucide-react";
import type { WorkDo, WorkItem } from "../../../packages/shared/src/work-item.ts";
import { elapsed } from "./work-list-model.ts";
import { doWork, useSince, useWork } from "./work-live.ts";
import { IconButton } from "./ui.tsx";
import { WorkMark } from "./work-rows.tsx";

const MOST = 4;

export function NowPanel({ onOpen, onAll, tell }: { onOpen: (i: WorkItem) => void; onAll: () => void; tell: (words: string) => void }) {
  const { view, at, busy } = useWork();
  const working = (view?.items ?? []).filter((i) => i.state === "working");
  const waiting = (view?.items ?? []).filter((i) => i.state === "next").length;
  const since = useSince(at, working.length > 0);
  const held = view?.held !== null && view?.held !== undefined;
  if (working.length === 0 && !held) return null;
  const act = (i: WorkItem, what: WorkDo): void => { void doWork(i.key, what).catch((e: unknown) => tell(e instanceof Error && e.message !== "" ? e.message : "That did not work. Try again.")); };
  return (
    <section aria-label="Working now" className="mt-8 hidden min-h-0 flex-col px-5 side:flex">
      <h2 className="px-3 text-sm font-medium text-text-tertiary">{held && working.length === 0 ? "Everything is paused" : "Working now"}</h2>
      <ul className="mt-1 flex flex-col overflow-y-auto">
        {working.slice(0, MOST).map((i) => (
          <li key={i.key} className="group flex items-start gap-1">
            <button type="button" onClick={() => onOpen(i)} className="flex min-h-tap min-w-0 flex-1 items-start gap-2 rounded-control px-3 py-2 text-left transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected">
              <WorkMark item={i} />
              <span className="flex min-w-0 flex-col"><span className="line-clamp-2 break-words text-sm text-text">{i.title}</span>{i.seconds !== null && <span className="font-mono text-xs tabular text-text-tertiary">{elapsed(i.seconds + since)}</span>}</span>
            </button>
            {i.can.includes("pause") ? <IconButton icon={Pause} label={`Pause: ${i.title}`} side="right" disabled={busy.has(i.key)} onClick={() => act(i, "pause")} />
              : i.can.includes("stop") && <IconButton icon={Square} label={`Stop: ${i.title}`} side="right" disabled={busy.has(i.key)} onClick={() => act(i, "stop")} />}
          </li>
        ))}
      </ul>
      {(working.length > MOST || waiting > 0 || held) && <button type="button" onClick={onAll} className="min-h-tap rounded-control px-3 text-left text-sm text-text-secondary transition-colors duration-fast ease-out hover:text-text active:bg-surface-selected">{working.length > MOST ? `${working.length - MOST} more` : waiting > 0 ? `${waiting} next` : "See Work"}</button>}
    </section>
  );
}
