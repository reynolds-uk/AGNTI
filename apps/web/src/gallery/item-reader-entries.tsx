// The item reader in every state, drawn from the real component with made-up data.
import { useEffect } from "react";
import type { ReactNode } from "react";
import { ItemReader } from "../item-reader.tsx";
import { states } from "./item-reader-data.ts";

const GALLERY_NOW = new Date("2026-12-24T10:00:00.000Z");

type ItemReaderState = (typeof states)[number];

function itemIdOf(state: ItemReaderState): number {
  for (const key of Object.keys(state.replies)) {
    const match = /^GET \/api\/records\/(\d+)$/.exec(key);
    if (match) return Number(match[1]);
  }
  throw new Error(`missing item reply for ${state.state}`);
}

function isOnline(state: ItemReaderState): boolean {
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
  render: (): ReactNode => {
    const id = itemIdOf(state);
    return (
      <>
        <ItemReader open id={id} onClose={() => {}} now={GALLERY_NOW} />
        <SyncOnline online={isOnline(state)} />
      </>
    );
  },
}));
