import { isKind, withoutNull } from "../record/record.ts";
import type { Kind } from "../record/record.ts";

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

const graphemes = new Intl.Segmenter("en", { granularity: "grapheme" });

/** Counts the characters a person sees, so a skin-tone emoji, flag or accent counts once. */
function characterCount(text: string): number {
  let count = 0;
  for (const _ of graphemes.segment(text)) count += 1;
  return count;
}

/** True when the value is text with at least one character other than spaces. */
export function hasWords(v: unknown): v is string {
  return typeof v === "string" && withoutNull(v).trim().length > 0;
}

// The projects table refuses a name of more than 200 code points. One character a person sees can be
// several of them (a family emoji is seven), so a name can be short to read and too long to keep.
const MAX_NAME_CODE_POINTS = 200;

export function projectName(v: unknown): Checked<string> {
  const error = 'Name must be 1 to 80 characters';
  if (typeof v !== 'string') return { ok: false, error };
  const trimmed = withoutNull(v).trim();
  const length = characterCount(trimmed);
  if (length < 1 || length > 80) return { ok: false, error };
  if (Array.from(trimmed).length > MAX_NAME_CODE_POINTS) return { ok: false, error };
  return { ok: true, value: trimmed };
}

export function recordText(v: unknown): Checked<string> {
  const error = 'Text must be 1 to 20,000 characters';
  if (typeof v !== 'string') return { ok: false, error };
  const trimmed = withoutNull(v).trim();
  if (trimmed === "") return { ok: false, error };
  // Counted as the records table counts: a family emoji is seven.
  if (Array.from(trimmed).length > 20000) {
    return { ok: false, error: characterCount(trimmed) > 20000 ? error : `${error}. Some, such as emoji, count as several.` };
  }
  return { ok: true, value: trimmed };
}

export function searchQuery(v: string | null): Checked<string> {
  const error = 'Search must be 200 characters or fewer';
  if (v === null) return { ok: true, value: '' };
  if (typeof v !== 'string') return { ok: false, error };
  if (characterCount(v) > 200) return { ok: false, error };
  return { ok: true, value: v };
}

export function contextWords(v: string | null): Checked<number> {
  const error = 'words must be a whole number from 50 to 2000';
  if (v === null) return { ok: true, value: 600 };
  if (typeof v !== 'string' || !/^\d+$/.test(v)) return { ok: false, error };
  const n = Number(v);
  if (n < 50 || n > 2000) return { ok: false, error };
  return { ok: true, value: n };
}

/** How many notes a search shows. */
export const SEARCH_SHOWN = 20;

export function kindsFilter(v: string | null): Checked<Kind[] | undefined> {
  if (v === null || v === '') return { ok: true, value: undefined };
  const kinds = v.split(',');
  if (!kinds.every(isKind)) return { ok: false, error: 'kinds must be fact, decision, commitment or note' };
  return { ok: true, value: kinds };
}

export function projectFilter(v: string | null): Checked<number | undefined> {
  const error = 'project must be a project number';
  if (v === null || v === '') return { ok: true, value: undefined };
  if (typeof v !== 'string' || !/^\d+$/.test(v)) return { ok: false, error };
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n < 1) return { ok: false, error };
  return { ok: true, value: n };
}
