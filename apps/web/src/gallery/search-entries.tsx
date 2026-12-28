// The Search sheet in every state, drawn from the real component with made-up data.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { SearchPanel } from "../screens/Search.tsx";
import { searchStore } from "../search-model.ts";
import { queries, states } from "./search-data.ts";

type SearchState = (typeof states)[number];

const SHOULD_SUBMIT = new Set([
  "Searching",
  "Nothing found",
  "One result",
  "Twenty results",
  "Long titles",
  "Query past the limit",
  "Error",
]);

function isOnline(state: SearchState): boolean {
  return !Object.values(state.replies).some((reply) => "fail" in reply);
}

function setNativeValue(element: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

/** Clears any saved search, opens the real sheet and drives it into the state's query. */
function PreparedSearch({ state }: { state: SearchState }) {
  const ref = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const online = isOnline(state);
  const query = queries[state.state] ?? "";
  const submit = SHOULD_SUBMIT.has(state.state);

  useLayoutEffect(() => {
    searchStore.clear();
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  }, [ready, online]);

  useEffect(() => {
    if (!ready) return;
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
        if (query === "") return;
        const input = container.querySelector<HTMLInputElement>('input[type="search"]');
        if (input) {
          setNativeValue(input, query);
          stage = 1;
        }
      } else if (stage === 1) {
        if (!submit) return;
        const button = Array.from(container.querySelectorAll("button"))
          .find((item) => (item.textContent ?? "").trim() === "Find");
        if (button) {
          button.click();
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
  }, [ready, query, submit]);

  return (
    <div ref={ref}>
      {ready && <SearchPanel open onClose={() => {}} />}
    </div>
  );
}

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => <PreparedSearch state={state} />,
}));
