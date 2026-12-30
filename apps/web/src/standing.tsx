// The standing jobs on Work: the list, making one, and one of them on its own.
// Design: an empty list shows three things to ask for, and pressing one fills the form in.
// Design: the form asks for the sentence first. Everything after it already has an answer that will do.
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, Plus } from "lucide-react";
import { api } from "./api.ts";
import type { Project } from "./api.ts";
import { openAddress } from "./address.ts";
import { Dialog, Sheet } from "./overlays.tsx";
import { frontPanel } from "./panel-room.ts";
import { Button, Field, ListGroup, SectionHeader, Segmented, SkeletonRows, cx, fieldBase, useDesk, useShowSkeleton } from "./ui.tsx";
import * as M from "./standing-model.ts";
import type { StandingForm, StandingJob, StandingView } from "./standing-model.ts";

const LOOK_MS = 2_500;
const REST_MS = 30_000;
const words = (e: unknown, other: string): string => (e instanceof Error && e.message !== "" ? e.message : other);

function Choice({ label, value, options, onChange, hidden }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void; hidden?: boolean }) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <label htmlFor={id} className={cx("mb-2 text-sm font-medium text-text", hidden && "sr-only")}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={cx(fieldBase, "h-tap border-border-control active:bg-surface-selected")}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

function NewSheet({ open, start, view, onClose, onMade }: { open: boolean; start: Partial<StandingForm>; view: StandingView; onClose: () => void; onMade: (v: StandingView) => void }) {
  const [form, setForm] = useState<StandingForm>(M.EMPTY_FORM);
  const [fault, setFault] = useState<{ field: string; words: string } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [projects, setProjects] = useState<Project[]>([]);
  const box = useRef<HTMLTextAreaElement>(null);
  const askId = useId();
  useEffect(() => {
    if (!open) return;
    setForm({ ...M.EMPTY_FORM, ...start });
    setFault(null);
    setFailed(null);
    void api.projects().then((r) => setProjects(r.projects)).catch(() => { /* It can be made without a project. */ });
    // A sentence that is begun is gone on with at its end.
    const timer = setTimeout(() => { const b = box.current; if (b) { b.focus(); b.setSelectionRange(b.value.length, b.value.length); } }, 60);
    return () => clearTimeout(timer);
  }, [open, start]);
  const set = (more: Partial<StandingForm>): void => { setForm((f) => ({ ...f, ...more })); setFault(null); setFailed(null); };
  const ai = M.aiFor(view, form);
  const none = M.noneWords(view, form.web);
  const can = M.able(view.ais, form.web);
  const make = async (): Promise<void> => {
    if (waiting) return;
    const read = M.bodyOf(form, ai);
    if (!read.ok) { setFault(read); if (read.field === "ask") box.current?.focus(); return; }
    setWaiting(true);
    setFailed(null);
    try { onMade(await api.standingAdd(read.body)); } catch (e) { setFailed(words(e, "It could not be made. Try again.")); } finally { setWaiting(false); }
  };
  return (
    <Sheet open={open} title={M.STANDING_NEW} onClose={onClose}
      footer={(
        <div className="flex w-full flex-col gap-2">
          {failed !== null && <p role="alert" className="break-words text-md text-danger">{failed}</p>}
          <Button wide waiting={waiting} disabled={none !== null} why={none ?? undefined} onClick={() => { void make(); }}>Start it</Button>
        </div>
      )}>
      <form className="flex flex-col gap-6" onSubmit={(e) => { e.preventDefault(); void make(); }}>
        <div className="flex flex-col">
          <label htmlFor={askId} className="mb-2 text-sm font-medium text-text">What should it do?</label>
          <textarea ref={box} id={askId} value={form.ask} maxLength={8000} onChange={(e) => set({ ask: e.target.value })}
            aria-invalid={fault?.field === "ask" || undefined} aria-describedby={fault?.field === "ask" ? `${askId}-fault` : undefined}
            className={cx(fieldBase, "min-h-28 py-2", fault?.field === "ask" ? "border-danger" : "border-border-control")} />
          {fault?.field === "ask" && <p id={`${askId}-fault`} role="alert" className="mt-1 text-sm text-danger">{fault.words}</p>}
        </div>
        <div>
          <p className="mb-2 text-sm font-medium text-text">Where it looks</p>
          <Segmented label="Where it looks" value={form.web ? "web" : "notes"} onChange={(v) => set({ web: v === "web" })}
            options={[{ value: "notes", label: "My notes" }, { value: "web", label: "The web" }]} />
          <p role="status" className={cx("mt-2 text-sm", none === null ? "text-text-secondary" : "text-danger")}>{none ?? M.readsWords(view.ais, ai, form.web)}</p>
        </div>
        <div className="flex flex-col gap-3">
          <div className="flex gap-3">
            <Choice label="When" value={form.every} options={M.HOW_OFTEN} onChange={(v) => { if (M.everyIs(v)) set({ every: v }); }} />
            {form.every === "week" && <Choice label="Day" value={form.weekday} options={M.DAYS} onChange={(weekday) => set({ weekday })} />}
            {form.every === "month" && <Choice label="Date" value={form.date} options={M.DATES} onChange={(date) => set({ date })} />}
          </div>
          <Field label="Time" type="time" value={form.time} error={fault?.field === "time" ? fault.words : null} onChange={(e) => set({ time: e.target.value })} />
        </div>
        {can.length > 1 && <Choice label="Who does it" value={ai} options={can.map((a) => ({ value: a.id, label: a.name }))} onChange={(v) => set({ ai: v })} />}
        {projects.length > 0 && (
          <Choice label="Which project" value={form.projectId === null ? "" : String(form.projectId)}
            options={[{ value: "", label: form.web ? "None" : "All of them" }, ...projects.map((p) => ({ value: String(p.id), label: p.name }))]}
            onChange={(v) => set({ projectId: v === "" ? null : Number(v) })} />
        )}
        <p className="text-sm text-text-secondary">{M.onceWords(view.jobs)}</p>
      </form>
    </Sheet>
  );
}

