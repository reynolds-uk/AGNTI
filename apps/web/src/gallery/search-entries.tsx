// The Search sheet in every state, drawn from the real component with made-up data.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { SearchPanel } from "../screens/Search.tsx";
import { searchStore } from "../search-model.ts";
import { recentSearchStore } from "../search-filters-model.ts";
import { filterTargets, keptSearch, queries, recentSearches, states } from "./search-data.ts";

type SearchState = (typeof states)[number];

const SHOULD_SUBMIT = new Set([
  "Searching",
  "Nothing found",
  "One result",
  "Twenty results",
  "Project found by name",
  "Narrowed to decisions",
  "Narrowed to a project",
  "Long titles",
  "Query past the limit",
  "Error",
]);

const TARGET_FILTER: Record<string, string> = Object.fromEntries(
  Object.entries(filterTargets).map(([name, target]) => [name, target.chip]),
);

function isOnline(state: SearchState): boolean {
  return !Object.values(state.replies).some((reply) => "fail" in reply);
}

function setNativeValue(element: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

/** Sets or clears the saved search, opens the real sheet and drives it into the state's query. */
function PreparedSearch({ state }: { state: SearchState }) {
  const ref = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const online = isOnline(state);
  const query = queries[state.state] ?? "";
  const submit = SHOULD_SUBMIT.has(state.state);

  useLayoutEffect(() => {
    if (state.state === "Last search kept") {
      searchStore.save(keptSearch.query, keptSearch.hits);
    } else {
      searchStore.clear();
    }
    recentSearchStore.clear();
    if (state.state === "Recent searches") {
      for (const query of [...recentSearches].reverse()) recentSearchStore.add(query);
    }
    setReady(true);
  }, [state.state]);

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
    let openedProject = false;
    let cancelled = false;
    const projectTarget = (filterTargets[state.state]?.selection.projects.length ?? 0) > 0;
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
          stage = TARGET_FILTER[state.state] ? 2 : 3;
        }
      } else if (stage === 2) {
        const target = TARGET_FILTER[state.state];
        if (!target) return;
        const buttons = Array.from(container.querySelectorAll("button"));
        const chip = buttons
          .find((item) => (item.textContent ?? "").replace(/\s+/g, " ").trim().startsWith(target));
        if (chip) {
          chip.click();
          return;
        }
        if (projectTarget && !openedProject) {
          const opener = buttons
            .find((item) => (item.textContent ?? "").replace(/\s+/g, " ").trim().startsWith("Project"));
          if (opener) {
            openedProject = true;
            opener.click();
            return;
          }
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
  }, [ready, query, submit, state.state]);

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
