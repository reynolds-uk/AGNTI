// The Conversations sheet, drawn from the real component with made-up data.
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { ChatsSheet } from "../chats.tsx";
import { Page } from "../ui.tsx";
import { states } from "./chats-data.ts";

/** Presses each named button in turn, and types into the search, once they are on the page. */
function Pressed({ labels, type, children }: { labels: readonly string[]; type?: string; children: ReactNode }) {
  const left = useRef([...labels]);
  useEffect(() => {
    let frame = 0;
    let tries = 0;
    let steady = 0;
    let typed = type === undefined;
    const tick = (): void => {
      if (tries++ > 300) return;
      const field = document.querySelector<HTMLInputElement>('input[type="search"]');
      if (!typed && field) {
        typed = true;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, type);
        field.dispatchEvent(new Event("input", { bubbles: true }));
      }
      const label = left.current[0];
      if (label === undefined && typed) return;
      const found = label === undefined ? undefined : Array.from(document.querySelectorAll<HTMLButtonElement>("button"))
        .find((b) => (b.getAttribute("aria-label") ?? b.textContent ?? "").trim().startsWith(label));
      steady = found ? steady + 1 : 0;
      if (found && steady > 10) { left.current.shift(); steady = 0; found.click(); }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [type]);
  return <>{children}</>;
}

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => (
    <Pressed labels={state.press ?? []} type={state.type}>
      <Page title="Chat"><ChatsSheet open current="gallery-chat" onClose={() => {}} onOpen={async () => {}} onDeleted={() => {}} /></Page>
    </Pressed>
  ),
}));
