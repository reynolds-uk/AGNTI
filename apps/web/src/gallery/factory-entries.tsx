// The factory sheet in every state, drawn from the real component with made-up data.
import { useEffect } from "react";
import type { ReactNode } from "react";
import { BeingBuiltSheet } from "../factory.tsx";
import { NewTaskSheet } from "../factory-task.tsx";
import type { FactoryReply } from "../factory-model.ts";
import { states } from "./factory-data.ts";

type FactoryState = (typeof states)[number];

interface FactoryProps {
  online: boolean;
  reply: FactoryReply | null;
  loading: boolean;
  error: string | null;
}

function propsFor(state: FactoryState): FactoryProps {
  const reply = state.replies["GET /api/factory"];
  if (!reply) {
    return {
      online: true,
      reply: null,
      loading: false,
      error: "The factory status could not be loaded.",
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
        : `The factory status could not be loaded (${reply.status}).`;
    return { online: true, reply: null, loading: false, error: reason };
  }
  return {
    online: true,
    reply: reply.body as FactoryReply,
    loading: false,
    error: null,
  };
}

/** Keep the sheet's browser online flag in step with the state being shown. */
function SyncOnline({ online }: { online: boolean }) {
  useEffect(() => {
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  }, [online]);
  return null;
}

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => {
    if (state.newTask) {
      return (
        <>
          <NewTaskSheet
            open
            onClose={() => {}}
            initialForm={state.newTask.form}
            initialServerError={state.newTask.serverError ?? null}
            now={new Date()}
          />
          <SyncOnline online />
        </>
      );
    }
    const props = propsFor(state);
    return (
      <>
        <BeingBuiltSheet
          open
          reply={props.reply}
          loading={props.loading}
          error={props.error}
          onClose={() => {}}
          onRetry={() => {}}
        />
        <SyncOnline online={props.online} />
      </>
    );
  },
}));
