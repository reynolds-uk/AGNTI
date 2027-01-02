// The first set-up's list of AIs. Two things are asked, and they are kept apart: which AIs to connect, as many as the owner
// likes, and which one of them answers. An AI is set up where it stands in the list, and nothing opens elsewhere for it.
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { changeAi, chooseForChat, tryAi } from "./ais-api.ts";
import type { Ai, Ais } from "./ais-api.ts";
import { AIS_DOOR, MODELS_WHAT, modelLine, offersSignIn } from "./ais-model.ts";
import { InstallPart, LocalPart, SignInPart } from "./ais-connect.tsx";
import { AiMark, TriedLine, Wrong, useWork } from "./ais-parts.tsx";
import { ModelPicker } from "./ais-sheets.tsx";
import { connectSteps, connectWord, inOrder, isConnected, moreTitle, readyLine, readyTitle, startAiLine } from "./start-model.ts";
import { Button, Ring, SectionHeader, cx } from "./ui.tsx";

/** One of those that are connected. The whole row is the choice, and the circle says that only one can be on. */
function ReadyRow({ ai, on, busy, trying, onPick }: { ai: Ai; on: boolean; busy: boolean; trying: boolean; onPick: () => void }) {
  const { words, bad } = readyLine(ai, trying);
  return (
    <button type="button" role="radio" aria-checked={on} aria-busy={busy || undefined} onClick={busy ? undefined : onPick}
      className="flex min-h-tap w-full items-center gap-3 border-t border-border px-4 py-3 text-left transition-colors duration-fast ease-out first:border-t-0 hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2 lg:py-2">
      <AiMark ai={ai} />
      <span className="min-w-0 flex-1">
        <span className="block break-words text-md text-text">{ai.name}</span>
        <span className={cx("block break-words text-sm", bad ? "text-danger" : "text-text-secondary")}>{words}</span>
      </span>
      {on && <span className="text-sm font-medium text-text">Answers you</span>}
      <span className="flex size-6 shrink-0 items-center justify-center">
        {busy ? <Ring /> : <span aria-hidden className={cx("flex size-5 items-center justify-center rounded-pill border", on ? "border-text bg-text" : "border-border-control")}>{on && <span className="size-2 rounded-pill bg-canvas" />}</span>}
      </span>
    </button>
  );
}

/** One that can be connected, with what it takes under it once it is open. */
export function ConnectRow({ mark, name, line, bad = false, word, open, busy = false, onToggle, children }: {
  mark: ReactNode; name: string; line: string; bad?: boolean; word: string; open: boolean; busy?: boolean; onToggle: () => void; children?: ReactNode;
}) {
  const id = useId(), part = useRef<HTMLDivElement>(null);
  // What it takes opens where the row is, which can be behind the foot of the page.
  useEffect(() => { if (open) part.current?.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }, [open]);
  return (
    <li className="list-row">
      <button type="button" aria-expanded={children === undefined ? undefined : open} aria-controls={open ? id : undefined} onClick={onToggle}
        className="group flex min-h-tap w-full items-center gap-3 px-4 py-3 text-left transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2 lg:py-2">
        {mark}
        <span className="min-w-0 flex-1">
          <span className="block break-words text-md text-text">{name}</span>
          <span className={cx("block break-words text-sm", bad ? "text-danger" : "text-text-secondary")}>{line}</span>
        </span>
        {busy && <Ring />}
        <span className="inline-flex h-9 shrink-0 items-center rounded-pill border border-border-control px-4 text-sm font-medium text-text">{word}</span>
      </button>
      {open && children !== undefined && <div ref={part} id={id} className="flex scroll-mb-28 flex-col gap-5 px-4 pb-6 pt-2 lg:pl-15">{children}</div>}
    </li>
  );
}

