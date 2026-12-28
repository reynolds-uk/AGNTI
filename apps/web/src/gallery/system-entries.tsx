// The System screen in every state, drawn from the real component with made-up data.
import { useEffect } from "react";
import type { ReactNode } from "react";
import { SystemPage } from "../system.tsx";
import {
  changeSettingEdit,
  refusedSettingEdit,
  savedSettingEdit,
  settingSaveStart,
  startSettingEdit,
} from "../system-model.ts";
import type { Setting, SettingEditState, SystemReply } from "../system-model.ts";
import { states } from "./system-data.ts";

type SystemState = (typeof states)[number];

interface SystemProps {
  online: boolean;
  reply: SystemReply | null;
  loading: boolean;
  error: string | null;
}

function previewFor(state: SystemState): { name: string; state: SettingEditState } | undefined {
  const get = state.replies["GET /api/system"];
  if (!get || "wait" in get || "fail" in get || get.status >= 400) return undefined;
  const body = get.body as SystemReply;
  const source = body.settings.find((setting) => setting.editable && setting.type === "number")
    ?? body.settings.find((setting) => setting.editable);
  if (!source) return undefined;
  const putKey = Object.keys(state.replies)
    .find((key) => key.startsWith("PUT /api/system/settings/"));
  const put = putKey ? state.replies[putKey] : undefined;
  const draft = (value: string) => changeSettingEdit(startSettingEdit(source), value);

  if (state.state === "Editing a number") {
    return { name: source.name, state: startSettingEdit(source) };
  }
  if (state.state === "Value out of range") {
    const out = source.max !== null ? String(source.max + 1) : "99999";
    return { name: source.name, state: draft(out) };
  }
  if (state.state === "Saving") {
    const started = settingSaveStart(draft("1200"));
    if (started) return { name: source.name, state: started };
  }
  if (state.state === "Saved") {
    const started = settingSaveStart(draft("1200"));
    if (started && put && !("wait" in put) && !("fail" in put) && put.status < 400) {
      return { name: source.name, state: savedSettingEdit(started, put.body as Setting) };
    }
  }
  if (state.state === "Refused by the server") {
    const started = settingSaveStart(draft("1200"));
    if (started) {
      const reason = put && !("wait" in put) && !("fail" in put)
        ? (put.body as { error?: string }).error ?? ""
        : "";
      return { name: source.name, state: refusedSettingEdit(started, reason) };
    }
  }
  return undefined;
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
          onRetry={() => {}} previewEdit={previewFor(state)}
          lastCheckedAt={props.reply !== null ? Date.now() : null}
          section={state.section} />
        <SyncOnline online={props.online} />
      </>
    );
  },
}));
