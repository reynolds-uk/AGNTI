// Schedules, model rules and workers in every state, drawn from the real components with made-up data.
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { SchedulesSection } from "../schedules.tsx";
import { ModelRules } from "../rules.tsx";
import { Workers } from "../workers.tsx";
import { addForm, invalidForm, openedScheduleTitle, states } from "./settings-data.ts";

type SettingsState = (typeof states)[number];
type AddMode = "ready" | "refused" | "saving" | "problems" | "offline";

function isOnline(state: SettingsState): boolean {
  return !Object.values(state.replies).some((reply) => "fail" in reply);
}

function setNativeValue(element: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = element instanceof HTMLTextAreaElement
    ? HTMLTextAreaElement.prototype
    : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  setter?.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

function controlFor(
  container: HTMLElement,
  label: string,
): HTMLInputElement | HTMLTextAreaElement | null {
  const labels = Array.from(container.querySelectorAll("label"));
  const found = labels.find((item) => item.textContent?.trim() === label);
  const id = found?.htmlFor;
  if (!id) return null;
  return container.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[id="${id}"]`);
}

function addMode(state: SettingsState): AddMode | null {
  if (state.surface !== "Schedules") return null;
  switch (state.state) {
    case "Ready to add":
      return "ready";
    case "Save refused":
      return "refused";
    case "Saving a schedule":
      return "saving";
    case "Form problems":
      return "problems";
    case "Add sheet offline":
      return "offline";
    default:
      return null;
  }
}

/** Opens the real add sheet and fills in the made-up form for the state it shows. */
function PreparedAddForm({ mode }: { mode: AddMode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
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
          .find((button) => (button.textContent ?? "").trim() === "Add a schedule");
        if (open) {
          open.click();
          stage = 1;
        }
      } else if (stage === 1) {
        if (mode === "offline") {
          window.dispatchEvent(new Event("offline"));
          stage = 4;
          return;
        }
        const title = controlFor(container, "Title");
        const ask = controlFor(container, "What to do");
        const budget = controlFor(container, "Budget in pounds");
        const rule = controlFor(container, "Rule");
        if (title && ask && budget && rule) {
          const form = mode === "problems" ? invalidForm : addForm;
          setNativeValue(title, form.title);
          setNativeValue(ask, form.ask);
          setNativeValue(budget, form.budget);
          setNativeValue(rule, form.rule);
          stage = 2;
        }
      } else if (stage === 2) {
        if (mode === "ready") {
          stage = 4;
          return;
        }
        const submit = Array.from(container.querySelectorAll("button"))
          .find((button) => (button.textContent ?? "").trim() === "Add schedule");
        if (submit) {
          submit.click();
          stage = 3;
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
      if (mode === "offline") window.dispatchEvent(new Event("online"));
    };
  }, [mode]);

  return (
    <div ref={ref}>
      <SchedulesSection />
    </div>
  );
}

/** Opens the first schedule row so the gallery shows the opened schedule sheet. */
function PreparedScheduleSheet() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = ref.current;
    if (!container) return;
    let frame = 0;
    let tries = 0;
    let cancelled = false;
    const tick = () => {
      if (cancelled) return;
      tries += 1;
      const row = Array.from(container.querySelectorAll("button"))
        .find((button) => (button.textContent ?? "").includes(openedScheduleTitle));
      if (row) {
        row.click();
        return;
      }
      if (tries < 300) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div ref={ref}>
      <SchedulesSection />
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

function componentFor(state: SettingsState): ReactNode {
  if (state.surface === "Model rules") return <ModelRules />;
  if (state.surface === "Workers") return <Workers />;
  if (state.state === "A schedule, opened") return <PreparedScheduleSheet />;
  const mode = addMode(state);
  if (mode) return <PreparedAddForm mode={mode} />;
  return <SchedulesSection />;
}

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => (
    <>
      {componentFor(state)}
      {state.state !== "Add sheet offline" && <SyncOnline online={isOnline(state)} />}
    </>
  ),
}));
