import { shortDay } from './dates.ts';

export type PackSummary = {
  name: string;
  files: number;
  items: number;
  lastImported: string;
};

export const PACKS_EMPTY =
  'No packs loaded. Packs are loaded on the Record machine with a command.';

export const PACKS_USE =
  "Ask Chat about the pack's subject, and answers will show the pack as their source.";

/** The packs in the order the screens show them: by name, ignoring case. */
export function orderPacks(packs: PackSummary[]): PackSummary[] {
  return packs
    .slice()
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}

export function packLines(
  packs: PackSummary[],
  now: Date,
): { key: string; title: string; line: string }[] {
  return orderPacks(packs).map((pack) => {
    const items = `${pack.items} ${pack.items === 1 ? 'item' : 'items'}`;
    const files = `${pack.files} ${pack.files === 1 ? 'file' : 'files'}`;
    const loaded = shortDay(new Date(pack.lastImported), now);
    return {
      key: pack.name,
      title: pack.name,
      line: `${items} from ${files} · loaded ${loaded}`,
    };
  });
}

export type PackSheet = {
  title: string;
  files: string;
  notes: string;
  loaded: string;
  use: string;
};

/** The words in a pack's sheet: its name, file and note counts, when it was loaded, and how to use it. */
export function packSheet(pack: PackSummary, now: Date): PackSheet {
  return {
    title: pack.name,
    files: `${pack.files} ${pack.files === 1 ? 'file' : 'files'}`,
    notes: `${pack.items} ${pack.items === 1 ? 'note' : 'notes'}`,
    loaded: shortDay(new Date(pack.lastImported), now),
    use: PACKS_USE,
  };
}
