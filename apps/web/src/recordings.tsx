// The recordings, and the page of one: while it is made, what is said as it is written down; afterwards what came of it, for the
// owner to mark what is kept, beside every word that was said.
// Design: marking an outcome puts the marker's yellow over it, as over everything that is the owner's own.
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, FolderInput, Languages, Lock, LockOpen, Mic, Pencil, Search, Sparkles, Trash2, VolumeX } from "lucide-react";
import { Wrong, useWork } from "./ais-parts.tsx";
import { openAddress, replaceAddress } from "./address.ts";
import { api } from "./api.ts";
import { useCopyButton } from "./copy.ts";
import { MoreMenu } from "./more-menu.tsx";
import { Dialog, Sheet, Toast } from "./overlays.tsx";
import type { ToastMessage } from "./overlays.tsx";
import { frontPanel } from "./panel-room.ts";
import { askFrom } from "./picked-start.ts";
import { HowFar, RecorderPanel } from "./recorder-parts.tsx";
import { useRecorder } from "./recorder.ts";
import { askToRecord } from "./record-start.ts";
import { changeRecording, deleteRecording, deleteSound, endRecording, fetchSpeech, getRecording, getRecordings, keepFrom, recordingDo, seenRecording, stopSpeech } from "./recordings-api.ts";
import * as M from "./recordings-model.ts";
import type { RecordingsView, SpeechView } from "./recordings-model.ts";
import { lookAtWork } from "./work-live.ts";
import { Button, Empty, ErrorState, Field, ListGroup, ListRow, Page, SectionHeader, SkeletonRows, cx, fieldBase, useOnline, useShowSkeleton } from "./ui.tsx";
import { OUTCOME_PARTS, clockOf } from "../../../packages/shared/src/recording.ts";
import type { Outcome, Paragraph, RecordingView } from "../../../packages/shared/src/recording.ts";

const CHEVRON = <ChevronRight aria-hidden className="size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />;
const words = (e: unknown): string => (e instanceof Error && e.message !== "" ? e.message : "That did not work. Try again.");
const back = (label: string, to: string) => <div className="-ml-4 -mt-2 flex"><Button look="quiet" icon={ChevronLeft} onClick={() => openAddress(to)}>{label}</Button></div>;

/** Reads something anew while it changes, and whenever this device is online again. */
function useLook<T>(read: () => Promise<T>, every: (v: T | null) => number | null, key: string): { v: T | null; lost: string | null; look: () => void; put: (v: T) => void } {
  const online = useOnline(), [v, setV] = useState<T | null>(null), [lost, setLost] = useState<string | null>(null), turn = useRef(0);
  const look = useCallback(() => { const mine = ++turn.current; void read().then((x) => { if (mine === turn.current) { setV(x); setLost(null); } }).catch((e: unknown) => { if (mine === turn.current) setLost(words(e)); }); }, [key]);
  useEffect(() => { setV(null); setLost(null); }, [key]);
  useEffect(() => { look(); return () => { turn.current++; }; }, [look, online]);
  const ms = every(v);
  useEffect(() => { if (ms === null || !online) return; const t = setInterval(() => { if (!document.hidden) look(); }, ms); return () => clearInterval(t); }, [ms, online, look]);
  return { v, lost, look, put: (x) => { turn.current++; setV(x); } };
}

/** What AGNTI still needs to listen, with the one press that gets it. */
function SpeechNeeds({ speech, language, onChanged }: { speech: SpeechView; language: string; onChanged: () => void }) {
  const { doing, wrong, run } = useWork(), tongue = M.languageOf(speech, language), online = useOnline();
  if (tongue === undefined || tongue.ready) return null;
  const now = speech.fetching;
  return (
    <section aria-label="What AGNTI needs to listen" className="flex max-w-reading flex-col items-start gap-3 border-t-2 border-text pt-3">
      <p className="text-md text-text">{now !== null ? `Fetching ${speech.name}, ${Math.floor(now.done * 100)}%. The words come by themselves when it is here.` : `To write down what is said, AGNTI needs ${speech.name}, an open program that runs on your own computer. It is ${tongue.size} MB from ${speech.site}, and is fetched once.`}</p>
      {now !== null ? <><HowFar done={now.done} /><Button look="secondary" waiting={doing === "stop"} onClick={() => { void run("stop", async () => { await stopSpeech(); onChanged(); }); }}>Stop</Button></>
        : <Button waiting={doing === "get"} disabled={!online} why={online ? undefined : "You are offline"} onClick={() => { void run("get", async () => { await fetchSpeech(language); onChanged(); }); }}>Get it</Button>}
      {(wrong ?? speech.wrong) !== null && now === null && <Wrong words={(wrong ?? speech.wrong)!} />}
    </section>
  );
}

