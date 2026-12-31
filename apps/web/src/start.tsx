// The first set-up, a page of its own: one thing at a time, each of which can be left for later. Everything here can be changed
// afterwards where it lives, and nothing is asked twice: what is done already is shown as done.
import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { CalendarDays, Check, ChevronRight, FileUp, Mail, MessageSquare, Repeat, Smartphone } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { api } from "./api.ts";
import type { Project } from "./api.ts";
import { changeAi, chooseForChat, tryAi } from "./ais-api.ts";
import type { Ai } from "./ais-api.ts";
import { aiUsable, notesQuestionBody } from "./ais-model.ts";
import { AiMark, ChoiceRow, Choices, More, Wrong, useWork } from "./ais-parts.tsx";
import { AddSheet, AiSheet } from "./ais-sheets.tsx";
import { useAis } from "./ais.tsx";
import { beginAt } from "./begin.ts";
import { getFirstDay } from "./first-day-api.ts";
import { guide } from "./guide.ts";
import { BringInSheet } from "./lazy.tsx";
import { DESK_PANELS_ID } from "./overlays.tsx";
import { START_TITLE, addNames, chosenAi, inOrder, namesTyped, rememberStart, startAiLine, startSteps } from "./start-model.ts";
import type { StartStep } from "./start-model.ts";
import { Button, ErrorState, ListGroup, ListRow, Ring, SkeletonRows, cx } from "./ui.tsx";

const CHEVRON = <ChevronRight aria-hidden className="size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />;
const icon = (Icon: LucideIcon) => <Icon aria-hidden className="size-5 shrink-0 text-text-secondary" strokeWidth={1.75} />;

