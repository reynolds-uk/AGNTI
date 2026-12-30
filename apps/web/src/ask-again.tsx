// "Ask this again regularly", under an answer in Chat: the sheet that makes a standing job, filled in, and then the job itself.
import { useEffect, useState } from "react";
import { api } from "./api.ts";
import { FOUND_ON_WORK, HAD_LINE, SET_LINE, askAgain } from "./ask-again-model.ts";
import type { Again } from "./ask-again-model.ts";
import { EndDialog, NewSheet, OneSheet, useJobs } from "./standing.tsx";
import type { StandingForm, StandingView } from "./standing-model.ts";
import { sameWords } from "../../../packages/shared/src/same-words.ts";

const EMPTY: Partial<StandingForm> = {};

/** Shown for as long as `turnId` names an answer. */
export function AskAgainSheet({ chatId, turnId, onClose }: { chatId: string; turnId: number; onClose: () => void }) {
  const [again, setAgain] = useState<Again | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  /** How it came to be: it was there, the answer is its first, or it writes its own. */
  const [how, setHow] = useState<"had" | "set" | "begun">("begun");
  const [open, setOpen] = useState(false);
  const [ending, setEnding] = useState(false);
  const { view, setView, job, setChosen, busy, failed, act } = useJobs(open);
  const show = (v: StandingView, id: number, came: typeof how): void => { setView(v); setHow(came); setChosen(id); setOpen(true); };
  const read = (): void => {
    setLost(null);
    void api.standingFrom(chatId, turnId).then((got) => {
      const next = askAgain(got.from), { ask, web, projectId } = next.start;
      const there = got.view.jobs.find((j) => sameWords(j.ask, ask ?? "") && j.web === web && (j.project?.id ?? null) === projectId);
      if (there !== undefined) { show(got.view, there.id, "had"); return; }
      setAgain(next);
      setView(got.view);
    }).catch((e: unknown) => setLost(e instanceof Error && e.message !== "" ? e.message : "It could not be opened. Try again."));
  };
  useEffect(read, [chatId, turnId]);
  return (
    <>
      <NewSheet open={!open} start={again?.start ?? EMPTY} view={again === null ? null : view} again={again} lost={lost} onRead={read} onClose={onClose}
        onMade={(v) => { if (v.made === null) onClose(); else show(v, v.made, v.had ? "had" : v.jobs.find((j) => j.id === v.made)?.nextRunAt ? "set" : "begun"); }} />
      <OneSheet job={open ? job : null} now={new Date()} busy={busy} failed={failed} note={how === "had" ? HAD_LINE : how === "set" ? SET_LINE : null} foot={FOUND_ON_WORK} fresh={how === "set"} onClose={onClose}
        onDo={(what) => { setHow("begun"); void act(what); }} onEnd={() => setEnding(true)} onRead={onClose} onDone={how === "set" ? onClose : undefined} />
      <EndDialog open={ending && job !== null} onEnd={() => { setEnding(false); void act("end").then((done) => { if (done) onClose(); }); }} onCancel={() => setEnding(false)} />
    </>
  );
}
