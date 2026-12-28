// The System screen in every state, drawn from the real component with made-up data.
import { useEffect } from "react";
import type { ReactNode } from "react";
import { SystemPage } from "../system.tsx";
import type { SystemReply } from "../system-model.ts";
import { states } from "./system-data.ts";

type SystemState = (typeof states)[number];

interface SystemProps {
  online: boolean;
  reply: SystemReply | null;
  loading: boolean;
  error: string | null;
}

function propsFor(state: SystemState): SystemProps {
  const reply = state.replies["GET /api/system"];
  if (!reply) {
    return {
      online: true,
      reply: null,
      loading: false,
      error: "The system status could not be loaded.",
    };
  }
  if ("wait" in reply) {
    return { online: true, reply: null, loading: true, error: null };
  }
  if ("fail" in reply) {
    return { online: false, reply: null, loading: false, error: "Failed to fetch" };
  }
  if (reply.status >= 400) {
    const body = reply.body as { error?: unknown } | null;
    const reason =
      body && typeof body.error === "string" && body.error.trim() !== ""
        ? body.error
        : "The system status could not be loaded.";
    return { online: true, reply: null, loading: false, error: reason };
  }
  return {
    online: true,
    reply: reply.body as SystemReply,
    loading: false,
    error: null,
  };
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
    const props = propsFor(state);
    return (
      <>
        <SystemPage reply={props.reply} loading={props.loading} error={props.error}
          onRetry={() => {}} />
        <SyncOnline online={props.online} />
      </>
    );
  },
}));
