// The factory picker: with two or more factories it sits under the sheet's title,
// shows the chosen factory's name and line, and opens the list with a tick on the chosen one.
import { useId, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { moreFactoriesWords } from "./factories-model.ts";
import type { FactoriesView } from "./factories-model.ts";
import { ListGroup, ListRow, cx } from "./ui.tsx";

export const FACTORY_PICKER_LABEL = "Factories";

export function FactoryPicker({ view, onChoose }: {
  view: FactoriesView;
  onChoose: (name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  if (!view.picker) return null;
  const chosen = view.factories.find((factory) => factory.name === view.chosen) ?? view.factories[0];
  if (!chosen) return null;
  const moreWords = moreFactoriesWords(view.more);

  const choose = (name: string) => {
    onChoose(name);
    setOpen(false);
  };

  return (
    <div
      className="mb-4 flex flex-col gap-2"
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-tap w-full items-center gap-3 rounded-control border border-border bg-surface px-4 py-3 text-left transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2"
      >
        <span className="min-w-0 flex-1">
          <span className="block break-words text-md text-text">{chosen.name}</span>
          <span className="block break-words text-sm text-text-secondary">{chosen.line}</span>
        </span>
        <ChevronDown
          aria-hidden
          className={cx(
            "size-4 shrink-0 text-text-tertiary transition-transform duration-fast ease-out",
            open && "rotate-180",
          )}
          strokeWidth={1.75}
        />
      </button>
      {open && (
        <div id={listId}>
          <ListGroup label={FACTORY_PICKER_LABEL}>
            {view.factories.map((factory) => (
              <ListRow
                key={factory.name}
                title={<span className="break-words">{factory.name}</span>}
                line={<span className="break-words">{factory.line}</span>}
                selected={factory.name === view.chosen}
                trailing={factory.name === view.chosen ? (
                  <>
                    <Check aria-hidden className="size-4 shrink-0 text-accent" strokeWidth={1.75} />
                    <span className="sr-only">Chosen</span>
                  </>
                ) : undefined}
                onClick={() => choose(factory.name)}
              />
            ))}
          </ListGroup>
        </div>
      )}
      {moreWords !== null && <p className="text-sm text-text-secondary">{moreWords}</p>}
      {view.problem !== null && (
        <p className="break-words text-sm text-text-secondary">{view.problem}</p>
      )}
    </div>
  );
}
