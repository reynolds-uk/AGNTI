// Asks for the sheet that begins a recording, from wherever the owner is. The shell shows it.
export interface RecordFor { title?: string; project?: { id: number; name: string } | null }
const wanted = new Set<(from: RecordFor) => void>();
export function askToRecord(from: RecordFor = {}): void { for (const w of wanted) w(from); }
export function onAskToRecord(show: (from: RecordFor) => void): () => void { wanted.add(show); return () => { wanted.delete(show); }; }
