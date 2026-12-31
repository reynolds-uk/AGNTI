// Before a recording: which project, and one press. The rest is under it, and is remembered on this device.
import { useEffect, useId, useRef, useState } from "react";
import { Mic } from "lucide-react";
import { Wrong, useWork } from "./ais-parts.tsx";
import { openAddress } from "./address.ts";
import { api } from "./api.ts";
import { loadLastProject } from "./capture-model.ts";
import { ConfidentialSwitch } from "./capture.tsx";
import { readDeviceItem, writeDeviceItem } from "./device-store.ts";
import { Sheet } from "./overlays.tsx";
import { fetchSpeech, getRecordings } from "./recordings-api.ts";
import * as M from "./recordings-model.ts";
import type { RecordFor } from "./record-start.ts";
import type { NewRecording, RecordingsView } from "./recordings-model.ts";
import { bringInRecording, canHearCalls, startRecorder, useRecorder } from "./recorder.ts";
import { Button, Field, SkeletonRows, cx, fieldBase, useDesk, useOnline } from "./ui.tsx";

const KEPT = { language: "agnti.recording.language", calls: "agnti.recording.calls" };
const select = cx(fieldBase, "h-tap border-border-control active:bg-surface-selected");

export function RecordSheet({ open, from, onClose }: { open: boolean; from: RecordFor | null; onClose: () => void }) {
  const online = useOnline(), desk = useDesk(), recorder = useRecorder();
  const [view, setView] = useState<RecordingsView | null>(null), [lost, setLost] = useState<string | null>(null);
  const [projects, setProjects] = useState<{ id: number; name: string }[]>([]);
  const [title, setTitle] = useState(""), [project, setProject] = useState<number | null>(null), [language, setLanguage] = useState("en");
  const [confidential, setConfidential] = useState(false), [calls, setCalls] = useState(false), [more, setMore] = useState(false);
  const { doing, wrong, run, setWrong } = useWork();
  const file = useRef<HTMLInputElement>(null), ids = { project: useId(), language: useId(), calls: useId() };
  const hearsCalls = canHearCalls();
  useEffect(() => {
    if (!open) return;
    let live = true;
    setTitle(from?.title ?? ""); setProject(from?.project?.id ?? null); setConfidential(false); setMore(false); setWrong(null); setLost(null);
    setCalls(hearsCalls && readDeviceItem(KEPT.calls) === "yes");
    void api.projects().then((r) => {
      if (!live) return;
      setProjects(r.projects.map((p) => ({ id: p.id, name: p.name })));
      const last = loadLastProject();
      if (from?.project === undefined && last !== null && r.projects.some((p) => p.id === last.id)) setProject(last.id);
    }).catch(() => { /* It can be put in a project afterwards. */ });
    void getRecordings().then((v) => { if (live) { setView(v); setLanguage(M.firstLanguage(v.speech, readDeviceItem(KEPT.language), navigator.language)); } })
      .catch((e: unknown) => { if (live) setLost(e instanceof Error ? e.message : "Try again."); });
    return () => { live = false; };
  }, [open]);

  const tongue = view === null ? undefined : M.languageOf(view.speech, language), busy = recorder.phase !== "idle";
  const why = !online ? "You are offline" : busy ? "Something is being recorded already" : tongue === undefined ? "Reading what AGNTI can listen to" : undefined;
  const asked = (): NewRecording => ({ title: title.trim(), projectId: project, confidential, language, writeUp: !confidential });
  const begin = (name: string, start: () => Promise<string>): void => {
    void run(name, async () => {
      writeDeviceItem(KEPT.language, language);
      if (hearsCalls) writeDeviceItem(KEPT.calls, calls ? "yes" : "no");
      const id = await start();
      if (tongue?.ready === false) void fetchSpeech(language).catch(() => { /* Its page says so, and offers it again. */ });
      onClose(); openAddress(`${M.RECORDINGS_PATH}/${id}`);
    });
  };
  return (
    <Sheet open={open} title={M.RECORD_MEETING} onClose={onClose} footer={
      <>
        {wrong !== null && <Wrong words={wrong} />}
        <Button wide icon={Mic} waiting={doing === "mic"} disabled={why !== undefined || doing !== null} why={why} onClick={() => begin("mic", () => startRecorder(asked(), calls))}>Start recording</Button>
        <Button wide look="quiet" waiting={doing === "file"} disabled={why !== undefined || doing !== null} why={why} onClick={() => file.current?.click()}>Bring in a recording</Button>
        <input ref={file} type="file" accept="audio/*,video/mp4,video/webm,.m4a,.mp3,.wav" aria-label="A recording from this device" className="hidden" onChange={(e) => {
          const f = e.target.files?.[0]; e.target.value = "";
          if (f !== undefined) begin("file", () => bringInRecording(f, asked()));
        }} />
      </>
    }>
      <div className="flex flex-col gap-6">
        {lost !== null ? <Wrong words={lost} /> : view === null && <SkeletonRows rows={2} label="Loading" />}
        <div className="flex flex-col">
          <label htmlFor={ids.project} className="mb-2 text-sm font-medium text-text">Project</label>
          <select id={ids.project} value={project ?? ""} onChange={(e) => setProject(e.target.value === "" ? null : Number(e.target.value))} className={select}>
            <option value="">No project</option>
            {from?.project && !projects.some((p) => p.id === from.project!.id) && <option value={from.project.id}>{from.project.name}</option>}
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        {hearsCalls && (
          <label htmlFor={ids.calls} className="flex min-h-tap cursor-pointer items-start gap-3 text-md text-text">
            <input id={ids.calls} type="checkbox" checked={calls} onChange={(e) => setCalls(e.target.checked)} className="mt-1 size-5 shrink-0 accent-accent" />
            <span className="min-w-0"><span className="block">Also the sound of this computer</span><span className="block text-sm text-text-secondary">For a call with headphones on. The browser asks what to share: choose the tab or the screen, and switch on its sound.</span></span>
          </label>
        )}
        {view !== null && (
          <div className="flex flex-col gap-3 border-t border-border pt-4 text-md text-text-secondary lg:text-sm">
            <p>{M.writerLine(view.writer, view.off, confidential)} {M.SOUND_LINE}</p>
            {tongue !== undefined && !tongue.ready && <p>{view.speech.fetching !== null ? "The listening program is being fetched." : `The first time, AGNTI also fetches ${view.speech.name}, an open program that listens on your own computer: ${tongue.size} MB from ${view.speech.site}.`}</p>}
            {!desk && <p>{M.PHONE_LINE}</p>}
            <p className="font-medium text-text">{M.ASK_THEM}</p>
          </div>
        )}
        {!more ? <div className="-ml-4"><Button look="quiet" onClick={() => setMore(true)}>Name, language and more</Button></div> : (
          <div className="flex flex-col gap-6">
            <Field label="Name" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} hint={confidential ? undefined : "Left empty, it is named after what was said."} />
            {view !== null && (
              <div className="flex flex-col">
                <label htmlFor={ids.language} className="mb-2 text-sm font-medium text-text">Language that is spoken</label>
                <select id={ids.language} value={language} onChange={(e) => setLanguage(e.target.value)} className={select}>{view.speech.languages.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
              </div>
            )}
            <ConfidentialSwitch checked={confidential} onChange={setConfidential} line="No AI is told what was said, not even the one on your computer." />
          </div>
        )}
      </div>
    </Sheet>
  );
}