function OneSheet({ job, now, busy, failed, onClose, onDo, onEnd }: { job: StandingJob | null; now: Date; busy: string | null; failed: string | null; onClose: () => void; onDo: (what: "run" | "pause" | "resume") => void; onEnd: () => void }) {
  const state = job === null ? null : M.stateWords(job, now);
  return (
    <Sheet open={job !== null} title={job?.title ?? ""} onClose={onClose}
      footer={job?.chatId ? <Button wide onClick={() => openAddress(`/chat/${job.chatId}`)}>{job.running ? "Watch it work" : "Read what it wrote"}</Button> : undefined}>
      {job !== null && state !== null && (
        <div className="flex flex-col gap-6">
          <p role="status" className={cx("break-words text-md", state.bad ? "text-danger" : "text-text")}>{state.words}</p>
          <dl className="flex flex-col gap-4 text-md">
            {job.ask.trim() !== job.title && <div><dt className="text-sm text-text-tertiary">What it does</dt><dd className="whitespace-pre-wrap break-words text-text">{job.ask}</dd></div>}
            <div><dt className="text-sm text-text-tertiary">When</dt><dd className="text-text">{job.when}</dd></div>
            <div><dt className="text-sm text-text-tertiary">How</dt><dd className="text-text">{job.aiName}, from {job.web ? "the web and none of your notes" : "your notes"}</dd></div>
            {job.project !== null && <div><dt className="text-sm text-text-tertiary">Project</dt><dd className="break-words text-text">{job.project.name}</dd></div>}
          </dl>
          {failed !== null && <p role="alert" className="break-words text-md text-danger">{failed}</p>}
          <div className="flex flex-wrap gap-2">
            {!job.running && <Button look="secondary" waiting={busy === "run"} onClick={() => onDo("run")}>Run it now</Button>}
            {job.nextRunAt !== null && <Button look="secondary" waiting={busy === "pause" || busy === "resume"} onClick={() => onDo(job.paused ? "resume" : "pause")}>{job.paused ? "Let it run" : "Pause"}</Button>}
            <Button look="danger-quiet" waiting={busy === "end"} onClick={onEnd}>End it</Button>
          </div>
        </div>
      )}
    </Sheet>
  );
}