function List() {
  const [find, setFind] = useState(""), [asked, setAsked] = useState("");
  useEffect(() => { const t = setTimeout(() => setAsked(find), 250); return () => clearTimeout(t); }, [find]);
  const { v, lost, look } = useLook<RecordingsView>(() => getRecordings(asked), (x) => (x?.recordings.some((r) => r.state !== "ready") ? 3_000 : null), asked), online = useOnline();
  const [had, setHad] = useState<RecordingsView | null>(null);
  useEffect(() => { if (v !== null) setHad(v); }, [v]);
  const shown = v ?? had, skeleton = useShowSkeleton(shown === null && lost === null && online);
  const begin = (): void => askToRecord();
  const none = shown !== null && shown.recordings.length === 0 && asked === "";
  return (
    <Page title={M.RECORDINGS_TITLE} over={back("Work", "/work")} actions={none || shown === null ? undefined : <Button icon={Mic} onClick={begin}>{M.RECORD_MEETING}</Button>}>
      {shown === null ? (lost !== null ? <ErrorState title="Your recordings could not be read" reason={lost} onRetry={look} /> : !online ? <p className="text-md text-text-secondary">You're offline. Your recordings are shown when this device reaches AGNTI again.</p> : skeleton && <SkeletonRows rows={4} label="Loading your recordings" />)
        : none ? <Empty icon={Mic} title="Nothing recorded yet" action={<Button onClick={begin}>{M.RECORD_MEETING}</Button>}>AGNTI writes down what is said, and afterwards what was decided and who promised what. The sound never leaves your own computers.</Empty>
          : (
            <div className="flex max-w-reading flex-col gap-6">
              <label className="relative flex items-center"><span className="sr-only">Find in your recordings</span><Search aria-hidden className="pointer-events-none absolute left-3 size-5 text-text-tertiary" strokeWidth={1.75} />
                <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find what was said" className={cx(fieldBase, "h-tap border-border-control pl-10")} /></label>
              {shown.recordings.length === 0 ? <p role="status" className="text-md text-text-secondary">Nobody said that in a recording.</p>
                : <ListGroup label={M.RECORDINGS_TITLE}>{shown.recordings.map((r) => <ListRow key={r.id} title={r.title} line={<span className={r.problem !== null ? "text-danger" : ""}>{M.rowLine(r)}</span>} leading={r.confidential ? <Lock aria-label="Confidential" className="size-5" strokeWidth={1.75} /> : undefined} trailing={CHEVRON} onClick={() => openAddress(`${M.RECORDINGS_PATH}/${r.id}`)} />)}</ListGroup>}
            </div>
          )}
    </Page>
  );
}

/** The words, each paragraph with its time. While they are being written the newest stays in sight. */
function Said({ paragraphs, live, at, find, onFind }: { paragraphs: readonly Paragraph[]; live: boolean; /** The paragraph that was asked for. */ at: { n: number; turn: number } | null; find: string; onFind: (w: string) => void }) {
  const end = useRef<HTMLDivElement>(null), rows = useRef(new Map<number, HTMLLIElement>()), found = M.foundIn(paragraphs, find);
  const length = paragraphs.reduce((n, p) => n + p.text.length, 0);
  useEffect(() => {
    if (!live || end.current === null) return;
    // Only for one who reads at the end already.
    if (end.current.getBoundingClientRect().top < window.innerHeight + 240) end.current.scrollIntoView({ block: "nearest" });
  }, [live, length]);
  useEffect(() => { if (at !== null) { const row = rows.current.get(at.n); row?.scrollIntoView({ block: "center" }); row?.focus({ preventScroll: true }); } }, [at]);
  return (
    <section aria-label="What was said" className="flex min-w-0 flex-col gap-4">
      <SectionHeader title={live ? "What is said" : "What was said"} />
      {!live && paragraphs.length > 6 && (
        <label className="relative flex items-center"><span className="sr-only">Find in this recording</span><Search aria-hidden className="pointer-events-none absolute left-3 size-5 text-text-tertiary" strokeWidth={1.75} />
          <input type="search" value={find} onChange={(e) => onFind(e.target.value)} placeholder="Find in this recording" className={cx(fieldBase, "h-tap border-border-control pl-10")} /></label>
      )}
      {find.trim() !== "" && <p role="status" className="text-sm text-text-secondary">{found.length === 0 ? "Nobody said that here." : found.length === 1 ? "Said in one place" : `Said in ${found.length} places`}</p>}
      <ol className="flex flex-col gap-5">
        {found.map((p) => (
          <li key={p.n} ref={(el) => { if (el === null) rows.current.delete(p.n); else rows.current.set(p.n, el); }} tabIndex={-1} className={cx("flex gap-3 rounded-control outline-none focus-visible:outline-2 focus-visible:outline-accent", at?.n === p.n && "bg-surface-selected")}>
            <span className="w-14 shrink-0 pt-0.5 font-mono text-sm tabular text-text-tertiary">{clockOf(p.at)}</span>
            <p className="min-w-0 max-w-reading break-words text-md text-text">{M.markedParts(p.text, find).map((x, i) => (x.found ? <mark key={i} className="marked">{x.text}</mark> : <span key={i}>{x.text}</span>))}</p>
          </li>
        ))}
      </ol>
      <div ref={end} />
    </section>
  );
}

/** One thing that came of it: marked to be kept, or not, or kept already. */
function OutcomeRow({ o, r, on, text, busy, onMark, onText, onGo }: { o: Outcome; r: RecordingView; on: boolean; text: string; busy: boolean; onMark: () => void; onText: (t: string) => void; onGo: (n: number) => void }) {
  const box = useRef<HTMLTextAreaElement>(null), [editing, setEditing] = useState(false), kept = o.item !== null, first = r.paragraphs[o.on[0] ?? -1];
  useEffect(() => { if (editing) box.current?.focus(); }, [editing]);
  const time = first !== undefined && <button type="button" onClick={() => onGo(o.on[0]!)} aria-label={`Show what was said at ${clockOf(first.at)}`} className="answer-action min-h-tap min-w-tap shrink-0 px-2 font-mono text-sm tabular">{clockOf(first.at)}</button>;
  if (editing) return (
    <li className="flex flex-col gap-2 py-2">
      <textarea aria-label="Say it better" ref={box} rows={3} value={text} maxLength={2_000} onChange={(e) => onText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); setEditing(false); } }} className={cx(fieldBase, "border-border-control py-2")} />
      <div className="flex"><Button look="secondary" disabled={text.trim() === ""} why="Write something first" onClick={() => setEditing(false)}>Done</Button></div>
    </li>
  );
  return (
    <li className="flex items-start gap-1">
      {o.part === "about" || kept ? <p className="min-w-0 flex-1 break-words py-2.5 text-md text-text"><span className={kept ? "marked" : ""}>{o.text}</span>{kept && <span className="text-sm text-text-secondary"> Kept</span>}</p> : (
        <label className="flex min-h-tap min-w-0 flex-1 cursor-pointer items-start gap-3 py-2.5 text-md text-text">
          <input type="checkbox" checked={on} disabled={busy} onChange={onMark} className="mt-0.5 size-5 shrink-0 accent-accent" />
          <span className="min-w-0 break-words"><span className={on ? "marked" : ""}>{text}</span></span>
        </label>
      )}
      {!kept && o.part !== "about" && <button type="button" aria-label={`Change: ${text}`} title="Change the words" onClick={() => { if (!on) onMark(); setEditing(true); }} className="answer-action size-11 shrink-0"><Pencil aria-hidden className="size-4" strokeWidth={1.75} /></button>}
      {time}
    </li>
  );
}

