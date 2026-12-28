// One project's own page in every state, drawn from the real component with made-up data.
import { useEffect } from "react";
import type { ReactNode } from "react";
import { ProjectPage } from "../project-page.tsx";
import { states } from "./project-page-data.ts";

const GALLERY_NOW = new Date("2026-12-20T09:05:00.000Z");

type ProjectPageState = (typeof states)[number];

function projectIdOf(state: ProjectPageState): number {
  for (const key of Object.keys(state.replies)) {
    const match = /^GET \/api\/projects\/(\d+)$/.exec(key);
    if (match) return Number(match[1]);
  }
  throw new Error(`missing project reply for ${state.state}`);
}

function isOnline(state: ProjectPageState): boolean {
  return !Object.values(state.replies).some((reply) => "fail" in reply);
}

/** Keep the browser's online flag in step with the state being shown. */
function SyncOnline({ online }: { online: boolean }) {
  useEffect(() => {
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  }, [online]);
  return null;
}

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => (
    <>
      <ProjectPage
        id={projectIdOf(state)}
        onBack={() => {}}
        onAsk={() => {}}
        onNewJob={() => {}}
        onAddNote={() => {}}
        onOpenItem={() => {}}
        onOpenJob={() => {}}
        now={GALLERY_NOW}
      />
      <SyncOnline online={isOnline(state)} />
    </>
  ),
}));