export function StandingSection({ beside = null, online = true, now = new Date() }: { /** Where a desk draws the sheets: beside the page. */ beside?: HTMLElement | null; online?: boolean; now?: Date }) {
  const desk = useDesk();
  const [view, setView] = useState<StandingView | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const [making, setMaking] = useState<Partial<StandingForm> | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [ending, setEnding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const live = useRef(true);
  const start = useRef<Partial<StandingForm>>({});
  if (making !== null) start.current = making;
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const look = (): void => { void api.standing().then((v) => { if (live.current) { setView(v); setLost(null); } }).catch((e: unknown) => { if (live.current) setLost(words(e, "The standing jobs could not be read.")); }); };
  useEffect(() => { if (online) look(); }, [online]);
  const running = view?.jobs.some((j) => j.running) ?? false;
  useEffect(() => {
    if (!online) return;
    const timer = setInterval(() => { if (!document.hidden) look(); }, running ? LOOK_MS : REST_MS);
    return () => clearInterval(timer);
  }, [online, running]);
  const skeleton = useShowSkeleton(view === null && lost === null && online);
  const job = view?.jobs.find((j) => j.id === chosen) ?? null;
  const act = async (what: "run" | "pause" | "resume" | "end"): Promise<void> => {
    if (job === null || busy !== null) return;
    setBusy(what);
    setFailed(null);
    try { const v = await api.standingDo(job.id, what); setView(v); if (what === "end") setChosen(null); } catch (e) { setFailed(words(e, "That did not work. Try again.")); } finally { setBusy(null); }
  };
  const begin = (form: Partial<StandingForm>): void => { setChosen(null); setMaking(form); frontPanel(M.STANDING_NEW); };
  const openOne = (j: StandingJob): void => { setFailed(null); setMaking(null); setChosen(j.id); frontPanel(j.title); };
  const why = online ? undefined : "You are offline";
  const sheets = view !== null && (
    <>
      <NewSheet open={making !== null} start={start.current} view={view} onClose={() => setMaking(null)}
        onMade={(v) => { setView(v); setMaking(null); const made = v.jobs.find((j) => j.id === v.made); if (made) openOne(made); }} />
      <OneSheet job={job} now={now} busy={busy} failed={failed} onClose={() => setChosen(null)} onDo={(what) => { void act(what); }} onEnd={() => setEnding(true)} />
    </>
  );
  return (
    <section aria-label={M.STANDING_TITLE} className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionHeader title={M.STANDING_TITLE} count={view !== null && view.jobs.length > 0 ? view.jobs.length : undefined} />
        <Button icon={Plus} onClick={() => begin({})} disabled={!online || view === null} why={why}>{M.STANDING_NEW}</Button>
      </div>
      {skeleton && <SkeletonRows rows={2} label="Loading the standing jobs" />}
      {!online && view === null && <p className="text-md text-text-secondary">{M.STANDING_OFFLINE}</p>}
      {lost !== null && view === null && <div className="flex flex-col items-start gap-3"><p role="alert" className="break-words text-md text-danger">{lost}</p><Button look="secondary" onClick={look}>Try again</Button></div>}
      {view !== null && view.jobs.length === 0 && (
        <div className="flex flex-col gap-4">
          <p className="max-w-reading text-md text-text-secondary">{M.STANDING_OFFER}</p>
          <ListGroup label="Things to ask for">
            {M.STARTERS.map((s) => (
              <li key={s.ask} className="list-row">
                <button type="button" onClick={() => begin({ ...s.form, ask: s.ask })} disabled={!online}
                  className="flex min-h-tap w-full items-center gap-3 px-4 py-4 text-left transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2">
                  <span className="flex min-w-0 flex-1 flex-col gap-1"><span className="break-words text-lg text-text">{s.ask.trim().replace(/:$/, "")}</span><span className="text-sm text-text-secondary">{s.line}</span></span>
                  <Plus aria-hidden className="size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />
                </button>
              </li>
            ))}
          </ListGroup>
        </div>
      )}
      {view !== null && view.jobs.length > 0 && (
        <ListGroup label={M.STANDING_TITLE}>
          {view.jobs.map((j) => {
            const state = M.stateWords(j, now);
            return (
              <li key={j.id} className="list-row">
                <button type="button" onClick={() => openOne(j)} aria-current={chosen === j.id || undefined}
                  className={cx("relative flex min-h-tap w-full items-start gap-3 px-4 py-4 text-left transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2", chosen === j.id && "row-selected bg-surface-selected")}>
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="line-clamp-2 break-words text-lg text-text">{j.title}</span>
                    <span className="text-sm text-text-secondary">{M.howWords(j)}</span>
                    <span className={cx("line-clamp-4 break-words text-sm", state.bad ? "text-danger" : "text-text-secondary")}>{state.words}</span>
                  </span>
                  <ChevronRight aria-hidden className="mt-1 size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />
                </button>
              </li>
            );
          })}
        </ListGroup>
      )}
      {desk && beside ? createPortal(sheets, beside) : sheets}
      <Dialog open={ending && job !== null} title="End this standing job?" body={M.STANDING_END_BODY} action="End it" cancel="Keep it" danger
        onAction={() => { setEnding(false); void act("end"); }} onCancel={() => setEnding(false)} />
    </section>
  );
}
