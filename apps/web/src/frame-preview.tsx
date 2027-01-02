import type { ReactNode } from "react";
import { User, Plus } from "lucide-react";
import { IconButton, cx } from "./ui.tsx";
import { frameMap, frameModel } from "./frame-model.ts";
import type { FrameLayout, FrameTabCounts, Tab } from "./frame-model.ts";
import { FrameSideNav, FrameTabs } from "./frame-nav.tsx";

/** The app frame with both navigation bars, for the gallery. */
export function FramePreview({ counts = null, tab = "work", title, updated = null, layout = "auto", children }: {
  counts?: FrameTabCounts | null;
  tab?: Tab;
  title?: string;
  updated?: string | null;
  layout?: FrameLayout | "auto";
  children?: ReactNode;
}) {
  const frame = frameModel({
    signedIn: true,
    tab,
    phase: "online",
    toast: null,
    share: null,
    galleryAddress: `/${tab}`,
    counts,
    updated,
  });
  if (frame.kind !== "app") return null;
  const stay = () => undefined;
  const phone = layout === "phone";
  const desk = layout === "desk";
  const deskMap = frameMap("desk");
  const quiet = deskMap.groups.find((group) => group.id === "quiet")?.items ?? [];
  const heading = title ?? frame.title;
  return (
    <div className={cx(
      "min-h-dvh bg-canvas text-text",
      desk && "flex",
      phone && "flex flex-col",
      layout === "auto" && "lg:flex",
    )}>
      {!desk && <FrameTabs items={frame.nav} onGo={stay} inline={layout !== "auto"} />}
      {!phone && (
        <aside aria-label="Main" className={cx(
          "shrink-0 flex-col border-r border-border bg-canvas",
          desk
            ? "sticky top-0 flex h-dvh w-side-bar-rail"
            : "sticky top-0 z-10 hidden h-dvh lg:flex lg:w-side-bar-rail side:w-side-bar",
        )}>
          <div className="flex h-top-bar items-center px-4">
            <span className="flex items-center gap-3 text-lg font-semibold"><img src="/icon.svg" alt="" width={32} height={32} /><span className="hidden side:inline">AGNTI</span></span>
          </div>
          <FrameSideNav items={frame.nav} onGo={stay} quiet={quiet} onQuiet={stay} />
          <div className="mt-auto flex flex-col gap-2 p-2 pb-4">
            <div className="flex justify-center side:block">
              <IconButton side="right" icon={User} label={frame.header.accountLabel} onClick={stay} />
            </div>
          </div>
        </aside>
      )}
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-10 flex min-h-top-bar items-center border-b border-border bg-canvas px-gutter">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg lg:text-sm lg:font-medium">{heading}</h1>
            {frame.header.updated !== null && (
              <p className="truncate text-xs text-text-tertiary">{frame.header.updated}</p>
            )}
          </div>
          <div className="ml-auto flex items-center gap-2">
            <IconButton icon={Plus} label={frame.header.addNote.label} onClick={stay} />
            {phone && (
              <button type="button" aria-label={frame.header.accountLabel} onClick={stay}
                className="relative flex size-tap min-h-tap items-center justify-center rounded-control transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected">
                <span className="flex size-7 items-center justify-center rounded-pill bg-surface-selected text-text-secondary">
                  <User aria-hidden className="size-4" strokeWidth={1.75} />
                </span>
              </button>
            )}
          </div>
        </header>
        {children !== undefined ? children : (
          <main id="main-content" tabIndex={-1} className="px-gutter pb-24 pt-6 lg:pb-10 lg:pt-10">
            <p className="text-md text-text-secondary">The app frame around every screen.</p>
          </main>
        )}
      </div>
    </div>
  );
}
