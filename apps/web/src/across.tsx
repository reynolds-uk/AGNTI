// Where every project stands, on the Projects screen. A row says what is going on, what is stuck and what comes next.
// What asks for the owner stands on yellow, and those projects come first.
import { useEffect, useRef, useState } from "react";
import { ChevronRight, FileUp, MessageSquare } from "lucide-react";
import { api } from "./api.ts";
import { AisWords } from "./ais-parts.tsx";
import { ACROSS_AGAIN, ACROSS_ASK, ACROSS_EMPTY, ACROSS_OFFER, ACROSS_WRITE, LAST_KEPT, acrossWords, leftWords, needWords, nothingKept, readerWords, toRead } from "./across-model.ts";
import type { AcrossView, StandView } from "./across-model.ts";
import { itemCountWords, lastChangedWords } from "./projects-model.ts";
import type { ProjectLine } from "./projects-model.ts";
import { BRING_IN_TITLE } from "./start-words.ts";
import { Button, cx, useOnline } from "./ui.tsx";

const LOOK_MS = 2_500;
/** After a look that got no answer. */
const AGAIN_MS = 15_000;

export interface Across { view: AcrossView | null; asking: boolean; failed: string | null; readAll: () => void; /** Looks again now, as after a project was added. */ look: () => void }

export function useAcross(refreshKey: number): Across {
  const [view, setView] = useState<AcrossView | null>(null);
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const online = useOnline();
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const [missed, setMissed] = useState(0);
  // The list stands without it until AGNTI answers.
  const look = (): void => { void api.across().then((v) => { if (live.current) { setView(v); setMissed(0); } }).catch(() => { if (live.current) setMissed((n) => n + 1); }); };
  useEffect(look, [refreshKey, online]);
  useEffect(() => {
    if (missed === 0 || !online) return;
    const timer = setTimeout(look, AGAIN_MS);
    return () => clearTimeout(timer);
  }, [missed, online]);
  const busy = view !== null && view.left > 0;
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(look, LOOK_MS);
    return () => clearInterval(timer);
  }, [busy]);
  const readAll = (): void => {
    setAsking(true);
    setFailed(null);
    void api.readAll().then((v) => { if (live.current) setView(v); })
      .catch((e: unknown) => { if (live.current) setFailed(e instanceof Error ? e.message : "They could not be read. Try again."); })
      .finally(() => { if (live.current) setAsking(false); });
  };
  return { view, asking, failed, readAll, look };
}

/** Over the list: how many need the owner, asking about all of them, and having them read again. */
export function AcrossHead({ across, onAskAll, onBringIn, why }: { across: Across; onAskAll?: () => void; onBringIn?: () => void; why?: string }) {
  const { view, asking, failed, readAll } = across;
  if (view === null) return null;
  const all = [...view.stands.values()];
  const busy = view.left > 0;
  const none = all.every((s) => s.madeAt === null);
  const words = acrossWords(all);
  const canRead = view.writer !== null && toRead(all) > 0;
  // Until they were read once, that is the thing to do here.
  const first = none && canRead && !busy;
  // Names alone tell nobody anything: then the thing to do is to bring in what is known.
  if (onBringIn && nothingKept(view)) {
    return (
      <section aria-label="All your projects" className="flex flex-col items-start gap-3">
        <p className="max-w-reading text-md text-text-secondary">{ACROSS_EMPTY}</p>
        <Button icon={FileUp} onClick={onBringIn} disabled={why !== undefined} why={why}>{BRING_IN_TITLE}</Button>
      </section>
    );
  }
  if (all.length < 2 && !canRead && !busy) return null;
  return (
    <section aria-label="All your projects" className="flex flex-col items-start gap-3">
      {words !== "" ? <p className="text-lg font-medium text-text">{words}</p> : none && !busy && <p className="text-md text-text-secondary">{ACROSS_OFFER}</p>}
      <div className="flex flex-wrap gap-2">
        {first && <Button waiting={asking} onClick={readAll} disabled={why !== undefined} why={why}>{ACROSS_WRITE}</Button>}
        {all.length > 1 && onAskAll && view.writer !== null && <Button look={first ? "secondary" : "primary"} icon={MessageSquare} onClick={onAskAll} disabled={why !== undefined} why={why}>{ACROSS_ASK}</Button>}
        {!first && !busy && canRead && <Button look="secondary" waiting={asking} onClick={readAll} disabled={why !== undefined} why={why}>{ACROSS_AGAIN}</Button>}
      </div>
      <p role="status" className="text-sm text-text-secondary">{busy ? leftWords(view.left) : <AisWords words={readerWords(view)} />}</p>
      {failed !== null && <p role="alert" className="text-md text-danger break-words">{failed}</p>}
    </section>
  );
}

/** One project: its name, what needs the owner, and where it stands. With the room, the rows of a list read across as a table. */
export function ProjectRow({ line, stand, onOpen, selected }: { line: ProjectLine; stand: StandView | undefined; onOpen: () => void; selected: boolean }) {
  const need = needWords(stand);
  const parts: { name: string; text: string | null; last?: string | null }[] = [{ name: "Now", text: stand?.now ?? stand?.goal ?? null, last: stand?.latest ?? null }, { name: "Stuck", text: stand?.stuck ?? null }, { name: "Next", text: stand?.next ?? null }];
  return (
    <li className="list-row">
      <button type="button" onClick={onOpen} aria-current={selected || undefined}
        className={cx("stand relative min-h-tap w-full px-4 py-4 text-left transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2", selected && "row-selected bg-surface-selected")}>
        <span className="stand-name flex min-w-0 flex-col items-start gap-1.5">
          <span className="max-w-full break-words text-lg text-text">{line.title}</span>
          {need !== "" && <span className="rounded-inner bg-mark px-2 py-0.5 text-sm font-medium text-mark-text">{need}</span>}
          <span className="text-sm text-text-secondary">{stand?.lastChanged ? `${itemCountWords(line.project.total)}, ${lastChangedWords({ lastChanged: stand.lastChanged })}` : line.line}</span>
        </span>
        {parts.map((p) => (
          <span key={p.name} className={cx("stand-part min-w-0 text-md", p.text === null && !p.last && "stand-none")}>
            <span className="stand-label text-text-tertiary">{p.text === null && p.last ? "Last" : p.name}</span>
            {p.text !== null ? <span className="line-clamp-3 min-w-0 break-words text-text">{p.text}</span>
              : p.last ? <span className="line-clamp-3 min-w-0 break-words text-text-secondary"><span className="stand-last">{LAST_KEPT}: </span>{p.last}</span> : null}
          </span>
        ))}
        <ChevronRight aria-hidden className="stand-go size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />
      </button>
    </li>
  );
}
/** What stands over the columns. It is said in each row as well, so nobody is read it twice. */
export const StandHead = ({ title, count }: { title: string; count: number }) => (
  <div className="stand-head px-4 pb-2">
    <h2 className="flex items-baseline gap-2 text-md font-semibold text-text">{title}<span className="tabular font-normal text-text-tertiary">{count}</span></h2>
    {["Now", "Stuck", "Next"].map((w) => <span key={w} aria-hidden className="text-sm text-text-tertiary">{w}</span>)}
    <span />
  </div>
);
