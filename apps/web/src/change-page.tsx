// One change to a project's code, on a page of its own: what is different in plain words, whether the checks pass, what to do
// with it, and the lines themselves for whoever reads them.
// Design: the order is the order of the questions. What did it do, does it work, what do you want, and only then the code.
import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, ChevronLeft, CirclePlay, GitBranch, GitMerge, MessageSquarePlus, Pause, Square, Trash2 } from "lucide-react";
import { api } from "./api.ts";
import { openAddress } from "./address.ts";
import { FileBlock } from "./change-review.tsx";
import { changeFiles, changeSummary } from "./change-review-model.ts";
import { MoreMenu } from "./more-menu.tsx";
import { Dialog } from "./overlays.tsx";
import { SayMore } from "./work-rows.tsx";
import { elapsed } from "./work-list-model.ts";
import { lookAtWork, useSince } from "./work-live.ts";
import { Button, ErrorState, ListGroup, Page, SectionHeader, Segmented, SkeletonRows, cx, useDesk, useOnline, useShowSkeleton } from "./ui.tsx";
import { NewChangeSheet, failWords } from "./building.tsx";
import { TextLink } from "./ais-parts.tsx";
import { questionsWords } from "./ai-use-model.ts";
import * as M from "./building-model.ts";
import { whenWords } from "./dates.ts";
import type { BuildingView, ChangeCheck, PageView, WholeChange } from "./building-model.ts";

function CheckRow({ check }: { check: ChangeCheck }) {
  const [open, setOpen] = useState(false);
  const title = M.checkTitle(check.name);
  const line = (
    <span className="flex min-w-0 flex-1 flex-col gap-1">
      {title !== null && <span className="text-md text-text">{title}</span>}
      <span className={cx("break-words font-mono text-sm", title === null ? "text-text" : "text-text-secondary")}>{check.name}</span>
      <span className={cx("text-sm", M.broke(check) ? "text-danger" : "text-text-secondary")}>{M.checkWords(check)}</span>
    </span>
  );
  if (check.passed || check.output === "") return <li className="list-row flex min-h-tap items-center px-4 py-3">{line}</li>;
  return (
    <li className="list-row">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        className="flex min-h-tap w-full items-center gap-3 px-4 py-3 text-left transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2">
        {line}
        <ChevronDown aria-hidden className={cx("size-4 shrink-0 text-text-tertiary", open && "rotate-180")} strokeWidth={1.75} />
      </button>
      {open && <pre className="whitespace-pre-wrap break-words border-t border-border px-4 py-3 font-mono text-xs text-text-secondary">{check.output}</pre>}
    </li>
  );
}

const DESK_WIDE = 1280;
/** The page itself, before anything goes in. The frame may run nothing, send nothing and lead nowhere. */
function PageLook({ id, project }: { id: string; project: string }) {
  const [pages, setPages] = useState<PageView[] | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const [side, setSide] = useState<"before" | "after">("after");
  const [size, setSize] = useState<"desk" | "phone">("desk");
  const desk = useDesk();
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (frame.current === null) return;
    // On a wide screen the page is drawn as wide as a real one, and made smaller to fit.
    const at = frame.current, fit = (): void => at.style.setProperty("--page-small", String(desk && size === "desk" && at.clientWidth > 0 ? Math.min(1, at.clientWidth / DESK_WIDE) : 1));
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(at);
    return () => watch.disconnect();
  }, [pages, desk, size]);
  const read = (): void => { setLost(null); void api.buildingPages(id).then(setPages).catch((e: unknown) => setLost(failWords(e, "The page could not be read."))); };
  useEffect(read, [id]);
  const skeleton = useShowSkeleton(pages === null && lost === null);
  const page = pages?.[at] ?? null;
  if (lost !== null) return <ErrorState title="The page could not be shown" reason={lost} onRetry={read} />;
  if (page === null) return skeleton ? <SkeletonRows rows={3} label="Drawing the page" /> : null;
  const html = page[side];
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {pages!.length > 1 && <Segmented label="Which page" value={String(at)} onChange={(v) => setAt(Number(v))} options={pages!.map((p, i) => ({ value: String(i), label: M.pageName(p.path) }))} />}
      <div className="flex flex-wrap gap-3">
        <Segmented label="Which version" value={side} onChange={setSide} options={[{ value: "before", label: "As it is now" }, { value: "after", label: "With the change" }]} />
        {desk && <Segmented label="How wide" value={size} onChange={setSize} options={[{ value: "desk", label: "Desk" }, { value: "phone", label: "Phone" }]} />}
      </div>
      <div ref={frame} className="min-w-0">
        {html === null ? <p className="rounded-card border border-border px-4 py-6 text-md text-text-secondary">{side === "before" ? "This page is new." : "This page is taken away, or is too large to show here."}</p> : (
          <div className={cx("h-[75dvh] overflow-hidden rounded-card border border-border page-look", desk && size === "phone" && "page-look-phone")}>
            <iframe key={`${at}${side}`} title={`${M.pageName(page.path)} of ${project}, ${side === "before" ? "as it is now" : "with the change"}`} sandbox="" referrerPolicy="no-referrer" srcDoc={html}
              className="block border-0" />
          </div>
        )}
      </div>
      <p className="text-sm text-text-secondary">{M.PAGE_NOTE}</p>
    </div>
  );
}

