// The item reader in every state, drawn from the real component with made-up data.
import { useEffect, useRef } from "react";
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

function setNativeValue(element: HTMLTextAreaElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  setter?.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

function setNativeSelectValue(element: HTMLSelectElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
  setter?.call(element, value);
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

/** Opens the real earlier versions list or correction sheet for the state it shows. */
function PreparedReader({ state }: { state: ItemReaderState }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = itemIdOf(state);
  const wantHistory = state.openHistory === true;
  const wantCorrect = state.correct !== undefined;
  const wantChecked = state.checked !== undefined;

  useEffect(() => {
    const container = ref.current;
    if (!container || (!wantHistory && !wantCorrect && !wantChecked)) return;
    let frame = 0;
    let tries = 0;
    let cancelled = false;
    let stage = 0;
    const tick = () => {
      if (cancelled) return;
      tries += 1;
      if (wantHistory) {
        if (stage === 0) {
          const toggle = Array.from(container.querySelectorAll("button"))
            .find((button) => (button.textContent ?? "").includes("Earlier versions"));
          if (toggle) {
            toggle.click();
            stage = 1;
            return;
          }
        } else {
          return;
        }
      } else if (wantCorrect) {
        if (stage === 0) {
          const open = Array.from(container.querySelectorAll("button"))
            .find((button) => (button.textContent ?? "").trim() === "Correct");
          if (open) {
            open.click();
            stage = state.correct === "open" ? 4 : 1;
          }
        } else if (stage === 1) {
          const textarea = container.querySelector("textarea");
          if (textarea) {
            setNativeValue(textarea, state.correctText ?? "");
            stage = 2;
          }
        } else if (stage === 2) {
          if (state.correctProjectId === undefined) {
            stage = 3;
          } else {
            const select = container.querySelector("select");
            const wanted = String(state.correctProjectId);
            const option = select
              ? Array.from(select.options).find((item) => item.value === wanted)
              : undefined;
            if (select && option) {
              setNativeSelectValue(select, wanted);
              stage = 3;
            }
          }
        } else if (stage === 3 && state.correct === "refuse") {
          const save = Array.from(container.querySelectorAll("button"))
            .find((button) => (button.textContent ?? "").trim() === "Save"
              && !button.disabled
              && button.getAttribute("aria-disabled") !== "true");
          if (save) {
            save.click();
            return;
          }
        } else {
          return;
        }
      } else if (wantChecked) {
        if (stage !== 0) return;
        const mark = Array.from(container.querySelectorAll("button"))
          .find((button) => (button.textContent ?? "").trim() === "Mark as checked");
        if (mark) {
          mark.click();
          stage = 1;
          return;
        }
      }
      if (tries < 300) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [state, wantHistory, wantCorrect, wantChecked]);

  return (
    <div ref={ref}>
      <ItemReader open id={id} onClose={() => {}} now={GALLERY_NOW} />
    </div>
  );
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
      <PreparedReader state={state} />
      <SyncOnline online={isOnline(state)} />
    </>
  ),
}));
