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
        "pointer-events-none inline-flex h-4 min-w-4 items-center justify-center rounded-pill bg-attention-bg px-1 font-mono tabular text-xs text-attention",
        className,
      )}>
      {badge}
    </span>
  );
}

/** The phone tab bar, shared by the app and the gallery. */
export function FrameTabs({ items, onGo, typing = false, inline = false }: {
  items: readonly FrameNavItem[];
  onGo: (tab: Tab) => void;
  typing?: boolean;
  inline?: boolean;
}) {
  return (
    <nav aria-label="Main" className={cx(
      inline
        ? "relative order-last border-t border-border bg-canvas"
        : "tab-bar fixed inset-x-0 bottom-0 z-10 border-t border-border bg-canvas/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-lg backdrop-saturate-[1.8] lg:hidden",
      "transition-transform duration-base ease-out", !inline && typing && "translate-y-full")}>
      <ul className="mx-auto flex h-tab-bar max-w-reading gap-2 px-2">
        {items.map((item) => {
          const Icon = tabIcon(item.tab);
          return (
            <li key={item.tab} className="min-w-0 flex-1">
              <button type="button" onClick={() => onGo(item.tab)} aria-current={item.ariaCurrent ?? undefined}
                aria-label={item.ariaLabel}
                className={cx("relative flex h-full min-h-tap w-full flex-col items-center justify-center gap-1 rounded-control text-xs transition-colors duration-fast ease-out active:bg-surface-selected",
                  item.current ? "text-text" : "text-text-tertiary active:text-text-secondary")}>
                {item.current && <span aria-hidden className="absolute top-0 h-0.5 w-4 rounded-pill bg-accent" />}
                <span className="relative inline-flex shrink-0">
                  <Icon aria-hidden className="size-5" strokeWidth={item.current ? 2 : 1.75} />
                  {item.badge !== null && <NavBadge badge={item.badge} className="absolute -right-1 -top-1" />}
                </span>
                <span>{item.label}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** The side navigation list, shared by the app and the gallery. */
export function FrameSideNav({ items, onGo, quiet = [], onQuiet }: {
  items: readonly FrameNavItem[];
  onGo: (tab: Tab) => void;
  quiet?: readonly FrameDestination[];
  onQuiet?: (id: FrameDestination["id"]) => void;
}) {
  return (
    <nav aria-label="Main">
      <ul className="flex flex-col gap-2 px-2">
        {items.map((item) => {
          const Icon = tabIcon(item.tab);
          return (
            <li key={item.tab}>
              <button type="button" onClick={() => onGo(item.tab)} aria-current={item.ariaCurrent ?? undefined}
                aria-label={item.ariaLabel} title={`${item.label} (${item.shortcutHint})`}
                className={cx("btn relative flex h-9 min-h-tap w-full items-center gap-2 rounded-control px-3 text-sm font-medium transition-colors duration-fast ease-out lg:min-h-0",
                  "justify-center xl:justify-start",
                  item.current ? "bg-surface-selected text-text" : "text-text-secondary hover:bg-surface-hover hover:text-text active:bg-surface-selected")}>
                <span className="relative inline-flex shrink-0">
                  <Icon aria-hidden className="size-4" strokeWidth={item.current ? 2 : 1.75} />
                  {item.badge !== null && <NavBadge badge={item.badge} className="absolute -right-1 -top-1" />}
                </span>
                <span className="sr-only min-w-0 break-words xl:not-sr-only">{item.label}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {quiet.length > 0 && (
        <ul aria-label="More" className="mt-2 flex flex-col gap-2 border-t border-border px-2 pt-2">
          {quiet.map((item) => {
            const Icon = QUIET_ICONS[item.id] ?? Settings;
            const badge = item.badge ?? null;
            return (
              <li key={item.id}>
                <button type="button" onClick={() => onQuiet?.(item.id)} title={item.label}
                  aria-current={item.current ? "page" : undefined}
                  aria-label={item.ariaLabel ?? item.label}
                  className={cx("btn relative flex h-9 min-h-tap w-full items-center gap-2 rounded-control px-3 text-sm font-medium transition-colors duration-fast ease-out lg:min-h-0",
                    "justify-center xl:justify-start",
                    item.current ? "bg-surface-selected text-text" : "text-text-secondary hover:bg-surface-hover hover:text-text active:bg-surface-selected")}>
                  <span className="relative inline-flex shrink-0">
                    <Icon aria-hidden className="size-4 shrink-0" strokeWidth={item.current ? 2 : 1.75} />
                    {badge !== null && <NavBadge badge={badge} className="absolute -right-1 -top-1" />}
                  </span>
                  <span className="sr-only min-w-0 break-words xl:not-sr-only">{item.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </nav>
  );
}
