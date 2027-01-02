// Compare AIs, on a page of its own: one task for several, the answers side by side without names, the owner's choice, and
// one result made from the best of them.
// Design: on a wide screen the answers stand beside each other. On a phone one is shown at a time, under the letters.
import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Plus, X } from "lucide-react";
import { AnswerText, CopyButton } from "./answer.tsx";
import { openAddress, replaceAddress } from "./address.ts";
import { AIS_LOADING, modelLine } from "./ais-model.ts";
import { aiModels, compareAway, compareBest, compareOne, comparePick, compareStart, compareStop, comparedAll, getAis } from "./ais-api.ts";
import type { Ai, Ais } from "./ais-api.ts";
import { AiMark, ChoiceRow, Choices, Wrong, useWork } from "./ais-parts.tsx";
import { capitalFirst } from "./capital-first.ts";
import { recentDay } from "./dates.ts";
import { Dialog, Sheet } from "./overlays.tsx";
import { heldWords, holdWords } from "./typed-words.ts";
import { systemSectionHref } from "./system-hub-model.ts";
import { Button, ErrorState, IconButton, ListGroup, ListRow, Page, Ring, SectionHeader, Segmented, SkeletonRows, cx, fieldBase, useDesk, useOnline, useShowSkeleton } from "./ui.tsx";
import { ModelPicker } from "./ais-sheets.tsx";
import * as M from "./compare-model.ts";
import type { Compared, ComparedRow, Entrant, OneAnswer } from "./compare-model.ts";

const CHEVRON = <ChevronRight aria-hidden className="size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />;
const words = (e: unknown): string => (e instanceof Error && e.message !== "" ? e.message : "That did not work. Try again.");
const PLACE = "compare";

/** Choose an AI, and then its model where it has several that cost nothing more. */
function AddEntrant({ open, ais, onClose, onAdd }: { open: boolean; ais: Ais; onClose: () => void; onAdd: (e: Entrant) => void }) {
  const [ai, setAi] = useState<Ai | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const { doing, wrong, run, setWrong } = useWork();
  useEffect(() => { if (open) { setAi(null); setWrong(null); } }, [open]);
  const pick = async (a: Ai): Promise<void> => {
    if (!M.otherModels(a)) { onAdd({ ai: a.id, model: a.model }); return; }
    if (await run(a.id, async () => { setModels(a.kind === "tool" ? a.models : (await aiModels(a.id)).models); })) setAi(a);
  };
  return (
    <Sheet open={open} title={ai === null ? "Add an AI" : `${ai.name}: model`} onClose={() => { if (ai !== null) setAi(null); else onClose(); }}>
      <div className="flex flex-col gap-3">
        {ai === null
          ? <ListGroup label="Your AIs">{M.canAdd(ais).map((a) => <ListRow key={a.id} title={a.name} line={M.otherModels(a) ? "Choose a model" : M.modelName(a, a.model)} leading={<AiMark ai={a} />} trailing={doing === a.id ? <Ring /> : CHEVRON} onClick={() => { void pick(a); }} />)}</ListGroup>
          : <ModelPicker models={models} value={null} own={ai.kind === "tool" && ai.needsModel !== true} busy={null} named={ai.kind === "key"} line={(m) => modelLine(ai, m)} onPick={(model) => onAdd({ ai: ai.id, model })} />}
        {wrong !== null && <Wrong words={wrong} />}
      </div>
    </Sheet>
  );
}

