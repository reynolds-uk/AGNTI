// A question typed in the find box goes straight to Chat and is asked there: nobody types it, presses Enter, and wants to press Enter again.
// Whoever shows Chat next asks it. Where no AI answers, it is put in the box, and the page says why.
let waiting: string | null = null;
const listeners = new Set<() => void>();
const tell = (): void => { for (const fn of [...listeners]) fn(); };

export function askAtOnce(words: string): void { const w = words.trim(); if (w !== "") { waiting = w; tell(); } }
export const waitingQuestion = (): string | null => waiting;
/** The question, once. */
export function takeQuestion(): string | null { const w = waiting; waiting = null; return w; }
export function onQuestion(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }
