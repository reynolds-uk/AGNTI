// Walking through every gallery surface and state, in the order they are shown.
export interface PickerSurface {
  name: string;
  entries: readonly { state: string }[];
}

export interface PickerItem {
  surface: string;
  state: string;
}

export interface PickerNeighbours {
  current: PickerItem | null;
  previous: PickerItem | null;
  next: PickerItem | null;
  /** One-based place in the list, or 0 when there is nothing to show. */
  position: number;
  total: number;
}

export interface PickerKeyPress {
  key: string;
  mod?: boolean;
  alt?: boolean;
  shift?: boolean;
  defaultPrevented?: boolean;
}

export interface PickerKeyContext {
  desk: boolean;
  typing?: boolean;
}

export const PICKER_SURFACE_LABEL = "Surface";
export const PICKER_STATE_LABEL = "State";
export const PICKER_PREVIOUS_LABEL = "Previous";
export const PICKER_NEXT_LABEL = "Next";
export const PICKER_WALK_LABEL = "Walk through states";
export const PICKER_EMPTY_ANNOUNCEMENT = "No surfaces yet.";

/** Every state of every surface, surface by surface and in state order. */
export function pickerItems(surfaces: readonly PickerSurface[]): PickerItem[] {
  const items: PickerItem[] = [];
  for (const surface of surfaces) {
    for (const entry of surface.entries) {
      items.push({ surface: surface.name, state: entry.state });
    }
  }
  return items;
}

/** The chosen surface and state, falling back to the first state or first surface when either is missing. */
export function pickerPlace(
  surfaces: readonly PickerSurface[],
  surfaceName: string,
  stateName: string,
): PickerItem | null {
  const surface = surfaces.find((item) => item.name === surfaceName) ?? surfaces[0];
  if (!surface) return null;
  const entry = surface.entries.find((item) => item.state === stateName) ?? surface.entries[0];
  if (!entry) return null;
  return { surface: surface.name, state: entry.state };
}

function pickerIndex(items: readonly PickerItem[], place: PickerItem): number {
  return items.findIndex((item) => item.surface === place.surface && item.state === place.state);
}

function pickerAt(items: readonly PickerItem[], index: number): PickerItem | null {
  if (items.length === 0) return null;
  const whole = Number.isFinite(index) ? Math.trunc(index) : 0;
  const wrapped = ((whole % items.length) + items.length) % items.length;
  return items[wrapped] ?? null;
}

/** Move one state forward or back, across surface boundaries and around the ends. */
export function pickerStep(
  items: readonly PickerItem[],
  from: PickerItem,
  direction: -1 | 1,
): PickerItem | null {
  if (items.length === 0) return null;
  const found = pickerIndex(items, from);
  const at = found === -1 ? 0 : found;
  return pickerAt(items, at + direction);
}

/** The state shown now and the ones either side of it, with an agreeing position count. */
export function pickerNeighbours(
  items: readonly PickerItem[],
  from: PickerItem,
): PickerNeighbours {
  if (items.length === 0) {
    return { current: null, previous: null, next: null, position: 0, total: 0 };
  }
  const found = pickerIndex(items, from);
  const at = found === -1 ? 0 : found;
  const current = items[at] ?? null;
  return {
    current,
    previous: pickerAt(items, at - 1),
    next: pickerAt(items, at + 1),
    position: current ? at + 1 : 0,
    total: items.length,
  };
}

/** Which way the left or right arrow should step; only on a desk, outside fields and without modifiers. */
export function pickerKeyStep(press: PickerKeyPress, context: PickerKeyContext): -1 | 1 | 0 {
  if (!context.desk || context.typing === true) return 0;
  if (press.defaultPrevented || press.mod || press.alt || press.shift) return 0;
  if (press.key === "ArrowLeft") return -1;
  if (press.key === "ArrowRight") return 1;
  return 0;
}

/** The readable heading for the chosen state. */
export function pickerTitle(place: PickerItem | null): string {
  if (!place) return PICKER_EMPTY_ANNOUNCEMENT;
  return `${place.surface}: ${place.state}`;
}

/** What the live region says for the chosen surface and state. */
export function pickerAnnouncement(place: PickerItem | null): string {
  if (!place) return PICKER_EMPTY_ANNOUNCEMENT;
  return `${place.surface}, ${place.state}.`;
}
