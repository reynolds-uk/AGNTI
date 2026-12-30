// Standing jobs: making one, changing one, and one of them on its own.
// Design: the form asks for the sentence first. Everything after it already has an answer that will do.
import { useEffect, useId, useRef, useState } from "react";
import { api } from "./api.ts";
import type { Project } from "./api.ts";
import { openAddress } from "./address.ts";
import { AisWords } from "./ais-parts.tsx";
import { NoticesOffer } from "./notices-offer.tsx";
import { Dialog, Sheet } from "./overlays.tsx";
import { Button, Field, Segmented, SkeletonRows, cx, fieldBase, useDesk, useShowSkeleton } from "./ui.tsx";
import * as M from "./standing-model.ts";
import type { StandingForm, StandingJob, StandingView } from "./standing-model.ts";
import { countsWords, isUnfinished, otherAiWords } from "./ask-again-model.ts";
import type { Again } from "./ask-again-model.ts";
import { heldWords, holdWords } from "./typed-words.ts";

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

const NOTHING_READ: StandingView = { jobs: [], ais: [], chat: "", canWeb: [], made: null, started: false, had: false };

export function NewSheet({ open, start, view: read, again = null, edit = null, lost = null, onRead, onClose, onMade }: {
  open: boolean; start: Partial<StandingForm>;
  /** Null until it has been read. */
  view: StandingView | null;
  /** The answer in Chat that it is made from. */
  again?: Again | null;
  /** The one that is there and is changed. */
  edit?: number | null;
  /** Why it could not be read. */
  lost?: string | null;
  onRead?: () => void;
  onClose: () => void; onMade: (v: StandingView) => void;
}) {
  const view = read ?? NOTHING_READ;
  const ready = read !== null;
  const place = edit !== null ? `standing-change-${edit}` : again === null ? "standing" : `standing-${again.from.chatId}-${again.from.turnId}`;
  const [form, setForm] = useState<StandingForm>(M.EMPTY_FORM);
  const [fault, setFault] = useState<{ field: string; words: string } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [projects, setProjects] = useState<Project[]>([]);
  const desk = useDesk();
  const skeleton = useShowSkeleton(open && !ready && lost === null);
  const box = useRef<HTMLTextAreaElement>(null);
  const askId = useId();
  useEffect(() => {
    if (!open || !ready) return;
    setForm({ ...M.EMPTY_FORM, ...start, ask: again === null ? start.ask ?? heldWords(place) : heldWords(place) || (start.ask ?? "") });
    setFault(null);
    setFailed(null);
    void api.projects().then((r) => setProjects(r.projects)).catch(() => { /* It can be made without a project. */ });
    // On a phone the keyboard would cover a form that needs nothing more.
    if (again !== null && again.unfinished === null && !desk) return;
    // A sentence that is begun is gone on with at its end.
    const timer = setTimeout(() => { const b = box.current; if (b) { b.focus(); b.setSelectionRange(b.value.length, b.value.length); } }, 60);
    return () => clearTimeout(timer);
  }, [open, ready, start]);
  const set = (more: Partial<StandingForm>): void => { setForm((f) => ({ ...f, ...more })); setFault(null); setFailed(null); };
  const ai = M.aiFor(view, form);
  const none = M.noneWords(view, form.web);
  const can = M.able(view.ais, form.web);
  const counts = again === null ? null : countsWords(again, form, ai, new Date());
  const other = again === null ? null : otherAiWords(again, form, ai, view.ais);
  // Once the words are the person's own, what was said about the old ones is over.
  const note = again === null || form.ask !== start.ask ? null : again.note;
  const make = async (): Promise<void> => {
    if (waiting) return;
    const read = again !== null && again.note !== null && isUnfinished(again, form.ask) ? { ok: false as const, field: "ask", words: again.note } : M.bodyOf(form, ai);
    if (!read.ok) { setFault(read); if (read.field === "ask") box.current?.focus(); return; }
    setWaiting(true);
    setFailed(null);
    try { const { web: _web, ...same } = read.body; const made = edit !== null ? await api.standingChange(edit, same) : await api.standingAdd({ ...read.body, ...(again === null ? {} : { from: { chatId: again.from.chatId, turnId: again.from.turnId } }) }); holdWords(place, ""); onMade(made); } catch (e) { setFailed(words(e, "It could not be made. Try again.")); } finally { setWaiting(false); }
  };
  return (
    <Sheet open={open} title={edit !== null ? M.CHANGE_TITLE : M.STANDING_NEW} onClose={onClose}
      footer={ready && (
        <div className="flex w-full flex-col gap-2">
          {failed !== null && <p role="alert" className="break-words text-md text-danger">{failed}</p>}
          <Button wide waiting={waiting} disabled={none !== null} why={none ?? undefined} onClick={() => { void make(); }}>{edit !== null ? "Save" : "Start it"}</Button>
        </div>
      )}>
      {!ready && lost !== null && <div className="flex flex-col items-start gap-3"><p role="alert" className="break-words text-md text-danger">{lost}</p>{onRead && <Button look="secondary" onClick={onRead}>Try again</Button>}</div>}
      {!ready && lost === null && <div className="min-h-40">{skeleton && <SkeletonRows rows={3} label="Loading the standing jobs" />}</div>}
      {ready && <form className="flex flex-col gap-6" onSubmit={(e) => { e.preventDefault(); void make(); }}>
        <div className="flex flex-col">
          <label htmlFor={askId} className="mb-2 text-sm font-medium text-text">What should it do?</label>
          <textarea ref={box} id={askId} value={form.ask} maxLength={8000} onChange={(e) => { holdWords(place, e.target.value); set({ ask: e.target.value }); }}
            aria-invalid={fault?.field === "ask" || undefined} aria-describedby={fault?.field === "ask" ? `${askId}-fault` : note !== null ? `${askId}-note` : undefined}
            className={cx(fieldBase, "min-h-28 py-2", fault?.field === "ask" ? "border-danger" : "border-border-control")} />
          {fault?.field === "ask" && <p id={`${askId}-fault`} role="alert" className="mt-1 text-sm text-danger">{fault.words}</p>}
          {fault?.field !== "ask" && note !== null && <p id={`${askId}-note`} className="mt-2 break-words text-sm text-text-secondary">{note}</p>}
        </div>
        <div>
          <p className="mb-2 text-sm font-medium text-text">Where it looks</p>
          {edit !== null ? <p className="text-md text-text">{form.web ? "The web" : "Your notes"}</p> : <Segmented label="Where it looks" value={form.web ? "web" : "notes"} onChange={(v) => set({ web: v === "web" })}
            options={[{ value: "notes", label: "My notes" }, { value: "web", label: "The web" }]} />}
          <p role="status" className={cx("mt-2 text-sm", none === null ? "text-text-secondary" : "text-danger")}>{none !== null ? <AisWords words={none} /> : [other, M.readsWords(view.ais, ai, form.web, form.every === "once")].filter((w) => w !== null).join(" ")}</p>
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
        {edit === null && <p className="text-sm text-text-secondary">{M.onceAt(form, new Date()) ?? counts ?? M.onceWords(view.jobs)}</p>}
      </form>}
    </Sheet>
  );
}

