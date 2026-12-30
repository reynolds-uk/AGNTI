// The block at the foot of System's Status page: one press gives everything as one file.
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Download } from "lucide-react";
import { api } from "./api.ts";
import { ConfidentialSwitch } from "./capture.tsx";
import { useCopyButton } from "./copy.ts";
import * as M from "./record-out-model.ts";
import type { RecordOutStep, TakenOut } from "./record-out-model.ts";
import { saveFile } from "./record-out-save.ts";
import { Button, SectionHeader } from "./ui.tsx";

function CommandCopy() {
  const { label, announcement, copy } = useCopyButton();
  return (
    <>
      <Button look="quiet" onClick={() => void copy(M.RECORD_OUT_COMMAND)}>{label}</Button>
      <span role="status" className="sr-only">{announcement}</span>
    </>
  );
}

export function RecordOutBlock() {
  const [closed, setClosed] = useState(false);
  const [step, setStep] = useState<RecordOutStep>({ is: "rest" });
  const running = useRef<AbortController | null>(null);
  // Left behind with the page: nobody wants a file to turn up later, on another screen.
  useEffect(() => () => running.current?.abort(), []);

  const save = async (out: TakenOut) => {
    const how = await saveFile(out.file, out.name);
    setStep(how === "press" || how === "closed" ? { is: "ready", out, closed: how === "closed" } : { is: "done", out, shared: how === "shared" });
  };
  const start = async () => {
    const mine = new AbortController();
    running.current = mine;
    setStep({ is: "making" });
    try {
      const out = await api.takeOut(closed, mine.signal, (got, all) => { if (!mine.signal.aborted) setStep({ is: "coming", got, all }); });
      if (!mine.signal.aborted) await save(out);
    } catch (e) {
      if (!mine.signal.aborted) setStep({ is: "failed", words: e instanceof Error ? e.message : M.RECORD_OUT_FAILED });
    }
  };
  const stop = () => {
    running.current?.abort();
    setStep({ is: "rest" });
  };

  const busy = step.is === "making" || step.is === "coming";
  const line = M.recordOutLine(step);
  return (
    <section className="flex min-w-0 flex-col">
      <SectionHeader title={M.RECORD_OUT_TITLE} />
      <div className="flex min-w-0 flex-col gap-4">
        <p className="break-words text-md text-text-secondary">{M.RECORD_OUT_LEAD}</p>
        <dl className="flex flex-col gap-2 text-sm text-text-secondary">
          <div><dt className="inline font-medium text-text">In it: </dt><dd className="inline break-words">{M.RECORD_OUT_IN}</dd></div>
          <div><dt className="inline font-medium text-text">Not in it: </dt><dd className="inline break-words">{M.RECORD_OUT_NOT_IN}</dd></div>
        </dl>
        <div className="lg:max-w-md">
          <ConfidentialSwitch checked={closed} disabled={busy} line={closed ? M.RECORD_OUT_CLOSED_ON : M.RECORD_OUT_CLOSED_OFF}
            onChange={(next) => { setClosed(next); setStep({ is: "rest" }); }} />
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {step.is === "ready"
              ? <Button icon={Download} onClick={() => void save(step.out)}>{M.RECORD_OUT_SAVE_LABEL}</Button>
              : <Button icon={Download} waiting={busy} onClick={() => void start()}>{M.RECORD_OUT_LABEL}</Button>}
            {busy && <Button look="quiet" onClick={stop}>{M.RECORD_OUT_STOP_LABEL}</Button>}
          </div>
          {step.is === "failed"
            ? <p role="alert" className="break-words text-md text-danger">{line}</p>
            : <p role="status" className="break-words text-md text-text empty:hidden">{line}</p>}
        </div>
        <details className="min-w-0 border-t border-border">
          <summary className="flex min-h-tap cursor-pointer list-none items-center justify-between gap-3 rounded-control py-2 text-md text-text transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2">
            {M.RECORD_OUT_COMMAND_TITLE}
            <ChevronDown aria-hidden className="size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />
          </summary>
          <div className="flex min-w-0 flex-col gap-2 pb-2">
            <p className="break-words text-sm text-text-secondary">{M.RECORD_OUT_COMMAND_LEAD}</p>
            <div className="flex min-w-0 items-center gap-2 rounded-card bg-field py-2 pl-4 pr-2">
              <code className="min-w-0 flex-1 break-all font-mono text-sm text-text">{M.RECORD_OUT_COMMAND}</code>
              <CommandCopy />
            </div>
            <p className="break-words text-sm text-text-secondary">{M.RECORD_OUT_CONFIDENTIAL}</p>
          </div>
        </details>
        <a href={M.RECORD_OUT_DOCS_HREF} target="_blank" rel="noreferrer"
          className="inline-flex min-h-tap items-center self-start text-sm font-medium text-link underline underline-offset-2 transition-colors duration-fast ease-out hover:text-text active:text-text-secondary focus-visible:-outline-offset-2">
          {M.RECORD_OUT_DOCS_LABEL}
        </a>
      </div>
    </section>
  );
}
