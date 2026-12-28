// The steps taken by a job: newest first, with UK times.
import { ListChecks } from "lucide-react";
import { Button, Empty, SectionHeader } from "./ui.tsx";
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
      <SectionHeader title="Steps" count={steps.length} />
      {state.kind === "empty" ? (
        <Empty icon={ListChecks} title={state.title}
          action={onCheckAgain ? (
            <Button look="secondary" onClick={onCheckAgain} disabled={!!checkAgainWhy} why={checkAgainWhy}>
              {state.action}
            </Button>
          ) : undefined}>
          {state.body}
        </Empty>
      ) : (
        <ol className="flex flex-col gap-2">
          {state.lines.map((item) => (
            <li key={item.key} className="flex items-baseline gap-3 text-md">
              {item.time !== "" && (
                <span className="shrink-0 font-mono tabular text-sm text-text-secondary">{item.time}</span>
              )}
              <span className={item.key === "earlier" ? "min-w-0 text-text-secondary" : "min-w-0 text-text"}>
                {item.line}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
