// The steps taken by a job: newest first, with UK times.
import { ListChecks } from "lucide-react";
import { Button, ListGroup, ListRow, SectionHeader } from "./ui.tsx";
import { stepsSurface } from "./job-steps-model.ts";
import type { Step } from "./job-steps-model.ts";

export function JobSteps({ steps, now, onCheckAgain, checkAgainWhy }: {
  steps: Step[];
  now: Date;
  onCheckAgain?: () => void;
  checkAgainWhy?: string;
}) {
  const state = stepsSurface({ steps, now });
  return (
    <section aria-label="Steps">
      <SectionHeader title="Steps" count={state.kind === "empty" ? 0 : state.count} />
      {state.kind === "empty" ? (
        <ListGroup label="Steps">
          <ListRow
            title={<span className="line-clamp-2 whitespace-normal break-words">{state.title}</span>}
            line={<span className="break-words">{state.body}</span>}
            leading={<ListChecks aria-hidden className="size-4" strokeWidth={1.75} />}
            trailing={onCheckAgain ? (
              <Button look="quiet" onClick={onCheckAgain} disabled={!!checkAgainWhy} why={checkAgainWhy}>
                {state.action}
              </Button>
            ) : undefined} />
        </ListGroup>
      ) : (
        <ol className="flex flex-col gap-2">
          {state.lines.map((item) => (
            <li key={item.key} className="flex items-baseline gap-3 text-md">
              {item.time !== "" && (
                <span className="shrink-0 font-mono tabular text-sm text-text-secondary">{item.time}</span>
              )}
              <span className={item.key === "earlier" ? "min-w-0 break-words text-text-secondary" : "min-w-0 break-words text-text"}>
                {item.line}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
