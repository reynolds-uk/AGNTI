// The owner's projects on the code host that AGNTI does not know yet, and which of the projects here each may belong to. Pure functions.
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export interface There { repo: string; private: boolean; at: string | null }
export const THERE_TITLE = "Yours, not here yet";
export const THERE_HINT = "Tick the ones that AGNTI may work on.";
export const THERE_NEW = "A new project";
export const THERE_MOST = 8;
export const thereAdd = (n: number): string => (n === 1 ? "Add 1 project" : `Add ${n} projects`);
export const thereMore = (n: number): string => (n === 1 ? "Show 1 more" : `Show ${n} more`);
export const thereAdded = (n: number): string => (n === 0 ? "" : n === 1 ? "One project was added." : `${n} projects were added.`);

export function parseThere(v: unknown): There[] | null {
  if (!isObj(v) || !Array.isArray(v.there)) return null;
  return v.there.flatMap((r) => (isObj(r) && typeof r.repo === "string" && r.repo.includes("/") ? [{ repo: r.repo, private: r.private !== false, at: typeof r.at === "string" ? r.at : null }] : []));
}
export const nameOfRepo = (repo: string): string => repo.split("/").at(-1)!;

const plain = (name: string): string => name.toLowerCase().replace(/\.(?:com|co\.uk|org|net|io|ai|dev|app|vc|sh|uk)$/, "").replace(/[^a-z0-9]/g, "");
/** Whether two names are the same but for one letter that is missing or too many inside them. At the end it may be all that tells two clients apart. */
function near(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) !== 1) return false;
  let i = 0, j = 0;
  while (i < a.length && a[i] === b[i]) i++;
  while (j < Math.min(a.length, b.length) - i && a.at(-1 - j) === b.at(-1 - j)) j++;
  return i > 0 && j > 0 && Math.max(a.length, b.length) - i - j <= 1;
}
/** The project here that the code most likely belongs to: one of the same name, or all but one letter of a long one. It is only offered: the owner sees it and can choose another. */
export function belongsTo(repo: string, projects: readonly { id: number; name: string }[]): number | null {
  const name = plain(nameOfRepo(repo));
  if (name === "") return null;
  const same = projects.filter((p) => plain(p.name) === name);
  const found = same.length > 0 ? same : name.length < 6 ? [] : projects.filter((p) => plain(p.name).length >= 6 && near(plain(p.name), name));
  return found.length === 1 ? found[0]!.id : null;
}
/** Two that would go to the same project: the second would take the place of the first. */
export function twice(picked: readonly { repo: string; into: number | null }[]): string | null {
  const seen = new Set<number>();
  for (const p of picked) { if (p.into === null) continue; if (seen.has(p.into)) return "Two of these go to the same project. A project has one place for its code, so choose another for one of them."; seen.add(p.into); }
  return null;
}
