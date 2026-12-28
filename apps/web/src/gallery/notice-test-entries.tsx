// The test notice button in every state, drawn from the real component with made-up replies.
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { NoticeTest } from "../notice-test.tsx";
import { NOTICE_TEST_LABEL } from "../notice-test-model.ts";
import { states } from "./notice-test-data.ts";

type NoticeTestGalleryState = (typeof states)[number];

function isOnline(state: NoticeTestGalleryState): boolean {
  return !Object.values(state.replies).some((reply) => "fail" in reply);
}

/** Keep the browser's online flag in step with the state being shown. */
function SyncOnline({ online }: { online: boolean }) {
  useEffect(() => {
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  }, [online]);
  return null;
}

/** Press the quiet button once after it appears, for the states that show its reply. */
function AutoSend({ state, children }: { state: NoticeTestGalleryState; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const send = state.send === true;

  useEffect(() => {
    if (!send) return;
    const container = ref.current;
    if (!container) return;
    let frame = 0;
    let clicked = false;
    let tries = 0;
    const tick = () => {
      if (clicked) return;
      tries += 1;
      const button = Array.from(container.querySelectorAll("button"))
        .find((item) => (item.textContent ?? "").trim().startsWith(NOTICE_TEST_LABEL));
      if (button) {
        clicked = true;
        button.click();
        return;
      }
      if (tries < 300) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [send, state.state]);

  return <div ref={ref}>{children}</div>;
}

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => (
    <>
      <AutoSend state={state}>
        <NoticeTest />
      </AutoSend>
      <SyncOnline online={isOnline(state)} />
    </>
  ),
}));
