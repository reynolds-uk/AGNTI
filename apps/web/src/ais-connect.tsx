// How a company's own tool is put on the computer and signed in, in as few steps as the company allows, and signed out again.
// Used by an AI's own sheet and by the first set-up, so that both do it in one way.
import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { Check, Download, ExternalLink } from "lucide-react";
import { bringSignIn, changeAi, fetchModel, installAi, localAi, signInAi, signOutAi, stopFetching, stopSignIn, tryAi } from "./ais-api.ts";
import type { Ai, LocalAi, LocalStep } from "./ais-api.ts";
import { signOutBody, siteWords, toolMissing } from "./ais-model.ts";
import { ChoiceRow, Choices, CopyRow, DoneThis, More, Part, TextLink, Wrong, useWork } from "./ais-parts.tsx";
import { Dialog } from "./overlays.tsx";
import { Button, Field, ListGroup, ListRow, Ring, cx } from "./ui.tsx";

const LOOK_MS = 3_000;
const CODE_MS = 15 * 60_000;

/** Looks again every few seconds while something goes on elsewhere, and not while nobody is looking. */
function useLooking(on: boolean, look: () => void): void {
  const latest = useRef(look);
  latest.current = look;
  useEffect(() => {
    if (!on) return;
    const timer = window.setInterval(() => { if (!document.hidden) latest.current(); }, LOOK_MS);
    return () => window.clearInterval(timer);
  }, [on]);
}

export function InstallPart({ ai, onChanged }: { ai: Ai; onChanged: () => void }) {
  const { doing, wrong, run } = useWork();
  const going = ai.installing === true;
  useLooking(going, onChanged);
  const begin = async (): Promise<void> => { await run("install", () => installAi(ai.id)); onChanged(); };
  return (
    <Part title={ai.only !== undefined ? `Get ${ai.name}` : `Get ${ai.by}'s program`}>
      <p className="text-md text-text-secondary">{toolMissing(ai)}</p>
      {going ? (
        <p role="status" className="flex min-h-tap items-center gap-3 text-md text-text"><Ring />Installing. It can take a minute or two, and goes on if you leave.</p>
      ) : (
        <>
          {ai.installWrong != null && <Wrong words={`That did not work: ${ai.installWrong}.`} />}
          {wrong !== null && <Wrong words={wrong} />}
          <div className="flex flex-wrap items-center gap-2">
            {ai.installer != null && <Button look="primary" waiting={doing !== null} onClick={() => void begin()}>{ai.installWrong != null ? "Try again" : "Install it"}</Button>}
            <Button look={ai.installer != null ? "quiet" : "secondary"} onClick={onChanged}>Look again</Button>
          </div>
          {ai.page !== null && <TextLink href={ai.page} out>{ai.only !== undefined ? ai.name : ai.by}'s own page</TextLink>}
        </>
      )}
    </Part>
  );
}

/** One step of a few. The number says how far along it is. */
function Step({ n, title, children }: { n: number; title: string; children?: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span aria-hidden className="flex size-6 shrink-0 items-center justify-center rounded-pill border border-border-strong text-xs font-medium text-text">{n}</span>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-3">
        <p className="text-md text-text"><span className="sr-only">{n}. </span>{title}</p>
        {children}
      </div>
    </li>
  );
}

/** The company's page as the step that has to be taken now. */
function PageButton({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer"
      className="inline-flex min-h-tap max-w-full items-center justify-center gap-2 rounded-pill border border-border-control bg-surface px-5 text-md font-medium text-text transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected lg:px-4 lg:text-sm">
      <span className="min-w-0 truncate">{children}</span><ExternalLink aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
    </a>
  );
}

/** For whoever would rather do it on the computer itself, or has to. */
function InTerminal({ command, onChanged, open = false }: { command: string; onChanged: () => void; open?: boolean }) {
  const body = (
    <div className="flex flex-col gap-3">
      <p className="text-md text-text-secondary lg:text-sm">On the computer AGNTI runs on, in Terminal:</p>
      <CopyRow text={command} label="The line to run" />
      <div><Button look="secondary" onClick={onChanged}>I've signed in</Button></div>
    </div>
  );
  return open ? body : <More title="Do it in Terminal instead">{body}</More>;
}

/** Whoever has just signed in wants to know that it works, so it is asked one word without another press. */
async function signedIn(ai: Ai, onChanged: () => void): Promise<void> {
  if (ai.needsModel !== true) await tryAi(ai.id).catch(() => { /* its page says how it went */ });
  onChanged();
}

function WithCode({ ai, brings, onChanged }: { ai: Ai; /** Whether the page gives a code to bring back. */ brings: boolean; onChanged: () => void }) {
  const { doing, wrong, setWrong, run } = useWork();
  const [shown, setShown] = useState<{ url: string; code: string | null } | null>(null);
  const [typed, setTyped] = useState("");
  const begun = useRef(false);
  begun.current = shown !== null;
  // A code put in at the company's page, or a page that comes back to this computer by itself, ends it without a press here.
  useLooking(shown !== null && doing === null, onChanged);
  useEffect(() => {
    if (shown === null) return;
    const spent = window.setTimeout(() => { setShown(null); setTyped(""); setWrong("That took too long. Begin again."); }, CODE_MS);
    return () => window.clearTimeout(spent);
  }, [shown]);
  useEffect(() => () => { if (begun.current) void stopSignIn(ai.id); }, [ai.id]);
  const begin = (): void => { setTyped(""); void run("begin", async () => setShown(await signInAi(ai.id))); };
  const finish = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    const ok = await run("finish", async () => { await bringSignIn(ai.id, { code: typed.trim() }); });
    // A code works once, whatever came of it.
    begun.current = false;
    setShown(null);
    if (ok) await signedIn(ai, onChanged);
  };
  if (shown === null) return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-md text-text-secondary">You sign in on {ai.by}'s own page. AGNTI never sees your password.</p>
      {wrong !== null && <Wrong words={wrong} />}
      <Button look="primary" waiting={doing !== null} onClick={begin}>Sign in with {ai.by}</Button>
      {brings && ai.signIn !== null && ai.signIn.how !== "code" && <InTerminal command={ai.signIn.command} onChanged={onChanged} />}
    </div>
  );
  const page = <PageButton href={shown.url}>Open {siteWords(shown.url)}</PageButton>;
  return shown.code !== null ? (
    <ol className="flex flex-col gap-6">
      <Step n={1} title="Copy this code. It works once, for 15 minutes."><div className="w-full"><CopyRow text={shown.code} label="Your sign-in code" /></div></Step>
      <Step n={2} title={`Open ${ai.by}'s page, and put it in there.`}>{page}</Step>
      <li role="status" className="flex items-center gap-3 text-md text-text-secondary"><Ring />Waiting for you to finish there.</li>
    </ol>
  ) : (
    <ol className="flex flex-col gap-6">
      <Step n={1} title={`Open ${ai.by}'s page, and sign in.`}>{page}</Step>
      <Step n={2} title="The page shows a code. Copy it, and paste it here.">
        <form onSubmit={(e) => void finish(e)} className="flex w-full flex-col items-start gap-3">
          <div className="w-full"><Field label="The code" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} /></div>
          <Button type="submit" look="primary" waiting={doing === "finish"} disabled={typed.trim() === ""}>Finish</Button>
        </form>
      </Step>
    </ol>
  );
}

