// The Projects screen and packs sheet in every state, drawn from the real component with made-up data.
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { Projects } from "../screens/Projects.tsx";
import { states } from "./projects-data.ts";

type ProjectsState = (typeof states)[number];

const OPEN_PROJECT = new Set([
  "One project open",
  "Project with no items",
  "Project items loading",
  "Project items failed",
  "One item",
  "Project open offline",
]);
const OPEN_PACK = new Set(["One pack", "Three packs"]);
const OPEN_THEN_OFFLINE = new Set(["Project open offline"]);

function isOnline(state: ProjectsState): boolean {
  return !Object.values(state.replies).some((reply) => "fail" in reply);
}

/** Drives the real screen into the open project or open pack sheet where that is the state. */
function PreparedProjects({ state }: { state: ProjectsState }) {
  const ref = useRef<HTMLDivElement>(null);
  const openProject = OPEN_PROJECT.has(state.state);
  const openPack = OPEN_PACK.has(state.state);
  const openThenOffline = OPEN_THEN_OFFLINE.has(state.state);

  useEffect(() => {
    if (!openProject && !openPack) return;
    const root = ref.current;
    if (!root) return;
    const selector = openPack
      ? 'ul[aria-label="Packs"] button'
      : 'ul[aria-label="Work"] button, ul[aria-label="Personal"] button';
    let frame = 0;
    let tries = 0;
    let cancelled = false;
    const tick = () => {
      if (cancelled) return;
      const button = root.querySelector<HTMLButtonElement>(selector);
      if (button) {
        button.click();
        if (openThenOffline) {
          frame = requestAnimationFrame(() => {
            if (!cancelled) window.dispatchEvent(new Event("offline"));
          });
        }
        return;
      }
      if (tries < 120) {
        tries += 1;
        frame = requestAnimationFrame(tick);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [openProject, openPack, openThenOffline]);

  return (
    <div ref={ref}>
      <Projects adding={false} onAdding={() => {}} />
    </div>
  );
}

/** Keep the browser's online flag in step with the state being shown. */
function SyncOnline({ state }: { state: ProjectsState }) {
  const online = isOnline(state);
  const openThenOffline = OPEN_THEN_OFFLINE.has(state.state);
  useEffect(() => {
    if (openThenOffline) {
      window.dispatchEvent(new Event("online"));
      return;
    }
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  }, [online, openThenOffline]);
  return null;
}

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => (
    <>
      <PreparedProjects state={state} />
      <SyncOnline state={state} />
    </>
  ),
}));
