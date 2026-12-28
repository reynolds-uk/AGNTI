import { shortDay } from './dates.ts';

export type PackSummary = {
  name: string;
  files: number;
  items: number;
  lastImported: string;
};

export const PACKS_EMPTY_TITLE = 'No packs loaded';
export const PACKS_EMPTY_BODY = 'Packs are loaded on the Record machine with a command.';
export const PACKS_EMPTY = `${PACKS_EMPTY_TITLE}. ${PACKS_EMPTY_BODY}`;

export const PACKS_LOADING_LABEL = 'Loading packs';
export const PACKS_ERROR_TITLE = "Couldn't load your packs";
export const PACKS_OFFLINE_TITLE = "You're offline";
export const PACKS_OFFLINE_BODY = "Packs can't be reloaded until you're back online.";
export const PACKS_OFFLINE_WHY = "You're offline";
export const PACKS_RETRY_LABEL = 'Try again';

export const PACKS_USE =
  "Ask Chat about the pack's subject, and answers will show the pack as their source.";

/** The packs in the order the screens show them: by name, ignoring case. */
export function orderPacks(packs: PackSummary[]): PackSummary[] {
  return packs
    .slice()
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}

export type PackLine = { key: string; title: string; line: string };

export function packLines(
  packs: PackSummary[],
  now: Date,
): PackLine[] {
  return orderPacks(packs).map((pack) => {
    const items = `${pack.items} ${pack.items === 1 ? 'item' : 'items'}`;
    const files = `${pack.files} ${pack.files === 1 ? 'file' : 'files'}`;
    const loaded = shortDay(new Date(pack.lastImported), now);
    return {
      key: pack.name,
      title: pack.name,
      line: `${items} from ${files} · last loaded ${loaded}`,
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

export interface PacksSurfaceInput {
  online: boolean;
  loading: boolean;
  error: string | null;
  packs: PackSummary[] | null;
  now: Date;
}

export type PacksSurfaceState =
  | { kind: 'offline'; title: string; body: string; why: string }
  | { kind: 'loading'; label: string }
  | { kind: 'error'; title: string; reason: string }
  | { kind: 'empty'; title: string; body: string }
  | { kind: 'one'; packs: PackSummary[]; lines: PackLine[] }
  | { kind: 'many'; packs: PackSummary[]; lines: PackLine[] };

/** Which designed state the list of loaded packs is in for any input. */
export function packsSurface(input: PacksSurfaceInput): PacksSurfaceState {
  if (!input.online) {
    return {
      kind: 'offline',
      title: PACKS_OFFLINE_TITLE,
      body: PACKS_OFFLINE_BODY,
      why: PACKS_OFFLINE_WHY,
    };
  }
  if (input.error !== null) {
    return { kind: 'error', title: PACKS_ERROR_TITLE, reason: input.error };
  }
  if (input.loading || input.packs === null) {
    return { kind: 'loading', label: PACKS_LOADING_LABEL };
  }
  const packs = orderPacks(input.packs);
  if (packs.length === 0) {
    return { kind: 'empty', title: PACKS_EMPTY_TITLE, body: PACKS_EMPTY_BODY };
  }
  const lines = packLines(packs, input.now);
  if (packs.length === 1) return { kind: 'one', packs, lines };
  return { kind: 'many', packs, lines };
}

/** The short announcement for the pack list's live region when its state changes. */
export function packsAnnouncement(state: PacksSurfaceState): string {
  switch (state.kind) {
    case 'loading':
      return state.label;
    case 'offline':
      return "You're offline.";
    case 'empty':
    case 'one':
    case 'many':
      return 'Packs loaded.';
    case 'error':
      return '';
  }
}
