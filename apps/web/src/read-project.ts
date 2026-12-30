/** A project as AGNTI names it beside something else, or null. */
export function readProject(v: unknown): { id: number; name: string } | null {
  const p = v as { id?: unknown; name?: unknown } | null | undefined;
  return typeof p === "object" && p !== null && typeof p.id === "number" && Number.isSafeInteger(p.id) && p.id > 0 && typeof p.name === "string" && p.name.trim() !== "" ? { id: p.id, name: p.name } : null;
}
