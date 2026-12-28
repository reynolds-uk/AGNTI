// The brief card in every state, drawn from the real component with made-up data.
import { useEffect } from "react";
import type { ReactNode } from "react";
import { BriefCard } from "../brief.tsx";
import type { Brief } from "../brief-model.ts";
import { states } from "./brief-data.ts";

const GALLERY_NOW = new Date("2026-12-24T10:00:00.000Z");

type BriefState = (typeof states)[number];

interface BriefProps {
  online: boolean;
  brief: Brief | null;
  loading: boolean;
  error: string | null;
}

function propsFor(state: BriefState): BriefProps {
  const reply = state.replies["GET /api/brief"];
  if (reply && "wait" in reply) {
    return { online: true, brief: null, loading: true, error: null };
  }
  if (reply && "fail" in reply) {
    return { online: false, brief: null, loading: false, error: null };
  }
  if (!reply) {
    return { online: true, brief: null, loading: false, error: "The brief could not be loaded." };
  }
  if (reply.status >= 400) {
    const body = reply.body as { error?: unknown } | null;
    const reason =
      body && typeof body.error === "string" && body.error.trim() !== ""
        ? body.error
        : "The brief could not be loaded.";
    return { online: true, brief: null, loading: false, error: reason };
  }
  return { online: true, brief: reply.body as Brief, loading: false, error: null };
}

/** Keep the card's browser online flag in step with the state being shown. */
function SyncOnline({ online }: { online: boolean }) {
  useEffect(() => {
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  }, [online]);
  return null;
}

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => {
    const props = propsFor(state);
    return (
      <>
        <BriefCard brief={props.brief} now={GALLERY_NOW} loading={props.loading}
          error={props.error} onRetry={() => {}} />
        <SyncOnline online={props.online} />
      </>
    );
  },
}));
