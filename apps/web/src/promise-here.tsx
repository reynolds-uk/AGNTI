// A promise opened by itself, from a project, a search or a source: it can be marked done or given another day here as on Today.
import { PROMISE_DONE_LABEL, PROMISE_LATER_LABEL, PROMISE_OFFLINE_WHY, PROMISE_SET_DAY_LABEL, PROMISE_SET_DAY_TITLE, calendarDayKey, promiseHereWords } from "./promise-actions-model.ts";
import { LaterSheet } from "./screens/today-sheets.tsx";
import { PromiseNoticeBar, usePromiseActions } from "./screens/Today-parts.tsx";
import type { TodayLine } from "./today-model.ts";
import { Button } from "./ui.tsx";

export function PromiseHere({ id, text, state, canAct, now, onChanged }: {
  id: number; text: string; state: { done: boolean; due: string | null }; canAct: boolean; now: Date;
  /** Something was changed, so the promise is read again. */
  onChanged: () => void;
}) {
  const line: TodayLine = { key: `promise-${id}`, rank: 0, group: "due", title: text, words: text, go: "work", promiseId: id };
  const p = usePromiseActions({ canAct, commitments: [{ id, text, due: state.due ?? undefined }], now, load: onChanged, refreshActionParts: onChanged });
  const done = state.done || p.hiddenPromises.has(id);
  const due = p.dueOverrides[id] ?? state.due;
  const busy = p.promiseBusy === id;
  return (
    <div className="flex flex-col gap-3">
      <PromiseNoticeBar promiseNotice={p.promiseNotice} promiseUndoBusy={p.promiseUndoBusy} canAct={canAct} undoPromise={p.undoPromise} />
      <p className="text-md text-text-secondary">{promiseHereWords(done, due, now)}</p>
      {!done && (
        <div className="flex flex-wrap gap-2">
          <Button waiting={busy} disabled={!canAct} why={canAct ? undefined : PROMISE_OFFLINE_WHY} onClick={() => void p.markDone(line)}>{PROMISE_DONE_LABEL}</Button>
          <Button look="secondary" disabled={!canAct || busy} why={canAct ? undefined : PROMISE_OFFLINE_WHY} onClick={() => p.openLater(line)}>{due === null ? PROMISE_SET_DAY_LABEL : PROMISE_LATER_LABEL}</Button>
        </div>
      )}
      <LaterSheet line={p.laterLine} canAct={canAct} laterBusy={p.laterBusy} chosenDay={p.chosenDay} todayKey={calendarDayKey(now)} error={p.laterError} title={due === null ? PROMISE_SET_DAY_TITLE : undefined}
        onClose={() => p.setLaterLine(null)} onChosenDay={(v) => { p.setChosenDay(v); p.setLaterError(null); }} onMove={(c) => void p.moveLater(c)} />
    </div>
  );
}
