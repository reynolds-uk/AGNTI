// The steps taken by a job: newest first, with UK times.
import { SectionHeader } from "./ui.tsx";
import { stepLines } from "./job-steps-model.ts";

export function JobSteps({ steps, now }: {
  steps: { at: string; line: string }[];
  now: Date;
}) {
  const lines = stepLines(steps, now);
  return (
    <section aria-label="Steps">
      <SectionHeader title="Steps" count={steps.length} />
      {steps.length === 0 ? (
        <p className="text-sm text-text-secondary">No steps yet.</p>
      ) : (
        <ol className="flex flex-col gap-2">
          {lines.map((item) => (
            <li key={item.key} className="flex items-baseline gap-3 text-md">
              <span className="shrink-0 font-mono tabular text-sm text-text-secondary">{item.time}</span>
              <span className="min-w-0 text-text">{item.line}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