export function OneSheet({ job, now, busy, failed, note = null, foot = null, fresh = false, onClose, onDo, onEnd, onEdit, onRead, onDone }: { job: StandingJob | null; onEdit?: () => void; /** It was made just now. */ fresh?: boolean; /** Said over and under all else. */ note?: string | null; foot?: string | null; onRead?: () => void; /** There is nothing new to read: the last button closes. */ onDone?: () => void; now: Date; busy: string | null; failed: string | null; onClose: () => void; onDo: (what: "run" | "stop" | "pause" | "resume") => void; onEnd: () => void }) {
  const state = job === null ? null : M.stateWords(job, now);
  return (
    <Sheet open={job !== null} title={job?.title ?? ""} onClose={onClose}
      footer={onDone ? <Button wide onClick={onDone}>Done</Button> : job?.chatId ? <Button wide onClick={() => { openAddress(`/chat/${job.chatId}`); onRead?.(); }}>{job.running ? "Watch it work" : "Read what it wrote"}</Button> : undefined}>
      {job !== null && state !== null && (
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-2 pt-1">
            {note !== null && <p role="status" className="break-words text-md text-text">{note}</p>}
            <p role="status" className={cx("break-words text-md", state.bad ? "text-danger" : note === null ? "text-text" : "text-text-secondary")}>{state.words}</p>
          </div>
          <dl className="flex flex-col gap-4 text-md">
            {job.ask.trim() !== job.title && <div><dt className="text-sm text-text-tertiary">What it does</dt><dd className="whitespace-pre-wrap break-words text-text">{job.ask}</dd></div>}
            <div><dt className="text-sm text-text-tertiary">When</dt><dd className="text-text">{job.when}</dd></div>
            <div><dt className="text-sm text-text-tertiary">How</dt><dd className="text-text">{job.aiName}, from {job.web ? "the web and none of your notes" : "your notes"}</dd></div>
            {job.project !== null && <div><dt className="text-sm text-text-tertiary">Project</dt><dd className="break-words text-text">{job.project.name}</dd></div>}
          </dl>
          {fresh && <NoticesOffer />}
          {failed !== null && <p role="alert" className="break-words text-md text-danger">{failed}</p>}
          <div className="flex flex-wrap gap-2">
            {!job.running && !job.waiting && <Button look="secondary" waiting={busy === "run"} onClick={() => onDo("run")}>Run now</Button>}
            {(job.running || job.waiting) && <Button look="secondary" waiting={busy === "stop"} onClick={() => onDo("stop")}>{job.waiting ? "Take out of the line" : "Stop"}</Button>}
            {job.nextRunAt !== null && <Button look="secondary" waiting={busy === "pause" || busy === "resume"} onClick={() => onDo(job.paused ? "resume" : "pause")}>{job.paused ? "Let it run" : "Pause"}</Button>}
            {onEdit !== undefined && <Button look="secondary" onClick={onEdit}>Change it</Button>}
            <Button look="danger-quiet" waiting={busy === "end"} onClick={onEnd}>End it</Button>
          </div>
          {foot !== null && <p className="text-sm text-text-secondary">{foot}</p>}
        </div>
      )}
    </Sheet>
  );
}