/** The heading of a step, and what stands under it. */
function StepWords({ title, children }: { title: string; children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  // Whoever listens to the page hears the new step, and not the button that brought it.
  useEffect(() => { ref.current?.focus({ preventScroll: true }); window.scrollTo(0, 0); }, []);
  return (
    <>
      <h1 ref={ref} tabIndex={-1} className="statement text-balance break-words">{title}</h1>
      <p className="mt-4 max-w-reading text-md text-text-secondary">{children}</p>
    </>
  );
}

export function StartPage({ onLeave, first = "who" }: { /** Goes to Today, or to where a last step leads. */ onLeave: (to: string) => void; first?: StartStep }) {
  const { ais, error, reload } = useAis();
  const [step, setStep] = useState<StartStep>(first);
  const [open, setOpen] = useState<{ what: "ai"; id: string } | { what: "add" } | null>(null);
  const [bringing, setBringing] = useState(false);
  /** Whether anything is known beside names. Unknown counts as known, so that nothing is asked for twice. */
  const [brought, setBrought] = useState(true);
  useEffect(() => { void getFirstDay().then((f) => { if (f !== null) setBrought((was) => (was && f.hasAddedNotes !== true && f.hasBroughtNotes !== true && f.hasSample !== true ? false : was)); }); }, []);
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [typed, setTyped] = useState("");
  /** Whether the owner has said here if the notes may be read. Until then nothing is marked, and nothing is taken for an answer. */
  const [said, setSaid] = useState<string | null>(null);
  const { doing, wrong, setWrong, run } = useWork();
  const changed = useCallback(() => { void reload(); }, [reload]);
  const readProjects = useCallback(() => { void api.projects().then((r) => setProjects(r.projects)).catch(() => { /* the step works without them */ }); }, []);
  useEffect(() => { rememberStart(); readProjects(); }, [readProjects]);
  // An installer goes on while the list is on the screen, and says so there.
  const installing = ais?.ais.some((a) => a.installing === true) === true && open === null;
  useEffect(() => {
    if (!installing) return;
    const timer = window.setInterval(() => { if (!document.hidden) void reload(); }, 3_000);
    return () => window.clearInterval(timer);
  }, [installing, reload]);

  const chosen = chosenAi(ais);
  const steps = startSteps(chosen);
  const at = Math.max(0, steps.indexOf(step));
  const go = (to: StartStep | undefined): void => { setWrong(null); setOpen(null); if (to !== undefined) setStep(to); };
  const next = (): void => go(steps[at + 1]);

  const names = namesTyped(typed, (projects ?? []).map((p) => p.name));
  const addAll = async (): Promise<void> => {
    const ok = await run("add", async () => {
      for (const name of names) {
        await api.addProject(name);
        // Each one that is in is taken out of the box, so a second press after a lost connection adds none twice.
        setTyped((was) => { const left = namesTyped(was).filter((n) => n.toLowerCase() !== name.toLowerCase()); return left.join("\n"); });
      }
    });
    readProjects();
    if (ok) next();
  };
  const pick = (ai: Ai): void => {
    if (!aiUsable(ai)) { setOpen({ what: "ai", id: ai.id }); return; }
    void run(ai.id, () => chooseForChat(ai.id)).then(changed);
  };

  // The one that is being set up here is wanted for answers. Once it has answered a word it is chosen, and its sheet has done its work.
  const setting = useRef<string | null>(null);
  const opened = open?.what === "ai" ? ais?.ais.find((a) => a.id === open.id) ?? null : null;
  useEffect(() => { if (opened !== null && !aiUsable(opened)) setting.current = opened.id; }, [opened]);
  useEffect(() => {
    if (opened === null || setting.current !== opened.id || (opened.state !== "ready" && opened.state !== "untried")) return;
    setting.current = null;
    void (async () => {
      if (opened.state === "untried" && !(await tryAi(opened.id).catch(() => ({ ok: false }))).ok) { changed(); return; }
      if (await run(opened.id, () => chooseForChat(opened.id))) setOpen(null);
      changed();
    })();
  }, [opened]);

  const sheetAi = opened;
  // What works already stands first. The order is made once, so that no row moves under a finger.
  const order = useRef<string[] | null>(null);
  if (order.current === null && ais !== null) order.current = inOrder(ais.ais).map((a) => a.id);
  const placeOf = (a: Ai): number => { const i = order.current?.indexOf(a.id) ?? -1; return i === -1 ? Infinity : i; };
  const listed = [...(ais?.ais ?? [])].filter((a) => a.only === undefined || a.kind === "key").sort((a, b) => placeOf(a) - placeOf(b) || 0);
  const names0 = (projects ?? []).map((p) => p.name);

  const row = (ai: Ai): ReactNode => (
    <ListRow key={ai.id} title={ai.name} line={startAiLine(ai)} leading={<AiMark ai={ai} />} selected={open?.what === "ai" && open.id === ai.id} onClick={() => pick(ai)}
      trailing={doing === ai.id || ai.installing === true ? <Ring /> : chosen?.id === ai.id ? <span className="flex items-center gap-2 text-sm font-medium text-text">Answers you<Check aria-hidden className="size-5" strokeWidth={2} /></span> : CHEVRON} />
  );

  const body: Record<StartStep, () => ReactNode> = {
    who: () => (
      <>
        <StepWords title="Who should answer you?">AGNTI works with the AI you choose, and you can change it whenever you like. If you already pay for one of these, use that: it costs nothing more.</StepWords>
        <div className="mt-8">
          {ais === null ? (error !== null ? <ErrorState title="Couldn't load your AIs" reason={error} onRetry={changed} /> : <SkeletonRows rows={5} label="Loading your AIs" />) : (
            <ListGroup label="Who answers">
              {listed.map(row)}
              <ListRow title="Another AI, with a key" line="From any company that gives you one. Billed for each use" leading={<AiMark ai={{ kind: "key", name: "+" }} />} trailing={CHEVRON} selected={open?.what === "add"} onClick={() => setOpen({ what: "add" })} />
            </ListGroup>
          )}
        </div>
      </>
    ),
    read: () => chosen === null ? null : (
      <>
        <StepWords title={`May ${chosen.name} read your notes?`}>With them it can say where each venture stands and what needs you. Without them it knows only what you type.</StepWords>
        <div className="mt-8">
          <Choices label="Your notes">
            <ChoiceRow on={chosen.notes} waiting={doing === "yes"} title="Yes, when a question needs them" line="Notes you mark confidential are never sent" onPick={() => void run("yes", () => changeAi(chosen.id, { notes: true })).then((ok) => { if (ok) setSaid(chosen.id); changed(); })} />
            <ChoiceRow on={!chosen.notes && said === chosen.id} waiting={doing === "no"} title="No, keep them on my computer" onPick={() => void run("no", () => changeAi(chosen.id, { notes: false })).then((ok) => { if (ok) setSaid(chosen.id); changed(); })} />
          </Choices>
          <div className="mt-3"><More title="What exactly is sent"><p>{notesQuestionBody(chosen)}</p></More></div>
        </div>
      </>
    ),
    what: () => (
      <>
        <StepWords title="What are you running?">Your ventures, clients, investments and projects. Each gets a page of its own, and you can add more at any time.</StepWords>
        <div className="mt-8 flex flex-col gap-3">
          {names0.length > 0 && <p className="text-md text-text"><span className="font-medium">There already: </span>{names0.slice(0, 8).join(", ")}{names0.length > 8 && `, and ${names0.length - 8} more`}.</p>}
          <label htmlFor="start-names" className="text-sm font-medium text-text">One on each line</label>
          <textarea id="start-names" rows={6} value={typed} onChange={(e) => setTyped(e.target.value)} disabled={doing === "add"} placeholder={"Harbour Cafe\nThe lease for the workshop\nField guide, second edition"}
            className="w-full resize-y rounded-control border border-border-control bg-surface px-4 py-3 text-md text-text placeholder:text-text-tertiary" />
          <ListGroup label="Another way">
            <ListRow title="Bring in notes you have" line="From another AI, or from files. Each venture in them becomes a project" leading={icon(FileUp)} trailing={CHEVRON} onClick={() => setBringing(true)} />
          </ListGroup>
        </div>
      </>
    ),
    next: () => (
      <>
        <StepWords title={chosen === null ? "Your notes are ready" : "You're ready"}>
          {chosen === null ? "Nobody answers questions yet. You can keep notes and promises meanwhile, and choose an AI whenever you like." : `${chosen.name} answers. The more AGNTI knows, the more it can tell you. These make the most difference.`}
        </StepWords>
        <div className="mt-8">
          <ListGroup label="What makes the most difference">
            {chosen === null && <ListRow title="Choose who answers" line="It takes a minute" leading={icon(MessageSquare)} trailing={CHEVRON} onClick={() => go("who")} />}
            {!brought && <ListRow title="Bring in what you have" line="From the AI you use now, or from files. Then it knows where things stand" leading={icon(FileUp)} trailing={CHEVRON} onClick={() => setBringing(true)} />}
            {chosen !== null && <ListRow title="Ask your first question" line={brought && names0.length > 0 && (chosen.kind === "local" || chosen.notes) ? "For example: what should I look at first?" : "Anything at all"} leading={icon(MessageSquare)} trailing={CHEVRON} onClick={() => onLeave("/chat")} />}
            <ListRow title="Connect your calendar" line="So that Today knows your day. For reading only" leading={icon(CalendarDays)} trailing={CHEVRON} onClick={() => { onLeave(""); beginAt("calendars"); }} />
            <ListRow title="Connect your mail" line="So that it can say who waits for an answer. For reading only" leading={icon(Mail)} trailing={CHEVRON} onClick={() => { onLeave(""); beginAt("mail"); }} />
            {chosen !== null && <ListRow title="Give it a job each morning" line="Such as what needs you today, before you start" leading={icon(Repeat)} trailing={CHEVRON} onClick={() => onLeave("/work")} />}
            <li className="list-row">
              <a href={guide("phone")} target="_blank" rel="noreferrer" className="flex min-h-tap w-full items-center gap-3 px-4 py-3 text-left transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2">
                {icon(Smartphone)}<span className="flex min-w-0 flex-1 flex-col"><span className="text-md text-text">Put it on your phone</span><span className="text-sm text-text-secondary">The guide has the steps</span></span>{CHEVRON}
              </a>
            </li>
          </ListGroup>
        </div>
      </>
    ),
  };

  const last = steps[at] === "next";
  const main = last ? <Button look="primary" onClick={() => onLeave("/today")}>Go to Today</Button>
    : step === "what" ? <Button look="primary" waiting={doing === "add"} onClick={() => { if (names.length > 0) void addAll(); else next(); }}>{addNames(names.length)}</Button>
    : step === "who" && chosen === null ? <Button look="secondary" onClick={next}>Choose later</Button>
    : step === "read" && chosen !== null && !chosen.notes && said !== chosen.id ? <Button look="primary" disabled why="Choose yes or no first">Go on</Button>
    : <Button look="primary" onClick={next}>Go on</Button>;

  return (
    <div className="min-h-dvh bg-canvas lg:flex">
      <div className="flex min-h-dvh min-w-0 flex-1 flex-col">
        <header className="flex h-top-bar shrink-0 items-center justify-between gap-3 px-gutter pt-[env(safe-area-inset-top)] lg:mt-4 lg:px-12">
          <span className="flex items-center gap-3 text-lg font-bold"><img src="/icon.svg" alt="" width={32} height={32} />AGNTI</span>
          {!last && <Button look="quiet" onClick={() => onLeave("/today")}>Leave it for now</Button>}
        </header>
        <main aria-label={START_TITLE} className="mx-auto w-full max-w-start flex-1 px-gutter pb-8 pt-6 lg:pt-[10vh]">
          <ol aria-label={`Step ${at + 1} of ${steps.length}`} className="mb-6 flex gap-2">
            {steps.map((s, i) => <li key={s} aria-current={i === at ? "step" : undefined} className={cx("h-1 w-10 rounded-pill", i === at ? "bg-mark" : i < at ? "bg-text" : "bg-surface-selected")} />)}
          </ol>
          <div key={step}>{body[steps[at]!]()}</div>
          {wrong !== null && <div className="mt-4"><Wrong words={wrong} /></div>}
        </main>
        <footer className="sticky bottom-0 border-t border-border bg-canvas start-foot pt-3">
          <div className="mx-auto flex w-full max-w-start items-center justify-between gap-3 px-gutter">
            {at > 0 ? <Button look="quiet" onClick={() => go(steps[at - 1])}>Back</Button> : <span />}
            {main}
          </div>
        </footer>
      </div>
      {/* Where there is room, the panel lies beside the column and nothing moves for it. */}
      <div id={DESK_PANELS_ID} className="start-panels" />
      {ais !== null && (
        <>
          <AddSheet open={open?.what === "add"} companies={ais.companies} start={null} onClose={() => setOpen(null)} onAdded={(id) => { changed(); setOpen({ what: "ai", id }); }} />
          <AiSheet ai={sheetAi} ais={ais} onClose={() => setOpen(null)} onChanged={changed} />
        </>
      )}
      <BringInSheet open={bringing} onClose={() => setBringing(false)} onSaved={() => { setBrought(true); readProjects(); }} />
    </div>
  );
}