/** How far along a company's AI is: its program, the sign-in, and one word to see that it answers. */
function Steps({ ai, trying }: { ai: Ai; trying: boolean }) {
  return (
    <ol className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
      {connectSteps(ai, trying).map((s, i) => (
        <li key={s.words} aria-current={s.now ? "step" : undefined} className={cx("flex items-center gap-2", s.now ? "font-medium text-text" : "text-text-secondary")}>
          <span aria-hidden className={cx("flex size-5 items-center justify-center rounded-pill border text-xs", s.done ? "border-text bg-text text-canvas" : s.now ? "border-text" : "border-border-control")}>{s.done ? <Check className="size-3" strokeWidth={3} /> : i + 1}</span>
          {s.words}{s.done && <span className="sr-only">, done</span>}
        </li>
      ))}
    </ol>
  );
}

function SetUpHere({ ai, ais, trying, onTry, onChanged }: { ai: Ai; ais: Ais; trying: boolean; onTry: () => void; onChanged: () => void }) {
  const { doing, wrong, run } = useWork();
  if (ai.kind === "local") return <LocalPart ai={ai} onChanged={onChanged} />;
  if (ai.state === "off") return <p className="text-md text-text-secondary">{AIS_DOOR[ais.door === "closed" ? "closed" : "not-set-up"]}</p>;
  return (
    <>
      <Steps ai={ai} trying={trying} />
      {ai.note !== null && <p className="text-md text-text-secondary lg:text-sm">{ai.note}</p>}
      {trying ? <p role="status" className="flex min-h-tap items-center gap-3 text-md text-text"><Ring />Asking it one word, to see that it answers.</p> : (
        <>
          {ai.state === "failing" && ai.tried !== null && (
            <div className="flex flex-col items-start gap-3"><TriedLine tried={ai.tried} /><Button look="secondary" onClick={onTry}>Try again</Button></div>
          )}
          {ai.state === "not-installed" && <InstallPart ai={ai} onChanged={onChanged} />}
          {offersSignIn(ai) && <SignInPart key={ai.id} ai={ai} onChanged={onChanged} />}
          {ai.state === "needs-model" && (
            <ModelPicker models={ai.models} value={ai.model} own={false} busy={doing} line={(m) => modelLine(ai, m)} what={ai.suggests === undefined ? undefined : MODELS_WHAT[ai.suggests.why]} onPick={(m) => void run(`model:${m ?? ""}`, () => changeAi(ai.id, { model: m })).then(onChanged)} />
          )}
          {wrong !== null && <Wrong words={wrong} />}
        </>
      )}
    </>
  );
}

