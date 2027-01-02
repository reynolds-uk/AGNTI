// Where every project stands, on Today: one line for each, with what is stuck and what comes next first. All of it is on Projects.
import { useEffect, useState } from "react";
import { STANDS_ON_TODAY, STANDS_TITLE, standsToday } from "./across-model.ts";
import type { AcrossView } from "./across-model.ts";
import { api } from "./api.ts";
import { openAddress } from "./address.ts";
import { Button, ListGroup, SectionHeader } from "./ui.tsx";

export interface Stands { names: { id: number; name: string }[]; view: AcrossView }

/** Read beside the rest of Today, which never waits for it. */
export function useStands(refreshKey: number, online: boolean): Stands | null {
  const [stands, setStands] = useState<Stands | null>(null);
  useEffect(() => {
    if (!online) return;
    let live = true;
    void Promise.all([api.projects(), api.across()]).then(([p, view]) => { if (live) setStands({ names: p.projects.map(({ id, name }) => ({ id, name })), view }); }).catch(() => { /* Today does without them. */ });
    return () => { live = false; };
  }, [refreshKey, online]);
  return stands;
}

export function StandsOnToday({ stands }: { stands: Stands | null }) {
  const all = stands === null ? [] : standsToday(stands.names, stands.view);
  if (all.length === 0) return null;
  return (
    <section aria-label={STANDS_TITLE} className="stands min-w-0">
      <SectionHeader title={STANDS_TITLE} />
      <ListGroup label={STANDS_TITLE}>
        {all.slice(0, STANDS_ON_TODAY).map((p) => (
          <li key={p.id} className="list-row">
            <button type="button" onClick={() => openAddress(`/projects/${p.id}`)}
              className="stand-today min-h-tap w-full px-4 py-3 text-left transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2">
              <span className="min-w-0 break-words text-md font-semibold text-text">{p.name}</span>
              <span className="flex min-w-0 flex-col items-start gap-1 text-md">
                {p.need !== "" && <span className="marked-line font-medium">{p.need}</span>}
                {p.line !== null && (
                  <span className="line-clamp-2 break-words text-text-secondary"><span className={p.line.word === "Stuck" ? "font-medium text-text" : "font-medium"}>{p.line.word}: </span>{p.line.text}</span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ListGroup>
      <div className="-ml-5 mt-1 lg:-ml-4"><Button look="quiet" onClick={() => openAddress("/projects")}>See all projects</Button></div>
    </section>
  );
}
