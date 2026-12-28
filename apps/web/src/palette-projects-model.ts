// The projects the command palette can find by name. No React here, so the rules can be tested on their own.
import { api } from "./api.ts";
import { lifeWords } from "./projects-model.ts";
import type { PaletteCommand } from "./palette-model.ts";

const QUERY_MAX = 200;

export const PALETTE_PROJECT_MAX = 8;

export interface PaletteProject {
  id: number;
  name: string;
  life: "work" | "personal";
}

export interface PaletteProjectsLoader {
  load: () => Promise<readonly PaletteProject[]>;
}

function normalizeQuery(query: unknown): string {
  if (typeof query !== "string") return "";
  const text = query.trim().replace(/\s+/g, " ");
  return Array.from(text).slice(0, QUERY_MAX).join("");
}

function wordsOf(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

export function usableProject(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const project = value as { id?: unknown; name?: unknown };
  if (typeof project.id !== "number" || !Number.isFinite(project.id) || project.id < 1) return false;
  if (typeof project.name !== "string" || project.name.trim() === "") return false;
  return true;
}

export function listedProjects(projects?: readonly PaletteProject[] | null): PaletteProject[] {
  if (!Array.isArray(projects)) return [];
  const out: PaletteProject[] = [];
  const seen = new Set<number>();
  for (const project of projects) {
    if (!usableProject(project)) continue;
    const id = Math.trunc(project.id);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name: project.name,
      life: project.life === "personal" ? "personal" : "work",
    });
    if (out.length >= PALETTE_PROJECT_MAX) break;
  }
  return out;
}

/** Projects whose name holds the typed text, without regard to capitals, at most eight. */
export function filterPaletteProjects<T extends PaletteProject>(
  projects: readonly T[] | null | undefined,
  query: string,
): T[] {
  if (!Array.isArray(projects)) return [];
  const normalized = normalizeQuery(query);
  if (normalized === "") return [];
  const needle = normalized.toLowerCase();
  const tokens = [...new Set(wordsOf(normalized))];
  const matches: T[] = [];
  const seen = new Set<number>();
  for (const project of projects) {
    if (!usableProject(project)) continue;
    if (seen.has(project.id)) continue;
    const plain = project.name.trim().replace(/\s+/g, " ");
    const haystack = plain.toLowerCase();
    const words = wordsOf(plain).join(" ");
    const matched = haystack.includes(needle)
      || (tokens.length > 0 && tokens.every((token) => words.includes(token)));
    if (!matched) continue;
    seen.add(project.id);
    matches.push(project);
    if (matches.length >= PALETTE_PROJECT_MAX) break;
  }
  return matches;
}

/** One command for each matching project: its name as written and whether it is Work or Personal. */
export function paletteProjectCommands(
  projects?: readonly PaletteProject[] | null,
  query?: string,
): PaletteCommand[] {
  const chosen = query === undefined
    ? listedProjects(projects)
    : filterPaletteProjects(projects, query);
  return chosen.map((project) => ({
    id: `project-${project.id}`,
    label: `Project: ${project.name}`,
    detail: lifeWords(project.life),
    keywords: [
      project.name, "project", "open project", "go to project", "projects",
    ],
    action: { type: "project", id: project.id },
  }));
}

export function projectsFromReply(reply: unknown): PaletteProject[] {
  if (typeof reply !== "object" || reply === null || Array.isArray(reply)) return [];
  const list = (reply as { projects?: unknown }).projects;
  if (!Array.isArray(list)) return [];
  return listedProjects(list as readonly PaletteProject[]);
}

/** One loader asks for the projects once, keeps them while the app is open and never reports an error. */
export function paletteProjectsLoader(
  read: () => Promise<unknown> = () => api.projects(),
): PaletteProjectsLoader {
  let outcome: readonly PaletteProject[] | null = null;
  let inFlight: Promise<readonly PaletteProject[]> | null = null;
  const empty: readonly PaletteProject[] = [];
  const load = (): Promise<readonly PaletteProject[]> => {
    if (outcome !== null) return Promise.resolve(outcome);
    if (inFlight !== null) return inFlight;
    inFlight = Promise.resolve()
      .then(read)
      .then((reply) => {
        outcome = projectsFromReply(reply);
        return outcome;
      })
      .catch(() => {
        outcome = empty;
        return empty;
      })
      .finally(() => {
        inFlight = null;
      });
    return inFlight;
  };
  return { load };
}