function WithKey({ ai, page, command, first, onChanged }: { ai: Ai; page: string; command: string; first: string; onChanged: () => void }) {
  const { doing, wrong, run } = useWork();
  const [typed, setTyped] = useState("");
  const [agreed, setAgreed] = useState(false);
  const save = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (await run("save", () => bringSignIn(ai.id, { key: typed.trim(), agreed }))) { setTyped(""); await signedIn(ai, onChanged); }
  };
  return (
    <div className="flex flex-col gap-4">
      <ol className="flex flex-col gap-6">
        <Step n={1} title={`Make a key on ${ai.by}'s page, under your plan.`}><PageButton href={page}>Open {siteWords(page)}</PageButton></Step>
        <Step n={2} title="Copy it, and paste it here.">
          <form onSubmit={(e) => void save(e)} className="flex w-full flex-col items-start gap-3">
            <div className="w-full"><Field label="The key" type="password" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" hint="Kept on the computer AGNTI runs on, for this AI alone. It is never shown again." /></div>
            {first !== "" && <DoneThis words={first} on={agreed} onChange={setAgreed} />}
            {wrong !== null && <Wrong words={wrong} />}
            <Button type="submit" look="primary" waiting={doing !== null} disabled={typed.trim() === "" || (first !== "" && !agreed)}>Save it</Button>
          </form>
        </Step>
      </ol>
      <InTerminal command={command} onChanged={onChanged} />
    </div>
  );
}

