import { useEffect, useState } from "react";
import { Sun, MessageSquare, FolderOpen, Briefcase } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { api } from "./api.ts";
import { SignIn } from "./screens/SignIn.tsx";
import { Today } from "./screens/Today.tsx";
import { Chat } from "./screens/Chat.tsx";
import { Projects } from "./screens/Projects.tsx";
import { Work } from "./screens/Work.tsx";
import { applyChoice, readChoice } from "./theme.ts";
import type { ThemeChoice } from "./theme.ts";

type Tab = "today" | "chat" | "projects" | "work";
const TABS: { id: Tab; label: string; icon: LucideIcon }[] = [
  { id: "today", label: "Today", icon: Sun },
  { id: "chat", label: "Chat", icon: MessageSquare },
  { id: "projects", label: "Projects", icon: FolderOpen },
  { id: "work", label: "Work", icon: Briefcase },
];

const tabFromPath = (): Tab => {
  const p = window.location.pathname.replace(/^\//, "");
  return (TABS.some((t) => t.id === p) ? p : "today") as Tab;
};

export function App() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [tab, setTab] = useState<Tab>(tabFromPath);
  const [theme, setTheme] = useState<ThemeChoice>(readChoice);

  useEffect(() => { api.session().then((s) => setSignedIn(s.signedIn)).catch(() => setSignedIn(false)); }, []);
  useEffect(() => {
    const back = () => setTab(tabFromPath());
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);

  const go = (t: Tab) => { setTab(t); window.history.pushState(null, "", `/${t}`); };
  const pickTheme = (c: ThemeChoice) => { applyChoice(c); setTheme(c); };

  if (signedIn === null) return null;
  if (!signedIn) return <SignIn onDone={() => setSignedIn(true)} />;

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-canvas/90 px-gutter pt-[env(safe-area-inset-top)] backdrop-blur">
        <span className="text-card-title">AGNTI</span>
        <label className="text-meta flex items-center gap-2 text-text-secondary">
          Theme
          <select value={theme} onChange={(e) => pickTheme(e.target.value as ThemeChoice)}
            className="text-meta min-h-tap rounded-control border border-border bg-surface px-2 text-text">
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
      </header>

      {tab === "today" && <Today />}
      {tab === "chat" && <Chat />}
      {tab === "projects" && <Projects />}
      {tab === "work" && <Work />}

      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-10 border-t border-border bg-canvas pb-[env(safe-area-inset-bottom)]">
        <ul className="mx-auto flex h-tab-bar max-w-reading">
          {TABS.map(({ id, label, icon: Icon }) => (
            <li key={id} className="flex-1">
              <button type="button" onClick={() => go(id)} aria-current={tab === id ? "page" : undefined}
                className={`text-meta flex h-full w-full flex-col items-center justify-center gap-0.5 ${tab === id ? "text-text" : "text-text-tertiary"}`}>
                <Icon aria-hidden size={22} strokeWidth={tab === id ? 2.25 : 1.75} />
                {label}
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
