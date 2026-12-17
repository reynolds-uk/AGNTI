import { shortDay } from './dates.ts';

export const PACKS_EMPTY =
  'No packs loaded. Packs are loaded on the Record machine with a command.';

export function packLines(
  packs: { name: string; files: number; items: number; lastImported: string }[],
  now: Date,
): { key: string; title: string; line: string }[] {
  return packs
    .slice()
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()))
    .map((pack) => {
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
