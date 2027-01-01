// The part of the Bring in notes sheet that shows which project each note goes to, and lets the owner move them.
// Design: what nobody could place stands first, because it is the one thing that waits for the owner. The rest can be left as it is.
// Design: a project opens in its place in the list, so the owner never loses where they were.
import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { BringInFile } from "../../../packages/shared/src/bring-in.ts";
import type { Placed, Sorting } from "../../../packages/shared/src/bring-in-sort.ts";
import { Button, Field, ListGroup, ListRow, Segmented, cx, fieldBase } from "./ui.tsx";
import * as S from "./bring-in-sort-model.ts";

const LIFE = [{ value: "work" as const, label: "Work" }, { value: "personal" as const, label: "Personal" }];
const FIRST_NOTES = 6;

function ProjectSelect({ label, hidden, value, sorting, onChange, disabled }: {
  label: string; hidden?: boolean; value: string; sorting: Sorting; onChange: (to: string) => void; disabled: boolean;
}) {
  const id = useId();
  const homes = [...sorting.homes.values()].filter((h) => h.key !== S.TO_SORT.key && (h.key === value || h.name.trim() !== "")).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="flex flex-col">
      <label htmlFor={id} className={hidden ? "sr-only" : "mb-2 block text-sm font-medium text-text"}>{label}</label>
      <select id={id} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}
        className={cx(fieldBase, "h-tap border-border-control active:bg-surface-selected")}>
        {homes.map((h) => <option key={h.key} value={h.key}>{h.name.trim() === "" ? S.SORT_NEW : h.id === null ? `${h.name} (new)` : h.name}</option>)}
        <option value={S.NEW}>{`${S.SORT_NEW}…`}</option>
        <option value={S.TO_SORT.key}>{S.TO_SORT.name}</option>
        <option value={S.OUT}>{S.SORT_LEAVE_OUT}</option>
      </select>
    </div>
  );
}

export function SortedNotes({ sorting, groups, reports, onSorting, disabled }: {
  sorting: Sorting; groups: readonly S.Group[];
  /** What the record said of each project's notes, by its key. */
  reports: ReadonlyMap<string, readonly BringInFile[]>;
  onSorting: (to: Sorting) => void; disabled: boolean;
}) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const opened = useRef<HTMLLIElement>(null);
  // Opened at the foot of the sheet, it would stand out of sight.
  useEffect(() => { if (openKey !== null) opened.current?.previousElementSibling?.scrollIntoView({ block: "start" }); }, [openKey]);
  // A project made here is open and waits for its name.
  const moveTo = (what: { at: number } | { from: string }, to: string): void => {
    if (to !== S.NEW) { onSorting(S.move(sorting, what, to)); if ("from" in what) setOpenKey(null); return; }
    const made = S.moveToNew(sorting, what);
    onSorting(made.sorting);
    setOpenKey(made.key);
  };
  useEffect(() => { if (openKey?.startsWith(S.NEW)) opened.current?.querySelector("input")?.focus({ preventScroll: true }); }, [openKey]);
  return (
    <ListGroup label="Projects">
      {groups.map((g) => {
        const { home } = g, isOpen = openKey === home.key, toSort = home.key === S.TO_SORT.key, count = S.comesIn(g, reports);
        const shown = all ? g.notes : g.notes.slice(0, FIRST_NOTES);
        return [
          <ListRow key={home.key} title={home.name.trim() === "" ? S.SORT_NEW : home.name} line={S.groupLine(g, S.joins(sorting, home), reports.get(home.key) ?? [])}
            onClick={() => { setOpenKey(isOpen ? null : home.key); setAll(false); }}
            trailing={(
              <>
                <span className="font-mono tabular text-md text-text">{count.toLocaleString("en-GB")}<span className="sr-only">{`${count === 1 ? " note" : " notes"}, ${isOpen ? "open" : "closed"}`}</span></span>
                {isOpen ? <ChevronDown aria-hidden className="size-4 text-text-tertiary" strokeWidth={1.75} /> : <ChevronRight aria-hidden className="size-4 text-text-tertiary" strokeWidth={1.75} />}
              </>
            )} />,
          isOpen && (
            <li ref={opened} key={`${home.key}-open`} className="list-row flex flex-col gap-4 bg-surface-selected p-4">
              {home.id === null && !toSort && (
                <>
                  <Field label="Name of the project" value={home.name} disabled={disabled} autoComplete="off" onChange={(event) => onSorting(S.change(sorting, home.key, { name: event.target.value }))} />
                  <Segmented label="Part of your life" value={home.life} options={LIFE} onChange={(life) => onSorting(S.change(sorting, home.key, { life }))} />
                </>
              )}
              <ProjectSelect label={S.SORT_MOVE_ALL} value={home.key} sorting={sorting} disabled={disabled}
                onChange={(to) => moveTo({ from: home.key }, to)} />
              <ul className="flex flex-col gap-4">
                {shown.map(({ at, note }) => (
                  <li key={at} className="flex flex-col gap-2 border-t border-border pt-4">
                    <span className="line-clamp-4 break-words text-md text-text">{note.text}</span>
                    <ProjectSelect hidden label={S.SORT_MOVE_ONE} value={home.key} sorting={sorting} disabled={disabled} onChange={(to) => moveTo({ at }, to)} />
                  </li>
                ))}
              </ul>
              {shown.length < g.notes.length && <div className="flex justify-end"><Button look="quiet" onClick={() => setAll(true)}>{`Show all ${g.notes.length.toLocaleString("en-GB")} notes`}</Button></div>}
            </li>
          ),
        ];
      })}
    </ListGroup>
  );
}

/** Notes that say what the record has, or nearly, each with what stands there, and whether they come in. */
export function LikeNotes({ notes, title, label, keep, onKeep }: { notes: readonly Placed[]; title: string; label: string; keep: boolean; onKeep: (keep: boolean) => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? notes : notes.slice(0, 3);
  return (
    <div className="flex flex-col gap-3">
      <h4 className="text-md font-medium text-text">{title}</h4>
      <ul className="flex flex-col gap-3">
        {shown.map((n, i) => (
          <li key={i} className="flex flex-col">
            <span className="line-clamp-3 break-words text-md text-text">{n.text}</span>
            <span className="line-clamp-3 break-words text-sm text-text-secondary">{`You have: ${n.like?.text ?? ""}`}</span>
          </li>
        ))}
      </ul>
      {shown.length < notes.length && <div className="flex justify-end"><Button look="quiet" onClick={() => setAll(true)}>{`Show all ${notes.length.toLocaleString("en-GB")}`}</Button></div>}
      <Segmented label={label} value={keep ? "keep" : "out"} options={[{ value: "keep" as const, label: "Bring them in" }, { value: "out" as const, label: "Leave them out" }]} onChange={(v) => onKeep(v === "keep")} />
    </div>
  );
}