function CameOfIt({ r, online, onGo, put, say }: { r: RecordingView; online: boolean; onGo: (n: number) => void; put: (r: RecordingView) => void; say: (t: ToastMessage) => void }) {
  const [picks, setPicks] = useState<ReadonlySet<number>>(() => new Set(M.firstPicks(r.outcomes))), [texts, setTexts] = useState<ReadonlyMap<number, string>>(new Map());
  const { doing, wrong, run } = useWork();
  useEffect(() => { setPicks(new Set(M.firstPicks(r.outcomes))); setTexts(new Map()); }, [r.id, r.wroteAt]);
  const chosen = [...picks].filter((n) => r.outcomes[n]?.item === null).sort((a, b) => a - b), of = (n: number): string => texts.get(n) ?? r.outcomes[n]!.text;
  const why = !online ? "You are offline" : chosen.some((n) => of(n).trim() === "") ? "One of them has no words" : undefined;
  const keep = (): void => { void run("keep", async () => {
    const next = await keepFrom(r.id, chosen.map((n) => ({ n, text: of(n) })));
    put(next); setTexts(new Map()); setPicks(new Set());
    say({ id: Date.now(), text: M.keptWords(chosen.length, r.project?.name ?? null), ...(r.project === null ? {} : { onOpen: () => openAddress(`/projects/${r.project!.id}`) }) });
  }); };
  return (
    <div className="flex min-w-0 flex-col gap-8">
      {OUTCOME_PARTS.map((part) => {
        const some = M.partOf(r.outcomes, part);
        return some.length === 0 ? null : (
          <section key={part} aria-label={M.PART_TITLES[part]} className="min-w-0">
            <SectionHeader title={M.PART_TITLES[part]} count={part === "about" ? undefined : some.length} />
            <ul className="flex flex-col">{some.map((o) => <OutcomeRow key={o.n} o={o} r={r} on={picks.has(o.n)} text={of(o.n)} busy={doing !== null} onGo={onGo} onMark={() => setPicks((p) => { const s = new Set(p); if (!s.delete(o.n)) s.add(o.n); return s; })} onText={(t) => setTexts((m) => new Map(m).set(o.n, t))} />)}</ul>
          </section>
        );
      })}
      {(chosen.length > 0 || wrong !== null) && (
        <div className="flex flex-col items-start gap-2">
          {wrong !== null && <Wrong words={wrong} />}
          {chosen.length > 0 && <Button waiting={doing === "keep"} disabled={why !== undefined} why={why} onClick={keep}>{M.keepLabel(chosen.length, r.project?.name ?? null)}</Button>}
          <p className="text-sm text-text-secondary">Promises come back on Today until they are done.</p>
        </div>
      )}
      {r.by !== null && <p className="text-sm text-text-secondary">Written by {r.by} from what was said. It can be wrong: press a time to see the words.</p>}
    </div>
  );
}