function Begin({ ais, before, online }: { ais: Ais; before: ComparedRow[]; online: boolean }) {
  const [task, setTask] = useState(() => heldWords(PLACE));
  const [who, setWho] = useState<Entrant[]>(() => M.firstEntrants(ais));
  const [adding, setAdding] = useState(false);
  const { doing, wrong, run } = useWork();
  const id = useId();
  const of = (e: Entrant): Ai | undefined => ais.ais.find((a) => a.id === e.ai);
  const paid = M.paidLine(ais, who);
  const why = !online ? "You are offline" : task.trim() === "" ? "Write what they should do" : who.length < 2 ? "Choose two or more" : undefined;
  const go = (): void => { void run("go", async () => { const c = await compareStart(task, who); holdWords(PLACE, ""); openAddress(`${M.COMPARE_PATH}/${c.id}`); }); };
  if (M.canAdd(ais).length === 0) return <div className="flex max-w-reading flex-col items-start gap-4"><p className="text-md text-text">No AI is ready yet. Set one up first.</p><Button onClick={() => openAddress(systemSectionHref("ais"))}>Your AIs</Button></div>;
  return (
    <div className="flex max-w-reading flex-col gap-10">
      <form className="flex flex-col gap-6" onSubmit={(e) => { e.preventDefault(); if (why === undefined) go(); }}>
        <div className="flex flex-col">
          <label htmlFor={id} className="mb-2 text-sm font-medium text-text">What should they do?</label>
          <textarea id={id} value={task} maxLength={30_000} onChange={(e) => { setTask(e.target.value); holdWords(PLACE, e.target.value); }} aria-describedby={`${id}-sees`} className={cx(fieldBase, "min-h-32 border-border-control py-2")} />
          <p id={`${id}-sees`} className="mt-2 text-sm text-text-secondary">{M.COMPARE_SEES}</p>
        </div>
        <div className="flex flex-col">
          <SectionHeader title="Who gets it" count={who.length} />
          <ListGroup label="Who gets it">
            {who.map((e) => {
              const a = of(e);
              return <ListRow key={M.entrantKey(e)} title={a?.name ?? e.ai} line={M.modelName(a, e.model)} leading={<AiMark ai={a ?? { kind: "tool", name: e.ai }} />}
                trailing={<IconButton icon={X} label={`Leave ${a?.name ?? "it"} out`} onClick={() => setWho((w) => w.filter((x) => x !== e))} />} />;
            })}
            {who.length < M.COMPARE_MOST && <ListRow title="Add an AI or another model" leading={<span aria-hidden className="flex size-8 items-center justify-center"><Plus className="size-5" strokeWidth={1.75} /></span>} onClick={() => setAdding(true)} />}
          </ListGroup>
          {paid !== null && <p className="mt-2 break-words text-sm text-text-secondary">{paid}</p>}
        </div>
        <div className="flex flex-col items-start gap-3">
          {wrong !== null && <Wrong words={wrong} />}
          <Button type="submit" look="primary" waiting={doing === "go"} disabled={why !== undefined} why={why}>{M.askLabel(who.length)}</Button>
          <p className="text-sm text-text-secondary">{M.COMPARE_BLIND}</p>
        </div>
      </form>
      {before.length > 0 && (
        <section className="flex min-w-0 flex-col">
          <SectionHeader title="Earlier" count={before.length} />
          <ListGroup label="Earlier">{before.map((r) => <ListRow key={r.id} title={r.task} line={`${M.rowLine(r)}, ${recentDay(new Date(r.at))}`} trailing={CHEVRON} onClick={() => openAddress(`${M.COMPARE_PATH}/${r.id}`)} />)}</ListGroup>
        </section>
      )}
      <AddEntrant open={adding} ais={ais} onClose={() => setAdding(false)} onAdd={(e) => { setAdding(false); setWho((w) => (w.some((x) => M.entrantKey(x) === M.entrantKey(e)) ? w : [...w, e])); }} />
    </div>
  );
}

function OneAnswerCard({ a, c, busy, online, onPick }: { a: OneAnswer; c: Compared; busy: string | null; online: boolean; onPick: (letter: string) => void }) {
  const chosen = c.pick === a.letter;
  return (
    <article aria-label={M.answerTitle(a)} className={cx("flex min-w-0 flex-col gap-4 rounded-card border p-4", chosen ? "border-accent" : "border-border")}>
      <header className="min-w-0">
        <h2 className="flex items-center gap-2 break-words text-lg text-text">{chosen && <Check aria-hidden className="size-5 shrink-0 text-accent" strokeWidth={2} />}{M.answerTitle(a)}</h2>
        {(a.state === "done" || a.name !== null) && <p className="break-words text-sm text-text-secondary">{M.answerLine(a, c)}</p>}
      </header>
      {(a.state === "waiting" || a.state === "writing") && <p role="status" className="flex items-center gap-2 text-md text-text-secondary">{a.state === "writing" ? <><Ring /> At work</> : "Waits for its turn"}</p>}
      {a.state === "failed" && <p className="break-words text-md text-danger">{a.problem ?? "It gave no answer."}</p>}
      {a.state === "done" && (
        <>
          <AnswerText text={a.text} sources={[]} numbers={false} />
          <footer className="mt-auto flex flex-wrap items-center gap-2">
            {c.state === "ready" && !c.named && <Button look="primary" waiting={busy === a.letter} disabled={!online} why={online ? undefined : "You are offline"} onClick={() => onPick(a.letter)}>Choose this one</Button>}
            <CopyButton text={a.text} sources={[]} used={[]} />
          </footer>
        </>
      )}
    </article>
  );
}