/** The jobs, read again for as long as they are looked at, and what is done to the one that is open. */
export function useJobs(watching: boolean) {
  const [view, setView] = useState<StandingView | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const look = (): void => { void api.standing().then((v) => { if (live.current) { setView(v); setLost(null); } }).catch((e: unknown) => { if (live.current) setLost(words(e, "The standing jobs could not be read.")); }); };
  useEffect(() => { if (watching) look(); }, [watching]);
  const running = view?.jobs.some((j) => j.running) ?? false;
  useEffect(() => {
    if (!watching) return;
    const timer = setInterval(() => { if (!document.hidden) look(); }, running ? LOOK_MS : REST_MS);
    return () => clearInterval(timer);
  }, [watching, running]);
  const job = view?.jobs.find((j) => j.id === chosen) ?? null;
  const act = async (what: "run" | "stop" | "pause" | "resume" | "end"): Promise<boolean> => {
    if (job === null || busy !== null) return false;
    setBusy(what);
    setFailed(null);
    try { const v = await api.standingDo(job.id, what); setView(v); if (what === "end") setChosen(null); return true; } catch (e) { setFailed(words(e, "That did not work. Try again.")); return false; } finally { setBusy(null); }
  };
  return { view, setView, lost, look, job, chosen, setChosen, busy, failed, setFailed, act };
}

export function EndDialog({ open, onEnd, onCancel }: { open: boolean; onEnd: () => void; onCancel: () => void }) {
  return <Dialog open={open} title="End this standing job?" body={M.STANDING_END_BODY} action="End it" cancel="Keep it" danger onAction={onEnd} onCancel={onCancel} />;
}
