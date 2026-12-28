// The factory sheet in every state, drawn from the real component with made-up data.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { BeingBuiltSheet } from "../factory.tsx";
import { NewTaskSheet } from "../factory-task.tsx";
import type { FactoryReply } from "../factory-model.ts";
import { FACTORY_CHOICE_KEY, rememberChosenFactory } from "../factories-model.ts";
import { writeDeviceItem } from "../device-store.ts";
import { LOADED_AT, states } from "./factory-data.ts";

type FactoryState = (typeof states)[number];

interface FactoryProps {
  online: boolean;
  reply: FactoryReply | null;
  loading: boolean;
  error: string | null;
}

function propsFor(state: FactoryState): FactoryProps {
  const key = state.chosenFactory === undefined
    ? "GET /api/factory"
    : `GET /api/factory?factory=${state.chosenFactory}`;
  const reply = state.replies[key];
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

function changeTaskOf(state: FactoryState): string | null {
  for (const key of Object.keys(state.replies)) {
    const match = /^GET \/api\/factory\/changes\/(.+)$/.exec(key);
    if (match) return decodeURIComponent(match[1] ?? "");
  }
  return null;
}

/** Puts the chosen factory into the device store before the sheet reads its list. */
function PreparedFactory({ state, children }: { state: FactoryState; children: ReactNode }) {
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    if (state.chosenFactory !== undefined) rememberChosenFactory(state.chosenFactory);
    else writeDeviceItem(FACTORY_CHOICE_KEY, "");
    setReady(true);
  }, [state.state, state.chosenFactory]);

  return ready ? <>{children}</> : null;
}

/** Opens the factory picker's list once the list has arrived, for the state that shows it open. */
function AutoOpenPicker({ open, children }: { open: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const container = ref.current;
    if (!container) return;
    let frame = 0;
    let tries = 0;
    let clicked = false;
    const tick = () => {
      if (clicked) return;
      tries += 1;
      const button = Array.from(container.querySelectorAll("button"))
        .find((item) => item.getAttribute("aria-expanded") === "false");
      if (button) {
        clicked = true;
        button.click();
        return;
      }
      if (tries < 300) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [open]);

  return <div ref={ref}>{children}</div>;
}

/** Opens a waiting change's review sheet once after the factory sheet mounts. */
function AutoOpenChange({ task, children }: { task: string | null; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (task === null) return;
    const container = ref.current;
    if (!container) return;
    let frame = 0;
    let tries = 0;
    let clicked = false;
    const tick = () => {
      if (clicked) return;
      tries += 1;
      const row = Array.from(container.querySelectorAll("button"))
        .find((button) => (button.textContent ?? "").includes(task));
      if (row) {
        clicked = true;
        row.click();
        return;
      }
      if (tries < 300) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [task]);

  return <div ref={ref}>{children}</div>;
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
            now={LOADED_AT}
          />
          <SyncOnline online />
        </>
      );
    }
    const props = propsFor(state);
    return (
      <>
        <PreparedFactory state={state}>
          <AutoOpenPicker open={state.pickerOpen === true}>
            <AutoOpenChange task={changeTaskOf(state)}>
              <BeingBuiltSheet
                open
                reply={props.reply}
                loading={props.loading}
                error={props.error}
                onClose={() => {}}
                onRetry={() => {}}
                now={LOADED_AT}
              />
            </AutoOpenChange>
          </AutoOpenPicker>
        </PreparedFactory>
        <SyncOnline online={props.online} />
      </>
    );
  },
}));