function Result({ id, ais, online }: { id: string; ais: Ais | null; online: boolean }) {
  const [c, setC] = useState<Compared | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const [letter, setLetter] = useState<string | null>(null);
  const [combining, setCombining] = useState(false);
  const [away, setAway] = useState(false);
  const { doing, wrong, run } = useWork();
  const live = useRef(true);
  const desk = useDesk();
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const look = (): void => { void compareOne(id).then((v) => { if (live.current) { setC(v); setLost(null); } }).catch((e: unknown) => { if (live.current) setLost(words(e)); }); };
  useEffect(() => { setC(null); setLost(null); setLetter(null); }, [id]);
  useEffect(look, [id, online]);
  const busy = c !== null && (c.state === "working" || c.best?.state === "writing");
  useEffect(() => {
    if (!busy || !online) return;
    const timer = setInterval(() => { if (!document.hidden) look(); }, 2_000);
    return () => clearInterval(timer);
  }, [busy, online, id]);
  const skeleton = useShowSkeleton(c === null && lost === null);
  if (c === null) return lost !== null ? <ErrorState title="The comparison could not be read" reason={lost} onRetry={look} /> : skeleton ? <SkeletonRows rows={4} label="Loading the comparison" /> : null;
  const act = (name: string, work: () => Promise<Compared>): void => { void run(name, async () => setC(await work())); };
  const one = c.answers.find((a) => a.letter === letter) ?? c.answers.find((a) => a.letter === c.pick) ?? c.answers.find((a) => a.state === "done") ?? c.answers[0]!;
  const card = (a: OneAnswer) => <OneAnswerCard key={a.letter} a={a} c={c} busy={doing} online={online} onPick={(l) => act(l, () => comparePick(c.id, l))} />;
  const done = c.answers.filter((a) => a.state === "done").length;
  const best = c.best === null ? null : M.bestParts(c.best.text);
  const why = online ? undefined : "You are offline";
  return (
    <div className="flex min-w-0 flex-col gap-8">
      <p className="max-w-reading whitespace-pre-wrap break-words text-md text-text-secondary">{c.task}</p>
      {c.state === "working" && <div className="flex flex-wrap items-center gap-4"><p role="status" className="text-lg text-text">{M.progressWords(c)}.</p><Button look="secondary" waiting={doing === "stop"} disabled={!online} why={why} onClick={() => act("stop", () => compareStop(c.id))}>Stop</Button></div>}
      {c.state === "ready" && !c.named && <p className="max-w-reading text-md text-text">{M.COMPARE_BLIND}</p>}
      {c.best !== null && best !== null && (
        <section aria-label="The best of all" className="flex max-w-reading flex-col gap-4 rounded-card border border-border bg-surface p-4">
          <header><h2 className="text-lg text-text">The best of all</h2><p className="break-words text-sm text-text-secondary">Put together by {c.best.name}, which was not told the names.</p></header>
          {c.best.state === "writing" && <p role="status" className="flex items-center gap-2 text-md text-text-secondary"><Ring /> At work</p>}
          {c.best.state === "failed" && <p className="break-words text-md text-danger">{c.best.problem ?? "It gave no answer."}</p>}
          {c.best.state === "done" && <><AnswerText text={best.result} sources={[]} numbers={false} />{best.why !== null && <div className="border-t border-border pt-3 text-sm text-text-secondary"><AnswerText text={best.why} sources={[]} numbers={false} /></div>}<div><CopyButton text={best.result} sources={[]} used={[]} /></div></>}
        </section>
      )}
      {desk ? <div className={cx("grid min-w-0 gap-4", c.answers.length === 2 || c.answers.length === 4 ? "grid-cols-2" : "grid-cols-3")}>{c.answers.map(card)}</div> : (
        <div className="flex min-w-0 flex-col gap-4">
          <Segmented label="Which answer" value={one.letter} onChange={setLetter} options={c.answers.map((a) => ({ value: a.letter, label: a.letter }))} />
          {card(one)}
        </div>
      )}
      {wrong !== null && <Wrong words={wrong} />}
      {c.state === "ready" && (
        <div className="flex flex-wrap items-center gap-2">
          {done >= 2 && c.best?.state !== "writing" && <Button look="secondary" waiting={doing === "best"} disabled={!online || ais === null} why={why} onClick={() => setCombining(true)}>{c.best === null ? "Put the best together" : "Put them together again"}</Button>}
          {!c.named && done >= 2 && <Button look="quiet" waiting={doing === "none"} disabled={!online} why={why} onClick={() => act("none", () => comparePick(c.id, "none"))}>None of them, show the names</Button>}
          <Button look="quiet" onClick={() => { holdWords(PLACE, c.task); openAddress(M.COMPARE_PATH); }}>Ask again</Button>
          <Button look="danger-quiet" onClick={() => setAway(true)}>Throw it away</Button>
        </div>
      )}
      {ais !== null && (
        <Sheet open={combining} title="Who puts them together?" onClose={() => setCombining(false)}>
          <div className="flex flex-col gap-4">
            <p className="text-md text-text-secondary">It reads what you asked and every answer, without the names, and writes one result from the best of them.</p>
            <Choices label="Who puts them together">{M.combiners(ais, c.took).map((a) => <ChoiceRow key={a.id} on={false} title={a.name} line={c.took.includes(a.id) ? "Took part itself" : capitalFirst(M.modelName(a, a.model))} mark={<AiMark ai={a} />} onPick={() => { setCombining(false); act("best", () => compareBest(c.id, a.id)); }} />)}</Choices>
          </div>
        </Sheet>
      )}
      <Dialog open={away} danger title="Throw this comparison away?" body="The answers can't be brought back." action="Throw it away" cancel="Keep it" onCancel={() => setAway(false)} onAction={() => { setAway(false); void run("away", async () => { await compareAway(c.id); replaceAddress(M.COMPARE_PATH); openAddress(M.COMPARE_PATH); }); }} />
    </div>
  );
}

