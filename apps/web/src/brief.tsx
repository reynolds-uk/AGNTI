// The brief card: the greeting, the headline and the lines for each section.
import { briefView } from "./brief-model.ts";
import type { Brief } from "./brief-model.ts";
import { Card, ErrorState, SectionHeader, SkeletonRows, useShowSkeleton } from "./ui.tsx";

export function BriefCard({ brief, now, loading, error, onRetry }: {
  brief: Brief | null;
  now: Date;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  const showSkeleton = useShowSkeleton(loading);
  if (showSkeleton) return <SkeletonRows label="Loading the brief" />;
  if (error) return <ErrorState title="The brief did not load" reason={error} onRetry={onRetry} />;
  if (!brief) return null;
  const view = briefView(brief, now);
  return (
    <Card label="The brief">
      <p className="text-sm text-text-secondary">{view.title}</p>
      <h2 className="text-xl mt-1 mb-4">{view.headline}</h2>
      <div className="flex flex-col gap-6">
        {view.sections.map((section, i) => (
          <section key={i} className="flex flex-col">
            <SectionHeader title={section.title} count={section.lines.length} />
            <ul className="flex flex-col gap-1">
              {section.lines.map((line, j) => (
                <li key={j} className="text-md text-text">{line}</li>
              ))}
            </ul>
            {section.more > 0 && (
              <p className="text-sm mt-2 text-text-tertiary">and {section.more} more</p>
            )}
          </section>
        ))}
      </div>
      {view.stale && <p className="text-sm mt-4 text-text-tertiary">Written over 12 hours ago</p>}
    </Card>
  );
}