export function SignInPart({ ai, onChanged }: { ai: Ai; onChanged: () => void }) {
  const how = ai.signIn;
  if (how === null) return null;
  return (
    <Part title="Sign in">
      {ai.state !== "sign-in" && <p className="text-md text-text-secondary">{ai.name} doesn't say whether it is signed in. If you have done this already, try it.</p>}
      {how.how === "command" ? <InTerminal command={how.command} onChanged={onChanged} open />
        : how.how === "key" ? <WithKey ai={ai} page={how.page} command={how.command} first={how.first} onChanged={onChanged} />
        : <WithCode ai={ai} brings={how.how === "paste"} onChanged={onChanged} />}
    </Part>
  );
}

const size = (gb: number): string => `${gb < 10 ? gb.toFixed(1) : Math.round(gb)} GB`;
/** What the program itself takes to fetch, about. */
const PROGRAM_GB = 0.25;

/** What goes on, one line for each thing, with how far along the one is that is done now. */
function LocalGoing({ going, program, first }: { going: NonNullable<LocalAi["fetching"]>; program: string; first: LocalStep }) {
  const all: { step: LocalStep; words: string }[] = [{ step: "get", words: `Get ${program}` }, { step: "open", words: "Open it" }, ...(going.model === null ? [] : [{ step: "fetch" as const, words: `Fetch ${going.model}` }])];
  const from = all.findIndex((s) => s.step === first), now = all.findIndex((s) => s.step === going.step);
  return (
    <ol className="flex flex-col gap-4">
      {all.slice(Math.max(0, from)).map((s, i) => {
        const at = i + Math.max(0, from), done = at < now, on = at === now, counted = on && s.step !== "open";
        return (
          <li key={s.step} aria-current={on ? "step" : undefined} className="flex items-start gap-3">
            <span aria-hidden className="flex size-6 shrink-0 items-center justify-center">{done ? <Check className="size-5 text-ok" strokeWidth={2} /> : on ? <Ring /> : <span className="size-2 rounded-pill bg-text-disabled" />}</span>
            <div className="min-w-0 flex-1">
              <p role={on ? "status" : undefined} className={cx("break-words text-md", on ? "text-text" : "text-text-secondary")}>{s.words}{counted && `, ${going.done}%`}{done && <span className="sr-only">, done</span>}</p>
              {counted && <svg aria-hidden viewBox="0 0 100 1" preserveAspectRatio="none" className="mt-2 h-1 w-full rounded-pill bg-surface-selected"><rect height={1} width={Math.max(2, going.done)} className="fill-text transition-all duration-slow ease-out" /></svg>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** The AI on the owner's own computer: AGNTI looks what is there, and gets the rest: the program, open, and a model in it. */
export function LocalPart({ ai, onChanged }: { ai: Ai; onChanged: () => void }) {
  const { doing, wrong, run } = useWork();
  const [view, setView] = useState<LocalAi | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const [other, setOther] = useState("");
  const [wanted, setWanted] = useState<string | null>(null);
  const look = (): void => { void localAi().then((v) => { setView(v); setLost(null); }).catch((e: unknown) => setLost(e instanceof Error ? e.message : "That could not be read. Try again.")); };
  useEffect(look, []);
  const getting = view?.fetching ?? null, before = useRef(false), first = useRef<LocalStep | null>(null);
  if (getting !== null) first.current ??= getting.step; else first.current = null;
  useLooking(getting !== null, look);
  // Once a model is here it answers, and the rest of the screen should know.
  useEffect(() => { if (before.current && getting === null) onChanged(); before.current = getting !== null; }, [getting]);
  if (view === null) return lost !== null ? <Part title="Its model"><Wrong words={lost} /><div><Button look="secondary" onClick={look}>Look again</Button></div></Part> : <p role="status" className="flex min-h-tap items-center gap-3 text-md text-text-secondary"><Ring />Looking at what is on this computer</p>;
  const begin = async (model: string | null): Promise<void> => { if (await run(model ?? "open", () => fetchModel(model))) setOther(""); look(); onChanged(); };
  const pick = async (model: string): Promise<void> => { if (await run(model, () => changeAi(ai.id, { model }))) onChanged(); };
  if (getting !== null && (getting.step !== "fetch" || !view.running || first.current !== "fetch")) return (
    <Part title="Being set up">
      <LocalGoing going={getting} program={view.program} first={first.current ?? getting.step} />
      <p className="text-md text-text-secondary lg:text-sm">It goes on if you leave this page.</p>
      {getting.step !== "open" && <div><Button look="secondary" waiting={doing === "stop"} onClick={() => void run("stop", stopFetching).then(look)}>Stop</Button></div>}
    </Part>
  );
  if (!view.running) {
    const model = view.offers.find((o) => o.model === (wanted ?? view.best)) ?? view.offers[0] ?? null;
    const failed = <>{view.wrong !== null && <Wrong words={view.wrong} />}{wrong !== null && <Wrong words={wrong} />}</>;
    const self = view.page !== null && <TextLink href={view.page} out>Get {view.program} yourself</TextLink>;
    if (!view.can) return (
      <Part title={`Get ${view.program}`}>
        <p className="text-md text-text-secondary">{view.program} is a free program that runs models on your own computer. AGNTI looked, and nothing answers. It can't put it there on this kind of computer: get it from its makers, open it once, and look again.</p>
        {failed}
        <div className="flex flex-wrap items-center gap-2">
          {view.page !== null && <PageButton href={view.page}>Get {view.program}</PageButton>}
          <Button look="quiet" onClick={() => { look(); onChanged(); }}>Look again</Button>
        </div>
      </Part>
    );
    if (view.found) return (
      <Part title={`${view.program} is here, and closed`}>
        <p className="text-md text-text-secondary">AGNTI found it on the computer it runs on. Once it is open, AGNTI sees which models it has.</p>
        {failed}
        <div><Button look="primary" waiting={doing !== null} onClick={() => void begin(null)}>Open it</Button></div>
      </Part>
    );
    return (
      <Part title="Set it up here">
        <p className="text-md text-text-secondary">It needs {view.program}, a free program that runs models on your own computer. AGNTI looked, and it isn't here. AGNTI can get it from its makers, open it, and fetch a model for it.</p>
        {view.offers.length > 0 && (
          <Choices label="Which model">
            {view.offers.map((o) => <ChoiceRow key={o.model} on={o.model === model?.model} title={o.model} line={`${size(o.size)}. ${o.words}${o.model === view.best ? " AGNTI suggests this one." : ""}`} onPick={() => setWanted(o.model)} />)}
          </Choices>
        )}
        {failed}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button look="primary" waiting={doing !== null} onClick={() => void begin(model?.model ?? null)}>{view.wrong !== null ? "Try again" : `Set it up, ${size(PROGRAM_GB + (model?.size ?? 0))} to fetch`}</Button>
          {self}
        </div>
      </Part>
    );
  }
  return (
    <>
      {getting !== null && (
        <Part title="Fetching">
          <p role="status" className="text-md text-text">{getting.model}, {getting.done}%. It goes on if you leave, and answers as soon as it is here.</p>
          <svg aria-hidden viewBox="0 0 100 1" preserveAspectRatio="none" className="h-1 w-full rounded-pill bg-surface-selected"><rect height={1} width={Math.max(2, getting.done)} className="fill-text transition-all duration-slow ease-out" /></svg>
          <div><Button look="secondary" waiting={doing === "stop"} onClick={() => void run("stop", stopFetching).then(look)}>Stop</Button></div>
        </Part>
      )}
      {getting === null && view.wrong !== null && <Wrong words={view.wrong} />}
      {wrong !== null && <Wrong words={wrong} />}
      {view.models.length > 0 && (
        <Part title="Models on this computer">
          <Choices label="Models on this computer">{view.models.map((m) => <ChoiceRow key={m} on={m === ai.model} waiting={doing === m} title={m} onPick={() => void pick(m)} />)}</Choices>
        </Part>
      )}
      {getting === null && view.offers.length > 0 && (
        <Part title={view.models.length > 0 ? "Fetch another" : "Fetch a model"}>
          <ListGroup label="Fetch a model">
            {view.offers.map((o) => <ListRow key={o.model} title={o.model} line={o.model === view.best && view.models.length === 0 ? `${o.words} AGNTI suggests this one.` : o.words} trailing={doing === o.model ? <Ring /> : <span className="flex items-center gap-2 text-sm text-text-secondary">{size(o.size)}<Download aria-hidden className="size-4" strokeWidth={1.75} /></span>} onClick={() => void begin(o.model)} />)}
          </ListGroup>
          <More title="Another one, by its name">
            <form className="flex flex-col items-start gap-3" onSubmit={(e) => { e.preventDefault(); if (other.trim() !== "") void begin(other.trim()); }}>
              <div className="w-full"><Field label="The model's name" value={other} onChange={(e) => setOther(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} hint={`As it stands on ${view.program}'s site.`} /></div>
              <Button type="submit" look="secondary" disabled={other.trim() === ""}>Fetch it</Button>
            </form>
          </More>
        </Part>
      )}
    </>
  );
}

export function SignOutPart({ ai, answers, onChanged }: { ai: Ai; answers: boolean; onChanged: () => void }) {
  const { doing, wrong, run } = useWork();
  const [asking, setAsking] = useState(false);
  return (
    <Part title="Signed in">
      <div><Button look="danger-quiet" waiting={doing !== null} onClick={() => setAsking(true)}>Sign out</Button></div>
      {wrong !== null && <Wrong words={wrong} />}
      <Dialog open={asking} danger title={`Sign out of ${ai.name}?`} action="Sign out" cancel="Stay signed in" body={`${signOutBody(ai)}${answers ? " Chat has nobody to ask until you do, or choose another." : ""}`}
        onCancel={() => setAsking(false)} onAction={() => { setAsking(false); void run("out", () => signOutAi(ai.id)).then(onChanged); }} />
    </Part>
  );
}
