import { Sun, MessageSquare, FolderOpen, Briefcase, Search, Settings, Factory } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cx } from "./ui.tsx";
import type { FrameDestination, FrameNavItem, Tab } from "./frame-model.ts";

const TAB_ICONS: { id: Tab; icon: LucideIcon }[] = [
  { id: "today", icon: Sun },
  { id: "chat", icon: MessageSquare },
  { id: "projects", icon: FolderOpen },
  { id: "work", icon: Briefcase },
];

const tabIcon = (tab: Tab): LucideIcon => TAB_ICONS.find((item) => item.id === tab)?.icon ?? Sun;

const QUIET_ICONS: Record<string, LucideIcon> = {
  search: Search,
  system: Settings,
  factory: Factory,
};

function NavBadge({ badge, className }: { badge: string; className?: string }) {
  return (
    <span aria-hidden
      className={cx(
        "pointer-events-none inline-flex h-5 min-w-5 items-center justify-center rounded-pill bg-action px-1 font-mono tabular text-xs text-action-text",
        className,
      )}>
      {badge}
    </span>
  );
}

/** The phone tab bar, shared by the app and the gallery. */
/** Something is being done now. It moves, and what it says is for whoever does not see it. */
function AtWork({ count, className }: { count: number; className?: string }) {
  return <span className={cx("inline-flex shrink-0 items-center", className)}><span aria-hidden className="size-2 rounded-pill bg-text pulse" /><span className="sr-only">, {count} working</span></span>;
}

export function FrameTabs({ items, onGo, working = 0, typing = false, inline = false }: {
  items: readonly FrameNavItem[];
  onGo: (tab: Tab) => void;
  /** How much is being done now. */
  working?: number;
  typing?: boolean;
  inline?: boolean;
}) {
  return (
    <nav aria-label="Main" className={cx(
      inline
        ? "relative order-last bg-canvas"
        : "tab-bar fixed inset-x-0 bottom-0 z-10 bg-canvas pb-[env(safe-area-inset-bottom)] lg:hidden",
      "transition-transform duration-base ease-out", !inline && typing && "translate-y-full")}>
      <ul className="mx-auto flex h-tab-bar max-w-reading px-2">
        {items.map((item) => {
          return (
            <li key={item.tab} className="min-w-0 flex-1">
              <button type="button" onClick={() => onGo(item.tab)} aria-current={item.ariaCurrent ?? undefined}
                aria-label={item.ariaLabel}
                className={cx("relative flex h-full min-h-tap w-full items-center justify-center gap-1 rounded-control text-md transition-colors duration-fast ease-out active:bg-surface-selected",
                  item.current ? "font-bold text-text" : "font-medium text-text-tertiary active:text-text-secondary")}>
                <span className={item.current ? "nav-here" : undefined}>{item.label}</span>
                {item.badge !== null && <NavBadge badge={item.badge} />}
                {item.tab === "work" && working > 0 && <AtWork count={working} />}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** The side navigation list, shared by the app and the gallery. */
export function FrameSideNav({ items, onGo, working = 0, quiet = [], onQuiet }: {
  items: readonly FrameNavItem[];
  onGo: (tab: Tab) => void;
  working?: number;
  quiet?: readonly FrameDestination[];
  onQuiet?: (id: FrameDestination["id"]) => void;
}) {
  return (
    <nav aria-label="Main" className="mt-4">
      <ul className="flex flex-col px-2 xl:px-5">
        {items.map((item) => {
          const Icon = tabIcon(item.tab);
          return (
            <li key={item.tab}>
              <button type="button" onClick={() => onGo(item.tab)} aria-current={item.ariaCurrent ?? undefined}
                aria-label={item.ariaLabel} title={`${item.label} (${item.shortcutHint})`}
                className={cx("btn relative flex h-11 w-full items-center gap-2 rounded-control px-3 text-md transition-colors duration-fast ease-out",
                  "justify-center xl:justify-start",
                  item.current ? "font-bold text-text" : "font-medium text-text-tertiary hover:text-text active:bg-surface-selected")}>
                <span className="relative inline-flex shrink-0 xl:hidden">
                  <Icon aria-hidden className="size-5" strokeWidth={item.current ? 2.25 : 1.75} />
                </span>
                <span className={cx("sr-only min-w-0 break-words xl:not-sr-only", item.current && "xl:nav-here")}>{item.label}</span>
                {item.badge !== null && <NavBadge badge={item.badge} />}
                {item.tab === "work" && working > 0 && <AtWork count={working} className="xl:hidden" />}
              </button>
            </li>
          );
        })}
      </ul>
      {quiet.length > 0 && (
        <ul aria-label="More" className="mt-6 flex flex-col px-2 xl:px-5">
          {quiet.map((item) => {
            const Icon = QUIET_ICONS[item.id] ?? Settings;
            const badge = item.badge ?? null;
            return (
              <li key={item.id}>
                <button type="button" onClick={() => onQuiet?.(item.id)} title={item.label}
                  aria-current={item.current ? "page" : undefined}
                  aria-label={item.ariaLabel ?? item.label}
                  className={cx("btn relative flex h-11 w-full items-center gap-2 rounded-control px-3 text-md transition-colors duration-fast ease-out",
                    "justify-center xl:justify-start",
                    item.current ? "font-bold text-text" : "font-medium text-text-tertiary hover:text-text active:bg-surface-selected")}>
                  <span className="relative inline-flex shrink-0 xl:hidden">
                    <Icon aria-hidden className="size-5 shrink-0" strokeWidth={item.current ? 2.25 : 1.75} />
                  </span>
                  <span className={cx("sr-only min-w-0 break-words xl:not-sr-only", item.current && "xl:nav-here")}>{item.label}</span>
                  {badge !== null && <NavBadge badge={badge} />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </nav>
  );
}
