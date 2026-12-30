// The project a mail or an event belongs to: the one it names. Of two that are named nobody knows which is meant, so then it is none.
import type { RecordStore } from "../record/record.ts";
import { projectsNamed } from "./whole-picture.ts";

export function projectOf(store: RecordStore, text: string): { id: number; name: string } | null {
  const projects = store.listProjectSummaries(), [id, ...more] = projectsNamed(projects, text), project = projects.find((p) => p.id === id);
  return project === undefined || more.length > 0 ? null : { id: project.id, name: project.name };
}