export function ComparePage({ id }: { id: string }) {
  const online = useOnline();
  const [ais, setAis] = useState<Ais | null>(null);
  const [before, setBefore] = useState<ComparedRow[]>([]);
  const [lost, setLost] = useState<string | null>(null);
  const read = (): void => { void Promise.all([getAis(), comparedAll()]).then(([a, all]) => { setAis(a); setBefore(all); setLost(null); }).catch((e: unknown) => setLost(words(e))); };
  useEffect(read, [id, online]);
  const skeleton = useShowSkeleton(id === "" && ais === null && lost === null);
  const over = <div className="-ml-4 -mt-2 flex"><Button look="quiet" icon={ChevronLeft} onClick={() => openAddress(id === "" ? systemSectionHref("ais") : M.COMPARE_PATH)}>{id === "" ? "Your AIs" : M.COMPARE_TITLE}</Button></div>;
  return (
    <Page title={id === "" ? M.COMPARE_TITLE : "Several answers"} line={id === "" ? M.COMPARE_LINE : undefined} over={over} wide={id !== ""}>
      {id !== "" ? <Result id={id} ais={ais} online={online} />
        : ais !== null ? <Begin ais={ais} before={before} online={online} />
          : lost !== null ? <ErrorState title="This could not be loaded" reason={lost} onRetry={read} /> : skeleton && <SkeletonRows rows={4} label={AIS_LOADING} />}
    </Page>
  );
}
