// One project's own page in every state, drawn from the real component with made-up data.
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { ProjectPage } from "../project-page.tsx";
import {
  PROJECT_RENAME_LABEL,
  PROJECT_RENAME_NAME_LABEL,
  PROJECT_RENAME_SAVE_LABEL,
} from "../project-rename-model.ts";
import { SAMPLE_TAKE_OUT_LABEL } from "../sample-model.ts";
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

function setNativeValue(element: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

function fieldFor(container: HTMLElement, label: string): HTMLInputElement | null {
  const found = Array.from(container.querySelectorAll("label"))
    .find((item) => item.textContent?.trim() === label);
  const id = found?.htmlFor;
  return id ? container.querySelector<HTMLInputElement>(`[id="${id}"]`) : null;
}

/** Opens the real page's Rename a project sheet and drives it into the state shown. */
function PreparedRename({ state, children }: { state: ProjectPageState; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const rename = state.rename;
  const typed = rename?.type;
  const save = rename?.save === true;

  useEffect(() => {
    if (!rename) return;
    const container = ref.current;
    if (!container) return;
    let frame = 0;
    let tries = 0;
    let stage = 0;
    let cancelled = false;
    const tick = () => {
      if (cancelled) return;
      tries += 1;
      if (stage === 0) {
        const open = Array.from(container.querySelectorAll("button"))
          .find((button) => button.getAttribute("aria-label") === PROJECT_RENAME_LABEL);
        if (open) {
          open.click();
          stage = 1;
        }
      } else if (stage === 1) {
        // One frame for the sheet's own reset to put the project name in the box.
        stage = 2;
      } else if (stage === 2) {
        if (typed === undefined) return;
        const input = fieldFor(container, PROJECT_RENAME_NAME_LABEL);
        if (input && !input.disabled) {
          setNativeValue(input, typed);
          stage = 3;
        }
      } else if (stage === 3) {
        if (typed === undefined) return;
        const input = fieldFor(container, PROJECT_RENAME_NAME_LABEL);
        if (!input) return;
        if (input.value !== typed) {
          setNativeValue(input, typed);
        } else if (save) {
          const button = Array.from(container.querySelectorAll("button"))
            .find((item) => (item.textContent ?? "").trim() === PROJECT_RENAME_SAVE_LABEL
              && !item.disabled
              && item.getAttribute("aria-disabled") !== "true");
          if (button) {
            button.click();
            return;
          }
        } else {
          return;
        }
      } else {
        return;
      }
      if (tries < 300) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [rename, typed, save, state.state]);

  return <div ref={ref}>{children}</div>;
}

/** Presses the sample card's button, and answers its question, for the states that show what follows. */
function PreparedSample({ step, children }: { step: ProjectPageState["sample"]; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const container = ref.current;
    if (step === undefined || !container) return;
    let frame = 0;
    let tries = 0;
    let pressed = 0;
    const press = (inside: string) => {
      const found = Array.from(container.querySelectorAll<HTMLButtonElement>(inside))
        .find((button) => (button.textContent ?? "").trim() === SAMPLE_TAKE_OUT_LABEL);
      found?.click();
      if (found) pressed += 1;
    };
    const tick = () => {
      tries += 1;
      if (pressed === 0) press("button");
      else if (pressed === 1 && step === "taken out") press("dialog[open] button");
      if (tries < 300 && pressed < (step === "asked" ? 1 : 2)) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [step]);
  return <div ref={ref}>{children}</div>;
}

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => (
    <>
      <PreparedSample step={state.sample}>
      <PreparedRename state={state}>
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
      </PreparedRename>
      </PreparedSample>
      <SyncOnline online={isOnline(state)} />
    </>
  ),
}));
