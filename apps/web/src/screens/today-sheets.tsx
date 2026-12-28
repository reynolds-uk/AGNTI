// Today's three sheets: the activity list, a promise's actions and Later.
import { Sheet } from "../overlays.tsx";
import { Button, Field, ListGroup } from "../ui.tsx";
import { ACTIVITY_GROUP_TITLE, activityRows } from "../activity-model.ts";
import {
  PROMISE_ACTIONS_TITLE,
  PROMISE_DAY_REQUIRED,
  PROMISE_LATER_CHOICES,
  PROMISE_LATER_LABEL,
  PROMISE_LATER_TITLE,
  PROMISE_MOVE_LABEL,
  PROMISE_OFFLINE_WHY,
  PROMISE_OPEN_LABEL,
  PROMISE_WORKING_WHY,
  promiseLaterLabel,
} from "../promise-actions-model.ts";
import type { PromiseLaterChoice } from "../promise-actions-model.ts";
import type { ActivityEvent } from "../today-api.ts";
import type { TodayLine } from "../today-model.ts";
import { ActivityRowView } from "./today-rows.tsx";

export function ActivitySheet({ open, onClose, activity, fresh, onOpen }: {
  open: boolean;
  onClose: () => void;
  activity: ActivityEvent[];
  fresh: ReadonlySet<string>;
  onOpen: (path: string) => void;
}) {
  return (
    <Sheet open={open} title={ACTIVITY_GROUP_TITLE} onClose={onClose}>
      <ListGroup label={ACTIVITY_GROUP_TITLE}>
        {activityRows(activity).map((row) => (
          <ActivityRowView key={row.key} row={row}
            isNew={fresh.has(`activity:${row.key}`)}
            onOpen={row.opens === null ? undefined : () => { onClose(); onOpen(row.opens as string); }} />
        ))}
      </ListGroup>
    </Sheet>
  );
}

export function PromiseActionsSheet({ line, canAct, laterBusy, onClose, onOpenItem, onLater }: {
  line: TodayLine | null;
  canAct: boolean;
  laterBusy: boolean;
  onClose: () => void;
  onOpenItem: (id: number) => void;
  onLater: (line: TodayLine) => void;
}) {
  return (
    <Sheet open={line !== null} title={PROMISE_ACTIONS_TITLE} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-sm break-words text-text-secondary">{line?.title ?? ""}</p>
        <div className="flex flex-col gap-2">
          {line?.promiseId !== undefined && (
            <Button look="secondary" wide onClick={() => {
              const current = line;
              onClose();
              if (current?.promiseId !== undefined) onOpenItem(current.promiseId);
            }}>
              {PROMISE_OPEN_LABEL}
            </Button>
          )}
          <Button look="secondary" wide
            label={line === null ? undefined : promiseLaterLabel(line.title)}
            disabled={!canAct || laterBusy}
            why={!canAct ? PROMISE_OFFLINE_WHY : laterBusy ? PROMISE_WORKING_WHY : undefined}
            onClick={() => {
              const current = line;
              if (current === null) return;
              onClose();
              onLater(current);
            }}>
            {PROMISE_LATER_LABEL}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

export function LaterSheet({ line, canAct, laterBusy, chosenDay, todayKey, error, onClose, onChosenDay, onMove }: {
  line: TodayLine | null;
  canAct: boolean;
  laterBusy: boolean;
  chosenDay: string;
  todayKey: string;
  error: string | null;
  onClose: () => void;
  onChosenDay: (value: string) => void;
  onMove: (choice: PromiseLaterChoice) => void;
}) {
  return (
    <Sheet open={line !== null} title={PROMISE_LATER_TITLE} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-sm break-words text-text-secondary">{line?.title ?? ""}</p>
        <div className="flex flex-col gap-2">
          {PROMISE_LATER_CHOICES.filter((choice) => choice.value !== "chosen").map((choice) => (
            <Button key={choice.value} look="secondary" wide
              disabled={!canAct || laterBusy}
              why={!canAct ? PROMISE_OFFLINE_WHY : laterBusy ? PROMISE_WORKING_WHY : undefined}
              onClick={() => { onMove(choice.value); }}>
              {choice.label}
            </Button>
          ))}
        </div>
        <form className="flex flex-col gap-3"
          onSubmit={(event) => { event.preventDefault(); onMove("chosen"); }}>
          <Field label={PROMISE_LATER_CHOICES[2].label} type="date" min={todayKey}
            value={chosenDay} onChange={(event) => { onChosenDay(event.target.value); }} />
          <Button type="submit" wide waiting={laterBusy}
            disabled={!canAct || laterBusy || chosenDay.trim() === ""}
            why={!canAct
              ? PROMISE_OFFLINE_WHY
              : laterBusy
                ? PROMISE_WORKING_WHY
                : chosenDay.trim() === ""
                  ? PROMISE_DAY_REQUIRED
                  : undefined}>
            {PROMISE_MOVE_LABEL}
          </Button>
        </form>
        {error !== null && <p role="alert" className="text-sm break-words text-danger">{error}</p>}
      </div>
    </Sheet>
  );
}