type Panel = "name" | "project" | "language" | null;
function ChangeSheet({ r, panel, languages, onClose, put }: { r: RecordingView; panel: Panel; languages: SpeechView["languages"]; onClose: () => void; put: (r: RecordingView) => void }) {
  const [title, setTitle] = useState(r.title), [project, setProject] = useState<number | null>(r.project?.id ?? null), [language, setLanguage] = useState(r.language), [projects, setProjects] = useState<{ id: number; name: string }[]>(r.project === null ? [] : [r.project]);
  const { doing, wrong, run, setWrong } = useWork();
  useEffect(() => {
    if (panel === null) return;
    setTitle(r.title); setProject(r.project?.id ?? null); setLanguage(r.language); setWrong(null);
    if (panel === "project") void api.projects().then((x) => setProjects(x.projects)).catch((e: unknown) => setWrong(words(e)));
  }, [panel]);
  const save = (): void => { void run("save", async () => {
    put(panel === "language" ? await recordingDo(r.id, "again", { language }) : await changeRecording(r.id, panel === "name" ? { title } : { projectId: project }));
    onClose();
  }); };
  const select = cx(fieldBase, "h-tap border-border-control active:bg-surface-selected");
  return (
    <Sheet open={panel !== null} title={panel === "name" ? "Rename" : panel === "project" ? "Move to a project" : "Write down the words again"} onClose={onClose}
      footer={<><>{wrong !== null && <Wrong words={wrong} />}</><Button wide waiting={doing !== null} disabled={panel === "name" && title.trim() === ""} why="Give it a name" onClick={save}>{panel === "language" ? "Write them again" : "Save"}</Button></>}>
      {panel === "name" ? <Field label="Name" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
        : panel === "project" ? (
          <label className="flex flex-col gap-2 text-sm font-medium text-text">Project<select value={project ?? ""} onChange={(e) => setProject(e.target.value === "" ? null : Number(e.target.value))} className={select}><option value="">No project</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <span className="font-normal text-text-secondary">What you kept already stays where it is.</span></label>
        ) : (
          <label className="flex flex-col gap-2 text-sm font-medium text-text">Language that is spoken<select value={language} onChange={(e) => setLanguage(e.target.value)} className={select}>{languages.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
            <span className="font-normal text-text-secondary">What an AI wrote of the old words goes. What you kept stays in your notes.</span></label>
        )}
    </Sheet>
  );
}

function One({ id }: { id: string }) {
  const online = useOnline(), recorder = useRecorder(), mine = recorder.id === id && recorder.phase !== "idle";
  const { v: r, lost, look, put } = useLook<RecordingView>(() => getRecording(id), (x) => (x === null ? null : x.state === "ready" ? null : x.problem !== null ? 4_000 : 2_000), id);
  const [speech, setSpeech] = useState<SpeechView | null>(null), [panel, setPanel] = useState<Panel>(null), [away, setAway] = useState<"all" | "sound" | null>(null), [find, setFind] = useState(""), [at, setAt] = useState<{ n: number; turn: number } | null>(null), [toast, setToast] = useState<ToastMessage | null>(null);
  const { doing, wrong, run } = useWork(), copy = useCopyButton("Copy all");
  const needs = r !== null && r.state !== "ready" && speech !== null && M.languageOf(speech, r.language)?.ready !== true;
  const lookSpeech = useCallback(() => { void getRecordings().then((x) => setSpeech(x.speech)).catch(() => { /* asked again */ }); }, []);
  useEffect(() => { lookSpeech(); }, [id, online]);
  useEffect(() => { if (!needs) return; const t = setInterval(lookSpeech, 1_500); return () => clearInterval(t); }, [needs]);
  // The recorder has just ended: what comes next is not waited for.
  useEffect(() => { if (!mine) look(); }, [mine]);
  const ready = r?.state === "ready";
  useEffect(() => { if (ready) void seenRecording(id).then(() => lookAtWork()).catch(() => { /* it stays on the list */ }); }, [ready, id]);
  const skeleton = useShowSkeleton(r === null && lost === null);
  const over = back(M.RECORDINGS_TITLE, M.RECORDINGS_PATH);
  if (r === null) return <Page title="Recording" over={over}>{lost !== null ? <ErrorState title="This recording could not be read" reason={lost} onRetry={look} /> : skeleton ? <SkeletonRows rows={5} label="Loading the recording" /> : null}</Page>;
  const act = (name: string, work: () => Promise<RecordingView>): void => { void run(name, async () => put(await work())); };
  const why = online ? undefined : "You are offline", now = M.nowLine(r), live = r.state === "recording" || r.state === "hearing", said = r.paragraphs.length > 0;
  const go = (n: number): void => { setFind(""); setAt((x) => ({ n, turn: (x?.turn ?? 0) + 1 })); };
  const more = [
    { label: "Rename", icon: Pencil, onPress: () => { setPanel("name"); frontPanel("Rename"); } },
    { label: r.project === null ? "Put in a project" : "Move to another project", icon: FolderInput, onPress: () => { setPanel("project"); frontPanel("Move to a project"); } },
    { label: r.confidential ? "Not confidential any more" : "Make it confidential", icon: r.confidential ? LockOpen : Lock, onPress: () => act("shut", async () => { const next = await changeRecording(id, { confidential: !r.confidential }); if (next.confidential && next.outcomes.some((o) => o.item !== null)) setToast({ id: Date.now(), text: "Confidential now. What you kept of it before is not, and stays as it is." }); return next; }) },
    ...(r.state === "ready" && r.wroteAt !== null && r.writer !== null ? [{ label: "Find what came of it again", icon: Sparkles, onPress: () => act("write", () => recordingDo(id, "write")) }] : []),
    ...(!live && r.sound !== null ? [{ label: "Write down the words again", icon: Languages, onPress: () => { setPanel("language"); frontPanel("Write down the words again"); } }, { label: "Delete the sound now", icon: VolumeX, onPress: () => setAway("sound") }] : []),
    { label: "Delete the recording", icon: Trash2, danger: true, onPress: () => setAway("all") },
  ];
  return (
    <Page wide title={M.pageTitle(r.title)} over={over} line={r.state === "recording" ? undefined : `${M.whenLine(r)}${r.project === null ? "" : `, in ${r.project.name}`}${r.confidential ? ". Confidential" : ""}`}
      actions={mine ? undefined : <div className="flex items-center gap-2">
        {r.state === "ready" && said && <Button disabled={!online || r.confidential} why={why ?? "It is confidential, so no AI is told what was said"} onClick={() => askFrom({ kind: "recording", id }, M.askWords(r), r.project)}>Ask about it</Button>}
        {r.state === "ready" && said && <Button look="secondary" onClick={() => { void copy.copy(M.asText(r)); }}>{copy.label}</Button>}
        <MoreMenu items={more} />
      </div>}>
      <div className="flex flex-col gap-8">
        {mine && <RecorderPanel />}
        {!mine && r.state === "recording" && (
          <div className="flex flex-col items-start gap-3">
            <p role="status" className="text-lg text-text">It is being recorded on another device, or in another window.</p>
            <Button look="secondary" waiting={doing === "end"} disabled={!online} why={why} onClick={() => act("end", () => endRecording(id))}>End it here</Button>
          </div>
        )}
        {needs && speech !== null && <SpeechNeeds speech={speech} language={r.language} onChanged={() => { lookSpeech(); look(); }} />}
        {now !== null && !mine && !needs && <div className="flex max-w-reading flex-col gap-3"><p role="status" className="text-md text-text-secondary">{now}</p>{r.state === "hearing" && r.seconds > 0 && <HowFar done={r.heard / r.seconds} />}</div>}
        {wrong !== null && <Wrong words={wrong} />}
        {r.problem !== null && r.state === "ready" && (
          <div className="flex max-w-reading flex-col items-start gap-3"><Wrong words={r.problem} />
            {said ? r.writer !== null && <Button look="secondary" waiting={doing === "write"} disabled={!online} why={why} onClick={() => act("write", () => recordingDo(id, "write"))}>Try again</Button> : r.sound !== null && <Button look="secondary" waiting={doing === "again"} disabled={!online} why={why} onClick={() => act("again", () => recordingDo(id, "again"))}>Try again</Button>}
          </div>
        )}
        {r.state === "ready" && r.problem === null && !said && <p className="max-w-reading text-md text-text">No words could be heard in it. If something was said, the microphone may have been too far away, or another language was spoken.</p>}
        <div className={r.outcomes.length > 0 ? "columns-that-fit gap-x-16 gap-y-12" : "max-w-reading"}>
          {r.outcomes.length > 0 && <CameOfIt r={r} online={online} onGo={go} put={put} say={setToast} />}
          <div className="flex min-w-0 flex-col gap-6">
            {r.state === "ready" && said && r.outcomes.length === 0 && r.problem === null && (
              <div className="flex max-w-reading flex-col items-start gap-3 border-t-2 border-text pt-3"><SectionHeader title="What came of it" />
                {r.writer !== null && !r.confidential ? <><p className="text-md text-text-secondary">{M.writerLine(r.writer, r.off, false)}</p><Button waiting={doing === "write"} disabled={!online} why={why} onClick={() => act("write", () => recordingDo(id, "write"))}>Find what was decided and promised</Button></> : <p className="text-md text-text-secondary">{r.off ?? "No AI can write it now."}</p>}
              </div>
            )}
            {said || live ? <Said paragraphs={r.paragraphs} live={live} at={at} find={find} onFind={setFind} /> : null}
            {r.state === "recording" && !needs && !said && <p className="-mt-4 text-md text-text-secondary">The words follow about twenty seconds behind what is said.</p>}
            {!live && M.soundWords(r.sound) !== null && <p className="text-sm text-text-secondary">{M.soundWords(r.sound)}</p>}
          </div>
        </div>
      </div>
      <ChangeSheet r={r} panel={panel} languages={speech?.languages ?? []} onClose={() => setPanel(null)} put={put} />
      <Dialog open={away !== null} danger title={away === "sound" ? "Delete the sound?" : "Delete this recording?"} body={away === "sound" ? "The words stay. They can't be written down again without the sound." : `"${r.title}" goes, with its words and its sound. What you kept of it stays in your notes.`} action={away === "sound" ? "Delete the sound" : "Delete it"} cancel="Keep it" onCancel={() => setAway(null)}
        onAction={() => { const what = away; setAway(null); if (what === "sound") act("sound", () => deleteSound(id)); else void run("away", async () => { await deleteRecording(id); void lookAtWork(); replaceAddress(M.RECORDINGS_PATH); window.dispatchEvent(new PopStateEvent("popstate")); }); }} />
      <Toast toast={toast} onGone={() => setToast(null)} />
    </Page>
  );
}

export const RecordingsPage = ({ id }: { id: string | null }) => (id === null ? <List /> : <One key={id} id={id} />);