export function WhoAnswers({ ais, chosen, onChanged, onOpenKey, onAddKey }: {
  ais: Ais; chosen: Ai | null; onChanged: () => void; /** One with a key has a page of its own. */ onOpenKey: (id: string) => void; onAddKey: () => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [trying, setTrying] = useState<string | null>(null);
  const [news, setNews] = useState("");
  const { doing, wrong, run } = useWork();
  // The order is made once, so that no row moves under a finger. One that gets connected goes up to the others, and that is said.
  const order = useRef<string[] | null>(null);
  order.current ??= inOrder(ais.ais).map((a) => a.id);
  const place = (a: Ai): number => { const i = order.current!.indexOf(a.id); return i === -1 ? Infinity : i; };
  const all = ais.ais.filter((a) => a.only === undefined || a.kind === "key").sort((a, b) => place(a) - place(b) || 0);
  // One that is being set up stays where it is until it has answered.
  const opened = open === null ? null : ais.ais.find((a) => a.id === open) ?? null;
  const ready = all.filter((a) => a.id === chosen?.id || (isConnected(a) && a.id !== open)), more = all.filter((a) => !ready.includes(a));

  /** Asks it one word. Whoever cannot answer that is not said to be ready. */
  const tryOne = async (ai: Ai): Promise<boolean> => {
    setTrying(ai.id);
    const ok = await tryAi(ai.id).then((t) => t.ok).catch(() => false);
    setTrying((was) => (was === ai.id ? null : was));
    return ok;
  };
  const pick = async (ai: Ai): Promise<void> => {
    if (!await run(ai.id, () => chooseForChat(ai.id))) { onChanged(); return; }
    onChanged();
    if (ai.kind !== "local" && ai.state !== "ready") { await tryOne(ai); onChanged(); }
  };

  // The one that is being set up: once it can be asked it is asked, and once it has answered it is connected and its part closes.
  const latest = useRef(chosen);
  latest.current = chosen;
  const others = useRef(0);
  others.current = ready.length;
  const seeing = useRef(false);
  useEffect(() => {
    if (opened === null || seeing.current || (opened.state !== "ready" && opened.state !== "untried")) return;
    seeing.current = true;
    void (async () => {
      if (opened.state === "untried" && !(await tryOne(opened))) { onChanged(); return; }
      // The only one there is is the one that answers. Between two, the owner says so.
      if (latest.current === null && others.current === 0) await run(opened.id, () => chooseForChat(opened.id));
      setNews(`${opened.name} is connected.`);
      setOpen((was) => (was === opened.id ? null : was));
      onChanged();
    })().finally(() => { seeing.current = false; });
  }, [opened?.id, opened?.state]);
  // An installer goes on while its part is closed.
  const installing = more.some((a) => a.installing === true) && opened?.installing !== true;
  useEffect(() => {
    if (!installing) return;
    const timer = window.setInterval(() => { if (!document.hidden) onChanged(); }, 3_000);
    return () => window.clearInterval(timer);
  }, [installing, onChanged]);

  return (
    <div className="flex flex-col gap-8">
      <p role="status" className={news === "" ? "sr-only" : "-mb-4 flex items-center gap-2 text-md text-text"}>{news !== "" && <Check aria-hidden className="size-4 text-ok" strokeWidth={2} />}{news}</p>
      {ready.length > 0 && (
        <section>
          <SectionHeader title={readyTitle(ready.length)} />
          <div role="radiogroup" aria-label="Who answers you" className="overflow-hidden rounded-card border border-border">
            {ready.map((ai) => <ReadyRow key={ai.id} ai={ai} on={ai.id === chosen?.id} busy={doing === ai.id} trying={trying === ai.id} onPick={() => void pick(ai)} />)}
          </div>
          {wrong !== null && <div className="mt-3"><Wrong words={wrong} /></div>}
          <ul>{ready.filter((a) => a.state === "failing" && a.tried !== null && trying !== a.id).map((a) => (
            <li key={a.id} className="mt-3 flex flex-col items-start gap-3">
              <TriedLine tried={a.tried!} />
              <div className="flex flex-wrap gap-2"><Button look="secondary" onClick={() => void tryOne(a).then(onChanged)}>Try {a.name} again</Button></div>
              {offersSignIn(a) && <SignInPart ai={a} onChanged={onChanged} />}
            </li>
          ))}</ul>
        </section>
      )}
      <section>
        <SectionHeader title={moreTitle(ready.length)} />
        <ul className="list-group">
          {more.map((ai) => (
            <ConnectRow key={ai.id} mark={<AiMark ai={ai} />} name={ai.name} line={startAiLine(ai)} bad={ai.state === "failing" && open !== ai.id} word={open === ai.id ? "Close" : connectWord(ai)} open={open === ai.id}
              busy={ai.installing === true && open !== ai.id} onToggle={() => { setNews(""); if (ai.kind === "key") onOpenKey(ai.id); else setOpen(open === ai.id ? null : ai.id); }}>
              {ai.kind === "key" ? undefined : <SetUpHere ai={ai} ais={ais} trying={trying === ai.id} onTry={() => void tryOne(ai).then(onChanged)} onChanged={onChanged} />}
            </ConnectRow>
          ))}
          <ConnectRow mark={<AiMark ai={{ kind: "key", name: "+" }} />} name="Another AI, with a key" line="From any company that gives you one. Billed for each use" word="Add" open={false} onToggle={onAddKey} />
        </ul>
      </section>
    </div>
  );
}
