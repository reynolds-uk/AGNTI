// What shows that this device records: a line on every page, and the clock and the sound on the recording's own page.
import { Mic, Pause, Play, Square } from "lucide-react";
import { carryOnRecorder, forgetProblem, openRecorder, pauseRecorder, stopRecorder, useRecorder } from "./recorder.ts";
import { LEVELS, recorderLine } from "./recorder-model.ts";
import { Button, IconButton, cx } from "./ui.tsx";
import { clockOf, lengthWords } from "../../../packages/shared/src/recording.ts";

/** On every page but its own, under the top bar. */
export function RecorderStrip({ here }: { here: string | null }) {
  const v = useRecorder(), line = recorderLine(v, lengthWords);
  if (v.phase === "idle") return v.problem === null ? null : (
    <div role="alert" className="flex items-center gap-2 bg-surface-selected py-1 pl-gutter pr-3 lg:pr-gutter"><p className="min-w-0 flex-1 break-words text-sm text-text">{v.problem}</p><Button look="quiet" onClick={forgetProblem}>All right</Button></div>
  );
  if (here !== null && here === v.id) return null;
  const words = v.file !== null ? `Bringing in a recording, ${Math.floor(v.file * 100)}%` : v.phase === "starting" ? "Starting to record" : v.phase === "ending" ? "Finishing the recording" : v.phase === "paused" ? "Recording is paused" : v.phase === "lost" ? "Recording stopped" : "Recording";
  return (
    <div className="flex items-center gap-1 bg-surface-selected py-1 pl-gutter pr-3 lg:pr-gutter">
      <button type="button" onClick={openRecorder} className="flex min-h-tap min-w-0 flex-1 items-center gap-3 rounded-control text-left transition-colors duration-fast ease-out">
        <Mic aria-hidden className={cx("size-5 shrink-0", v.phase === "on" ? "pulse text-danger" : "text-text-tertiary")} strokeWidth={2} />
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-md font-medium text-text">{words}{v.file === null && v.phase !== "starting" && <span className="font-mono font-normal tabular"> {clockOf(v.seconds)}</span>}</span>
          {line !== null && <span role={line.bad ? "alert" : "status"} className={cx("line-clamp-2 break-words text-sm", line.bad ? "text-danger" : "text-text-secondary")}>{line.words}</span>}
        </span>
      </button>
      {(v.phase === "on" || v.phase === "paused" || v.phase === "lost") && <IconButton icon={Square} label="Finish the recording" onClick={() => { void stopRecorder(); }} />}
    </div>
  );
}

/** How much of something is there, as a line that fills. */
export function HowFar({ done }: { done: number }) {
  return <svg aria-hidden viewBox="0 0 100 1" preserveAspectRatio="none" className="h-1 w-full rounded-pill bg-surface-selected text-text"><rect width={Math.max(1, Math.min(100, done * 100))} height={1} fill="currentColor" /></svg>;
}

const TALL = 72;
/** The last moments of it, so that it is seen to hear. */
function Sound({ levels, on }: { levels: readonly number[]; on: boolean }) {
  const all = [...Array.from({ length: Math.max(0, LEVELS - levels.length) }, () => 0), ...levels].slice(-LEVELS);
  return (
    <svg aria-hidden viewBox={`0 0 ${LEVELS * 4} ${TALL}`} preserveAspectRatio="none" className={cx("h-18 w-full", on ? "text-text" : "text-text-disabled")}>
      {all.map((l, i) => { const h = Math.max(2, l * TALL); return <rect key={i} x={i * 4 + 1} y={(TALL - h) / 2} width={2} height={h} fill="currentColor" />; })}
    </svg>
  );
}

/** At the top of the page of what this device records. */
export function RecorderPanel() {
  const v = useRecorder(), line = recorderLine(v, lengthWords);
  const ending = v.phase === "ending" || v.phase === "starting";
  return (
    <section aria-label="Recording" className="flex max-w-reading flex-col gap-4">
      {v.file !== null ? (
        <div className="flex flex-col gap-2">
          <p role="status" className="text-lg text-text">Bringing it in, {Math.floor(v.file * 100)}%</p>
          <HowFar done={v.file} />
          <p className="text-sm text-text-secondary">Keep this page open until it is in.</p>
        </div>
      ) : (
        <>
          <p className="statement font-mono tabular text-text" aria-label={`${lengthWords(v.seconds)} recorded`}>{clockOf(v.seconds)}</p>
          <Sound levels={v.levels} on={v.phase === "on"} />
        </>
      )}
      {line !== null && <p role={line.bad ? "alert" : "status"} className={cx("break-words text-md", line.bad ? "text-danger" : "text-text-secondary")}>{line.words}</p>}
      {v.file === null && (
        <div className="flex flex-wrap items-center gap-2">
          <Button look="primary" icon={Square} waiting={ending} onClick={() => { void stopRecorder(); }}>Finish</Button>
          {v.phase === "on" && <Button look="secondary" icon={Pause} onClick={pauseRecorder}>Pause</Button>}
          {(v.phase === "paused" || v.phase === "lost") && <Button look="secondary" icon={Play} onClick={() => { void carryOnRecorder(); }}>Carry on</Button>}
        </div>
      )}
    </section>
  );
}