/** How far it is, step by step. */
function Way({ change }: { change: WholeChange }) {
  return (
    <ol aria-label="How far it is" className="flex flex-col gap-2">
      {M.wayOf(change).map((s) => (
        <li key={s.name} aria-current={s.at === "now" ? "step" : undefined} className={cx("flex items-center gap-3 text-md", s.at === "now" ? "font-semibold text-text" : s.at === "done" ? "text-text-secondary" : "text-text-tertiary")}>
          <span aria-hidden className="flex size-5 shrink-0 items-center justify-center">{s.at === "done" ? <Check className="size-4" strokeWidth={2} /> : s.at === "now" ? <span className="size-2.5 rounded-pill bg-text pulse" /> : <span className="size-2.5 rounded-pill border-2 border-border-strong" />}</span>
          {s.name}{s.at === "done" && <span className="sr-only">, done</span>}
        </li>
      ))}
    </ol>
  );
}

type Asking = "put-in" | "throw-away" | null;

export function ChangePage({ id }: { id: string }) {
  const online = useOnline();
  const [change, setChange] = useState<WholeChange | null>(null);
  const [view, setView] = useState<BuildingView | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const [more, setMore] = useState<"on" | "again" | null>(null);
  const [asking, setAsking] = useState<Asking>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const look = (): void => { void api.buildingOne(id).then((c) => { if (live.current) { setChange(c); setReadAt(Date.now()); setLost(null); } }).catch((e: unknown) => { if (live.current) setLost(failWords(e, "The change could not be read.")); }); };
  useEffect(() => { setChange(null); setFailed(null); setLost(null); setLooking(false); }, [id]);
  // Also with the line down: what is on the screen stays, and an empty page says why it is empty.
  useEffect(look, [id, online]);
  const [adding, setAdding] = useState(false);
  const [readAt, setReadAt] = useState(0);
  const working = change?.state === "working";
  // One that waits its turn may begin at any time.
  const moving = working || change?.state === "waiting";
  const since = useSince(readAt, working);
  useEffect(() => {
    if (!moving || !online) return;
    const timer = setInterval(() => { if (!document.hidden) look(); }, 2_000);
    return () => clearInterval(timer);
  }, [moving, online, id]);
  const skeleton = useShowSkeleton(change === null && lost === null);
  const over = <div className="-ml-4 -mt-2 flex"><Button look="quiet" icon={ChevronLeft} onClick={() => openAddress("/work")}>Work</Button></div>;
  if (change === null) return (
    <Page title="A change" over={over}>
      {lost !== null ? <ErrorState title="The change could not be read" reason={lost} onRetry={look} /> : skeleton && <SkeletonRows rows={4} label="Loading the change" />}
    </Page>
  );
  const act = async (what: "stop" | "pause" | "go" | "again" | "put-in" | "branch" | "throw-away"): Promise<void> => {
    if (busy !== null) return;
    setBusy(what);
    setFailed(null);
    try { const c = await api.buildingDo(id, what); setChange(c); setReadAt(Date.now()); void lookAtWork(); if (what === "throw-away") openAddress("/work"); else if (c.id !== id) openAddress(`/build/${c.id}`); } catch (e) { setFailed(failWords(e, "That did not work. Try again.")); look(); } finally { setBusy(null); }
  };
  const goOn = (how: "on" | "again"): void => { setFailed(null); void api.building().then((v) => { setView(v); setMore(how); }).catch((e: unknown) => setFailed(failWords(e, "It could not be opened. Try again."))); };
  /** One that goes on from another starts there again, but not when the code has moved on: then all of it is made anew. */
  const back = more === "on" ? change : change.earlier?.there === true && !change.behind ? { id: change.earlier.id, project: change.project } : null;
  const byEye = change.checks.length === 0 && change.pages > 0;
  const verdict = byEye ? { bad: false, words: M.LOOK_FIRST } : M.checksWords(change.checks);
  const ready = change.state === "ready";
  const mayGoIn = change.problems.length === 0 && !change.behind;
  const first = M.branchFirst(change);
  const place = `the ${change.branch} branch of ${change.repo}`;
  const files = change.diff === null ? [] : changeFiles(change.diff);
  const fromBranch = change.state === "branch" && files.length > 0 && mayGoIn;
  const why = online ? undefined : "You are offline";
  return (
    <div className="lg:flex [&>main]:min-w-0">
      <Page title={change.title} wide={files.length > 0} over={over} line={`${change.project === null ? change.repo : `${change.project.name}. ${change.repo}`}. By ${change.aiName}.`}>
        {/* The page and the code have room beside a text's width; the words keep to it. */}
        <div className={cx("flex flex-col gap-10 [&_p]:max-w-reading", files.length > 0 ? "max-w-content" : "max-w-reading")}>
          {working && (
            <div className="flex flex-col items-start gap-6">
              <div className="flex w-full flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <p role="status" className="text-lg text-text">{change.resting ? "Coming to rest." : `${M.stepWords(change)}.`}</p>
                <span className="font-mono text-md tabular text-text-secondary">{elapsed(change.seconds + since)}</span>
              </div>
              <Way change={change} />
              <div className="flex flex-wrap gap-2">
                <Button look="secondary" icon={Pause} waiting={busy === "pause" || change.resting} disabled={!online} why={why} onClick={() => { void act("pause"); }}>Pause</Button>
                <Button look="secondary" icon={MessageSquarePlus} disabled={!online || change.resting} why={why} onClick={() => setAdding(true)}>Say more</Button>
                <Button look="danger-quiet" icon={Square} waiting={busy === "stop"} disabled={!online} why={why} onClick={() => { void act("stop"); }}>Stop</Button>
              </div>
              <p className="text-md text-text-secondary">You can leave this page. It goes on by itself, and you are told when it is ready.{change.long && " It is a big job, so it also goes on after a limit."}{change.did > 0 && ` ${change.did === 1 ? "One step" : `${change.did} steps`} so far.`}</p>
            </div>
          )}
          {change.state === "waiting" && (
            <div className="flex flex-col items-start gap-4">
              <p role="status" className="text-lg text-text">It waits its turn. Each project has one change made at a time, and only a few are made side by side.</p>
              <div className="flex flex-wrap gap-2">
                <Button look="secondary" onClick={() => openAddress("/work")}>See the line</Button>
                <Button look="secondary" icon={MessageSquarePlus} disabled={!online} why={why} onClick={() => setAdding(true)}>Say more</Button>
                <Button look="danger-quiet" waiting={busy === "stop"} disabled={!online} why={why} onClick={() => { void act("stop"); }}>Take out of the line</Button>
              </div>
            </div>
          )}
          {change.state === "paused" && (
            <div className="flex flex-col items-start gap-4">
              <p role="status" className="text-lg text-text">{change.onAt !== null ? `It goes on by itself ${whenWords(change.onAt, new Date())}${files.length === 0 ? "" : `, with ${files.length === 1 ? "one file" : `${files.length} files`} changed so far`}.` : files.length === 0 ? "It is paused, and nothing was changed yet." : `It is paused, with ${files.length === 1 ? "one file" : `${files.length} files`} changed so far.`}</p>
              <div className="flex flex-wrap gap-2">
                <Button icon={CirclePlay} waiting={busy === "go"} disabled={!online} why={why} onClick={() => { void act("go"); }}>{change.onAt !== null ? "Carry on now" : "Carry on"}</Button>
                {change.onAt !== null && <Button look="secondary" waiting={busy === "pause"} disabled={!online} why={why} onClick={() => { void act("pause"); }}>{M.LEAVE_PAUSED}</Button>}
                <Button look="secondary" icon={MessageSquarePlus} disabled={!online} why={why} onClick={() => setAdding(true)}>Say more</Button>
                <Button look="danger-quiet" waiting={busy === "throw-away"} disabled={!online} why={why} onClick={() => setAsking("throw-away")}>Throw it away</Button>
              </div>
            </div>
          )}
          {(change.state === "in" || change.state === "branch") && (
            <div className="flex flex-col items-start"><p role="status" className="break-words text-lg text-text">{change.state === "in" ? `It is in ${place}.` : `It is on a branch of its own in ${change.repo}, a copy beside your main code. Nothing changed in ${change.branch}.`}</p>{change.state === "branch" && <p className="mt-2 text-md text-text-secondary">To let it into your main code, look at it there, press Create pull request, and then Merge pull request. Or put it in from here.</p>}{change.url !== null && <TextLink out href={change.url}>Look at it there</TextLink>}
              {fromBranch && <div className="mt-4"><Button waiting={busy === "put-in"} disabled={!online || busy !== null} why={why} onClick={() => setAsking("put-in")}>Put it in</Button></div>}
              {change.state === "branch" && change.behind && failed === null && <p className="mt-2 text-md text-text">The main code has changed since, so it can't go in from here. If you merged it there, it is in already.</p>}</div>
          )}
          {!working && (change.words !== "" || change.problem !== null) && (
            <div className="flex flex-col gap-3">
              {change.problem !== null && <p role={change.onAt === null ? "alert" : undefined} className={cx("whitespace-pre-wrap break-words text-md", change.onAt === null ? "text-danger" : "text-text-secondary")}>{change.problem}</p>}
              {change.words !== "" && <p className="whitespace-pre-wrap break-words text-md text-text">{change.words}</p>}
            </div>
          )}
          {!working && change.pages > 0 && (
            <section aria-label="The page" className="flex min-w-0 flex-col gap-3">
              {looking || (ready && byEye) ? <PageLook id={change.id} project={change.project?.name ?? change.repo} /> : <div className="flex"><Button look="secondary" onClick={() => setLooking(true)}>{M.SEE_PAGE}</Button></div>}
            </section>
          )}
          {change.state === "nothing" && change.words === "" && <p className="text-lg text-text">{change.aiName} changed nothing and did not say why.</p>}
          {change.state === "nothing" && <div className="flex"><Button look="secondary" disabled={!online} why={why} onClick={() => goOn("again")}>Ask in other words</Button></div>}
          {change.state === "stopped" && change.problem === null && <p className="text-lg text-text">You stopped it, and nothing was kept.</p>}
          {(change.state === "failed" || change.state === "stopped") && <div className="flex"><div className="flex flex-wrap gap-2"><Button waiting={busy === "again"} disabled={!online} why={why} onClick={() => { void act("again"); }}>Do it again</Button><Button look="secondary" disabled={!online} why={why} onClick={() => goOn("again")}>Ask in other words</Button></div></div>}
          {ready && (
            <div className="flex flex-col gap-4">
              {change.problems.length > 0 ? (
                <div role="alert" className="flex flex-col gap-1 text-md text-danger"><p>It may not be put in as it is:</p><ul className="list-disc pl-5">{change.problems.map((p) => <li key={p} className="whitespace-pre-wrap break-words">{p}</li>)}</ul></div>
              ) : <p className={cx("text-md font-medium", verdict.bad ? "text-danger" : "text-text")}>{verdict.words}{!byEye && M.untried(change.checks) && <span className="mt-2 block font-normal text-text-secondary">{M.UNTRIED}</span>}</p>}
              {first && !change.behind && <p className="text-md text-text-secondary">{M.FIRST_ON_BRANCH}</p>}
              {change.behind && failed === null && <p className="text-md text-text">The code has changed there since this was made, so it can't go straight in.</p>}
            </div>
          )}
          {!ready && failed !== null && <p role="alert" className="break-words text-md text-danger">{failed}</p>}
          {change.checks.length > 0 && (
            <section aria-label="Checks"><SectionHeader title="Checks" count={change.checks.length} /><ListGroup label="Checks">{change.checks.map((k) => <CheckRow key={k.name} check={k} />)}</ListGroup></section>
          )}
          {files.length > 0 && change.diff !== null && (
            <section aria-label="The code" className="flex flex-col gap-3">
              <SectionHeader title="The code" />
              <p className="text-md text-text-secondary">{changeSummary(change.diff)}</p>
              {change.left.length > 0 && <p className="break-words text-sm text-text-secondary">Not in it, because the project leaves such names out: {change.left.join(", ")}</p>}
              <ul aria-label="Files" className="flex flex-col gap-3">{files.map((f, i) => <FileBlock key={`${f.folder}/${f.name}:${i}`} file={f} />)}</ul>
            </section>
          )}
          <section aria-label="What you asked for" className="flex flex-col gap-3">
            <SectionHeader title="What you asked for" />
            {change.earlier !== null && <p className="whitespace-pre-wrap break-words text-md text-text-secondary">{change.earlier.ask}</p>}
            <p className="whitespace-pre-wrap break-words text-md text-text">{change.ask}</p>
            {change.took > 0 && <p className="text-sm text-text-secondary">It took about as much of {change.aiName} as {questionsWords(change.took)} to Chat.</p>}
          </section>
          {ready && (
            <div className="deed-bar flex flex-col gap-3">
              {failed !== null && <p role="alert" className="break-words text-md text-danger">{failed}</p>}
              <div className="flex flex-wrap items-center gap-2">
                {change.behind && <Button waiting={busy !== null} disabled={!online} why={why} onClick={() => goOn("again")}>Ask again on the newest code</Button>}
                {verdict.bad && !change.behind && <Button waiting={busy !== null && !mayGoIn} disabled={!online} why={why} onClick={() => goOn("on")}>Ask for a change</Button>}
                {mayGoIn && <Button look={verdict.bad ? "secondary" : "primary"} waiting={busy !== null} disabled={!online} why={why} onClick={() => { if (first) void act("branch"); else setAsking("put-in"); }}>{first ? M.BRANCH_LABEL : "Put it in"}</Button>}
                {!verdict.bad && !change.behind && <Button look="secondary" disabled={!online} why={why} onClick={() => goOn("on")}>Ask for a change</Button>}
                {online && <MoreMenu label="More for this change" items={[
                  ...(first && mayGoIn ? [{ label: "Put it in now", icon: GitMerge, line: `Straight into ${change.branch}. If your site publishes itself from there, it goes live`, onPress: () => setAsking("put-in") }]
                    : change.problems.length === 0 ? [{ label: M.BRANCH_LABEL, icon: GitBranch, line: "A copy beside your main code, to try or to show first", onPress: () => { void act("branch"); } }] : []),
                  { label: "Throw it away", icon: Trash2, danger: true, onPress: () => setAsking("throw-away") },
                ]} />}
              </div>
            </div>
          )}
        </div>
      </Page>
      {view !== null && more !== null && <NewChangeSheet open view={view} from={back} projectId={change.project?.id ?? null} start={more === "again" ? M.askAgain(change, back === null) : ""} onClose={() => setMore(null)} onView={setView} onMade={(made) => { setMore(null); openAddress(`/build/${made}`); }} />}
      <SayMore item={adding ? { key: `change:${id}`, state: working ? "working" : "next", title: change.title } : null} onClose={() => setAdding(false)}
        onSay={async (words) => { setChange(await api.buildingDo(id, "more", { words })); setReadAt(Date.now()); void lookAtWork(); }} />
      <Dialog open={asking === "put-in"} title="Put this change in?" action="Put it in" cancel="Not yet"
        body={`It goes into your main code, ${place}, now. If your site publishes itself from there, this makes it live.${change.state === "branch" ? M.FROM_BRANCH : ""}${verdict.bad ? ` ${verdict.words}` : ""}${change.diff?.cut === true ? " A part of it is too long to show on this page, so look at it on a branch first if you want to read it all." : ""}`}
        onAction={() => { setAsking(null); void act("put-in"); }} onCancel={() => setAsking(null)} />
      <Dialog open={asking === "throw-away"} title="Throw this change away?" body="Your code stays as it is. The change can't be brought back." action="Throw it away" cancel="Keep it" danger
        onAction={() => { setAsking(null); void act("throw-away"); }} onCancel={() => setAsking(null)} />
    </div>
  );
}
