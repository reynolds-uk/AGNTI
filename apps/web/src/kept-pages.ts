// What a page showed last, kept in memory while the app is open. Opened again, the page is there at once and is read again behind it.
// Nothing of it is written to the device, and all of it goes when the owner signs out.
import { onSignedOut } from "./signed-out.ts";

const kept = new Map<string, unknown>();
onSignedOut(() => kept.clear());

export function keptPage<T>(name: string): T | null { return (kept.get(name) as T | undefined) ?? null; }
export function keepPage(name: string, what: unknown): void { if (what === null || what === undefined) kept.delete(name); else kept.set(name, what); }
export function forgetPages(): void { kept.clear(); }
