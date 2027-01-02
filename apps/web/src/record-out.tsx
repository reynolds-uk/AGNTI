// One press gives everything as one file.
import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { api } from "./api.ts";
import * as M from "./record-out-model.ts";
import type { RecordOutStep, TakenOut } from "./record-out-model.ts";
import { saveFile } from "./record-out-save.ts";
import { Button, SectionHeader, Switch } from "./ui.tsx";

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
      <div className="flex min-w-0 max-w-reading flex-col gap-4">
        <p className="break-words text-md text-text-secondary">{M.RECORD_OUT_LEAD}</p>
        <div className="list-group"><Switch title="With the confidential notes" line={closed ? M.RECORD_OUT_CLOSED_ON : M.RECORD_OUT_CLOSED_OFF} on={closed}
          onChange={(next) => { if (!busy) { setClosed(next); setStep({ is: "rest" }); } }} /></div>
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
        <a href={M.RECORD_OUT_DOCS_HREF} target="_blank" rel="noreferrer"
          className="inline-flex min-h-tap items-center self-start text-sm font-medium text-link underline underline-offset-2 transition-colors duration-fast ease-out hover:text-text active:text-text-secondary focus-visible:-outline-offset-2">
          {M.RECORD_OUT_DOCS_LABEL}
        </a>
      </div>
    </section>
  );
}
