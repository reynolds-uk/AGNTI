// The New job sheet in every state, drawn from the real component with made-up data.
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { NewJobSheet } from "../new-job.tsx";
import { startJob } from "../work-api.ts";
import type { NewJobForm } from "../new-job-model.ts";
import { JOB_STARTERS } from "../job-starters.ts";
import { forms, states } from "./new-job-data.ts";

type NewJobState = (typeof states)[number];

const AUTO_SUBMIT = new Set([
  "Title over the limit",
  "Title of only spaces",
  "Missing what to do",
  "Budget over the limit",
  "Sending",
  "Refused by the server",
]);

const START_FROM_NOTHING = new Set(["Empty"]);

function isOnline(state: NewJobState): boolean {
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

function fill(container: HTMLElement, form: NewJobForm): void {
  const title = controlFor(container, "Title");
  if (title) setNativeValue(title, form.title);
  const ask = controlFor(container, "What to do");
  if (ask) setNativeValue(ask, form.ask);
  const pounds = controlFor(container, "Most it may spend (£)");
  if (pounds) setNativeValue(pounds, form.pounds);
  if (form.lane === "build") {
    const build = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.trim() === "Build");
    build?.click();
  }
}

/** Drives the real sheet into the state's form, then submits it where that is the state. */
function PreparedSheet({ name, submit, starter, fromNothing }: {
  name: string;
  submit: boolean;
  starter?: string;
  fromNothing?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const form = forms[name];

  useEffect(() => {
    const container = ref.current;
    if (!container) return;
    if (starter) {
      const row = Array.from(container.querySelectorAll("button"))
        .find((button) => (button.textContent ?? "").includes(starter));
      row?.click();
      return;
    }
    if (fromNothing) {
      const row = Array.from(container.querySelectorAll("button"))
        .find((button) => (button.textContent ?? "").trim() === "Start from nothing");
      row?.click();
      return;
    }
    if (!form) return;
    fill(container, form);
    if (!submit) return;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        const start = Array.from(container.querySelectorAll("button"))
          .find((button) => (button.textContent ?? "").trim().startsWith("Start job"));
        start?.click();
      });
    });
    return () => {
      cancelAnimationFrame(first);
      if (second) cancelAnimationFrame(second);
    };
  }, [form, submit, starter, fromNothing]);

  return (
    <div ref={ref}>
      <NewJobSheet open onClose={() => {}} onStart={async (body) => { await startJob(body); }} />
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
      <PreparedSheet name={state.state} submit={AUTO_SUBMIT.has(state.state)}
        starter={state.state === "Starter chosen" ? JOB_STARTERS[0].name : undefined}
        fromNothing={START_FROM_NOTHING.has(state.state)} />
      <SyncOnline online={isOnline(state)} />
    </>
  ),
}));
