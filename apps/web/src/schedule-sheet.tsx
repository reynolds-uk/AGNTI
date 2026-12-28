// One schedule, opened in a sheet: what it does, its rule, its next start, then Pause or Resume and End schedule.
// Design: one quiet line per fact, one main action, and End schedule apart from it in the danger look.
import { CircleAlert } from "lucide-react";
import { Sheet } from "./overlays.tsx";
import { Button } from "./ui.tsx";
import { SCHEDULE_BUSY_WHY, scheduleSheet } from "./schedule-model.ts";
import type { ScheduleRow } from "./schedules-api.ts";

export function ScheduleSheet({ schedule, online, busy, actionError, lastRun, now, onClose, onTogglePause, onEnd }: {
  schedule: ScheduleRow | null;
  online: boolean;
  busy: string | null;
  actionError: string | null;
  lastRun?: string | null;
  now: Date;
  onClose: () => void;
  onTogglePause: (schedule: ScheduleRow) => void;
  onEnd: (schedule: ScheduleRow) => void;
}) {
  const state = schedule ? scheduleSheet(schedule, { online, now }) : null;
  const id = schedule?.id;
  const pauseWaiting = busy === `${id}-pause`;
  const endWaiting = busy === `${id}-end`;
  const pauseBlocked = busy !== null && !pauseWaiting;
  const endBlocked = busy !== null && !endWaiting;

  return (
    <Sheet open={schedule !== null} title={state?.title ?? ""} onClose={onClose}
      footer={schedule && state ? (
        <div className="flex w-full flex-col gap-3">
          {actionError && (
            <p role="alert" className="text-md flex items-center gap-1 text-danger">
              <CircleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
              <span className="min-w-0 break-words">{actionError}</span>
            </p>
          )}
          <Button wide waiting={pauseWaiting} disabled={state.disabled || pauseBlocked}
            why={state.why ?? (pauseBlocked ? SCHEDULE_BUSY_WHY : undefined)}
            onClick={() => onTogglePause(schedule)}>
            {state.actionLabel}
          </Button>
          <div className="border-t border-border pt-3">
            <Button look="danger-quiet" waiting={endWaiting} disabled={state.disabled || endBlocked}
              why={state.why ?? (endBlocked ? SCHEDULE_BUSY_WHY : undefined)}
              onClick={() => onEnd(schedule)}>
              {state.endLabel}
            </Button>
          </div>
        </div>
      ) : undefined}>
      {state && (
        <dl data-panel="schedule" className="flex flex-col gap-4">
          {state.lines.map((line) => (
            <div key={line.label} className="flex flex-col gap-1">
              <dt className="text-sm text-text-secondary">{line.label}</dt>
              <dd className="text-md whitespace-pre-line break-words text-text">{line.value}</dd>
            </div>
          ))}
          {lastRun && (
            <div className="flex flex-col gap-1">
              <dt className="text-sm text-text-secondary">Last run</dt>
              <dd className="text-md whitespace-pre-line break-words text-text">{lastRun}</dd>
            </div>
          )}
        </dl>
      )}
    </Sheet>
  );
}
