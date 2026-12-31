// The desk: the side bar's own lists, and the AI that stands beside every page. Rules only, no page and no React here.
import type { FrameDestination } from "./frame-model.ts";
import type { AcrossView } from "./across-model.ts";
import { needsYou } from "./across-model.ts";
import type { ChatLine } from "./chats-api.ts";

/** From this width a page keeps enough room with an AI beside it. */
export const BESIDE_QUERY = "(min-width: 75rem)";
/** From this width it stands open until the owner closes it. */
export const BESIDE_OPEN_QUERY = "(min-width: 100rem)";
export const BESIDE_KEY = "agnti.desk.beside";
/** Kept once it has stood open by itself, so that the next page does not wait for the projects before it is drawn. */
export const BESIDE_AUTO = "auto";
/** What the owner chose on this device, or what the screen has room for once there is something to ask about. */
export const besideOpen = (kept: string | null, roomy: boolean, something: boolean): boolean =>
  (kept === "open" ? true : kept === "closed" ? false : roomy && (kept === BESIDE_AUTO || something));

/** The two pages of the day that a desk has room to name. On a phone they are one press from Today. */
export function dayPages(open: "calendar" | "mail" | null): FrameDestination[] {
  return ([["calendar", "Calendar"], ["mail", "Mail"]] as const).map(([id, label]) => ({ id, label, slot: "side-quiet", current: open === id }));
}

/** The number on AGNTI's icon in the Dock: what waits for the owner, on Today and on Work. Only on a desk: a phone would go on showing it with the app closed, when it may no longer be true. */
export const iconCount = (counts: { today?: number | null; work?: number | null } | null, desk: boolean): number => (counts === null || !desk ? 0 : (counts.today ?? 0) + (counts.work ?? 0));

/** Whether the owner put the words of the side bar away on this device: for room, or because others see the screen. */
export const SIDE_KEY = "agnti.desk.side";
export const SIDE_AWAY = "away";
export const sideTitle = (away: boolean): string => (away ? "Show the side bar" : "Put the side bar away");

export const FIND_LABEL = "Find or do anything";
export const BESIDE_LABEL = "Ask";
export const besideTitle = (open: boolean): string => (open ? "Close what stands beside the page" : "Ask beside this page");

export interface SideProject { id: number; name: string; life: "work" | "personal"; /** Something in it needs the owner. */ needs: boolean }
export const MOST_PROJECTS = 12, MOST_CHATS = 8;
/** The projects as the side bar lists them: in one order that stays, so that a hand finds them. Too many, and those that need the owner are never left out. */
export function sideProjects(projects: readonly { id: number; name: string; life: "work" | "personal" }[], across: AcrossView | null, most = MOST_PROJECTS): { rows: SideProject[]; more: number } {
  const all = projects.map((p) => ({ id: p.id, name: p.name, life: p.life, needs: needsYou(across?.stands.get(p.id)) }))
    .sort((a, b) => Number(a.life === "personal") - Number(b.life === "personal") || a.name.localeCompare(b.name, "en", { sensitivity: "base", numeric: true }));
  if (all.length <= most) return { rows: all, more: 0 };
  const changed = (id: number): string => across?.stands.get(id)?.lastChanged ?? "";
  const kept = new Set([...all].sort((a, b) => Number(b.needs) - Number(a.needs) || changed(b.id).localeCompare(changed(a.id))).slice(0, most).map((p) => p.id));
  return { rows: all.filter((p) => kept.has(p.id)), more: all.length - most };
}
/** Which conversations have an answer that came while another one was open. `was` were being answered when it was last looked. */
export function answeredSince(was: ReadonlySet<string>, fresh: ReadonlySet<string>, chats: readonly ChatLine[], open: string | null): Set<string> {
  const writing = new Set(chats.filter((c) => c.writing === true).map((c) => c.id)), there = new Set(chats.map((c) => c.id));
  return new Set([...fresh, ...was].filter((id) => !writing.has(id) && id !== open && there.has(id)));
}
/** The conversations the owner had, and not those a standing job writes: they are on Work. */
export const sideChats = (chats: readonly ChatLine[], most = MOST_CHATS): ChatLine[] => chats.filter((c) => !c.id.startsWith("standing-")).slice(0, most);
