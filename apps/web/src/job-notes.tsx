// The notes a research job reads: choosing them in the New job sheet, and what a job was given.
// Design: the three things a person does are numbered in mono; everything else on the sheet stays quiet.
// Design: a chosen note is a row that shows the whole note in place, beside a 44 px button that takes it out.
// Design: the switch is the app's own Off and On choice, never a box a browser could tick again by itself.
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode, Ref } from "react";
import { ChevronDown, CircleAlert, Plus, X } from "lucide-react";
import { getItem } from "./item-api.ts";
import { openItem } from "./item-reader.tsx";
import type { AnswerQuote } from "./job-answer-model.ts";
import {
  GIVEN_LABEL,
  NOTES_CHOOSE_LINE,
  NOTES_LABEL,
  NOTES_ONLY_LINE,
  NOTES_PUBLIC_HINT,
  NOTES_PUBLIC_LABEL,
  NOTES_SAY_AGAIN,
  NOTE_READING,
  NOTE_UNREAD,
  NOTE_WHOLE,
  chooseLabel,
  givenRow,
  notesAnnouncement,
  notesCount,
  takeOutLabel,
} from "./job-notes-model.ts";
import type { ChosenNote, GivenNote, NotesAction, NotesState } from "./job-notes-model.ts";
import { ListGroup, SectionHeader, Segmented, cx } from "./ui.tsx";

/** The small line over one of the sheet's three steps: its number, its name and, at the end, a figure. */
export function StepLabel({ n, children, figure }: { n: number; children: ReactNode; figure?: ReactNode }) {
  return (
    <div className="mb-2 flex items-baseline gap-2 text-sm font-medium text-text">
      <span aria-hidden className="font-mono tabular text-text-tertiary">{n}</span>
      <span className="min-w-0 flex-1">{children}</span>
      {figure && <span className="shrink-0 font-mono tabular text-text-tertiary">{figure}</span>}
    </div>
  );
}

function Wrong({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="mt-2 flex items-start gap-1 text-sm text-danger">
      <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}

const ROW = "text-left transition-colors duration-fast ease-out enabled:hover:bg-surface-hover enabled:active:bg-surface-selected focus-visible:-outline-offset-2 disabled:cursor-not-allowed";

/**
 * One chosen note. Pressing it shows the whole note in place, so the word that it is public can be given about
 * what it says. The words are read for this row alone and are never kept: the item reader would keep a copy.
 */
function ChosenRow({ note, disabled, onTakeOut }: {
  note: ChosenNote;
  disabled: boolean;
  onTakeOut: () => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const toggle = async () => {
    setOpen(!open);
    if (open || words !== null) return;
    setFailure(null);
    try {
      setWords((await getItem(note.id)).item.text);
    } catch (cause) {
      setFailure(cause instanceof Error && cause.message ? cause.message : NOTE_UNREAD);
    }
  };

  // A note whose first line is all of it has nothing more to show below.
  const whole = words !== null && words.trim() !== note.title;
  const about = (
    <>
      <span className={cx("break-words text-md", !open && "line-clamp-2", note.gone ? "text-text-secondary" : "text-text")}>{note.title}</span>
      <span className="flex items-center gap-1 text-sm text-text-secondary">
        <span className="min-w-0 break-words">
          {note.kindWords !== "" && <>{note.kindWords} · </>}
          <span className="font-mono tabular">item {note.id}</span>
        </span>
        {!note.gone && (
          <ChevronDown aria-hidden strokeWidth={1.75}
            className={cx("size-4 shrink-0 transition-transform duration-fast ease-out", open && "rotate-180")} />
        )}
      </span>
      {note.problem !== null && <span className="block break-words text-sm text-danger">{note.problem}</span>}
    </>
  );
  return (
    <li className="list-row">
      <div className="flex items-stretch gap-2 pr-1">
        {note.gone ? <div className="min-w-0 flex-1 py-3 pl-4 pr-2">{about}</div> : (
          <button type="button" disabled={disabled} aria-expanded={open} aria-controls={open && (whole || words === null) ? id : undefined}
            onClick={() => { void toggle(); }} className={cx(ROW, "min-h-tap min-w-0 flex-1 py-3 pl-4 pr-2")}>
            {about}
          </button>
        )}
        <button type="button" data-take-out aria-label={takeOutLabel(note)} title="Take out" disabled={disabled}
          onClick={onTakeOut}
          className={cx(ROW, "flex min-h-tap min-w-tap shrink-0 items-center justify-center self-center rounded-control text-text-secondary enabled:hover:text-text disabled:text-text-disabled")}>
          <X aria-hidden className="size-5" strokeWidth={1.75} />
        </button>
      </div>
      {open && (whole || words === null) && (
        <div id={id} className="px-4 pb-3 text-md text-text-secondary">
          {failure !== null ? <p role="alert" className="break-words">{failure}</p>
            : words === null ? <p role="status">{NOTE_READING}</p>
              : (
                <div role="region" aria-label={NOTE_WHOLE} tabIndex={0}
                  className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words border-l-2 border-border-strong pl-3 focus-visible:-outline-offset-2">
                  {words}
                </div>
              )}
        </div>
      )}
    </li>
  );
}

/** Step 2: the notes chosen so far, each with a button to take it out, and the row that opens the picker. */
export function NotesToRead({ n, state, tell, disabled, error, chooseRef, onChoose }: {
  n: number;
  state: NotesState;
  tell: (action: NotesAction) => void;
  disabled: boolean;
  error?: string;
  chooseRef: Ref<HTMLButtonElement>;
  onChoose: () => void;
}) {
  const id = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const takenAt = useRef<number | null>(null);
  const none = state.chosen.length === 0;

  // Taking a note out takes its button away, so the focus goes to the next one, or to Choose notes.
  useEffect(() => {
    const at = takenAt.current;
    if (at === null) return;
    takenAt.current = null;
    const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? [];
    const takeOut = Array.from(buttons).filter((button) => button.hasAttribute("data-take-out"));
    (takeOut[Math.min(at, takeOut.length - 1)] ?? buttons[buttons.length - 1])?.focus();
  }, [state.chosen]);

  return (
    <div ref={listRef}>
      <p role="status" className="sr-only">{notesAnnouncement(state)}</p>
      <StepLabel n={n} figure={none ? undefined : notesCount(state.chosen.length)}>{NOTES_LABEL}</StepLabel>
      <ListGroup label={NOTES_LABEL}>
        {state.chosen.map((note, index) => (
          <ChosenRow key={note.id} note={note} disabled={disabled}
            onTakeOut={() => {
              takenAt.current = index;
              tell({ type: "take-out", id: note.id });
            }} />
        ))}
        <li className="list-row">
          <button ref={chooseRef} type="button" disabled={disabled} onClick={onChoose}
            data-wrong={error ? true : undefined} aria-describedby={error ? `${id}-wrong` : none ? `${id}-line` : undefined}
            className={cx(ROW, "flex min-h-tap w-full items-center gap-3 px-4 py-3 disabled:text-text-disabled")}>
            <Plus aria-hidden className="size-5 shrink-0 text-text-secondary" strokeWidth={1.75} />
            <span className="min-w-0 flex-1">
              <span className="block break-words text-md">{chooseLabel(state.chosen.length)}</span>
              {none && <span className="block break-words text-sm text-text-secondary">{NOTES_CHOOSE_LINE}</span>}
            </span>
          </button>
        </li>
      </ListGroup>
      {error && <Wrong id={`${id}-wrong`}>{error}</Wrong>}
      {none && !error && (
        <p id={`${id}-line`} className="mt-2 break-words text-sm text-text-secondary">{NOTES_ONLY_LINE}</p>
      )}
    </div>
  );
}

/** Step 3: the person's own word. It is drawn only once there are notes for the word to be about. */
export function PublicSwitch({ n, state, tell, disabled, error }: {
  n: number;
  state: NotesState;
  tell: (action: NotesAction) => void;
  disabled: boolean;
  error?: string;
}) {
  const id = useId();
  return (
    <div>
      <StepLabel n={n}>{NOTES_PUBLIC_LABEL}</StepLabel>
      <fieldset disabled={disabled} data-wrong={error ? true : undefined}
        aria-describedby={error ? `${id}-wrong ${id}-hint` : `${id}-hint`}
        className={cx("m-0 min-w-0 border-0 p-0", disabled && "[&_button]:cursor-not-allowed [&_button]:text-text-disabled")}>
        <Segmented label={NOTES_PUBLIC_LABEL} value={state.saidPublic ? "on" : "off"}
          onChange={(value: "off" | "on") => { if (!disabled) tell({ type: "say", isPublic: value === "on" }); }}
          options={[{ value: "off", label: "Off" }, { value: "on", label: "On" }]} />
      </fieldset>
      {error && <Wrong id={`${id}-wrong`}>{error}</Wrong>}
      <p id={`${id}-hint`} className="mt-2 break-words text-sm text-text-secondary">
        {state.takenOff && !error && <span className="text-text">{NOTES_SAY_AGAIN} </span>}
        {NOTES_PUBLIC_HINT}
      </p>
    </div>
  );
}

/** What a job was given: each note opens, with what the answer quotes from it. One changed or gone since says so. */
export function GivenNotes({ given, quotes = [] }: { given: readonly GivenNote[]; quotes?: readonly AnswerQuote[] }) {
  if (given.length === 0) return null;
  return (
    <section aria-label={GIVEN_LABEL}>
      <SectionHeader title={GIVEN_LABEL} count={given.length} />
      <ListGroup label={GIVEN_LABEL}>
        {given.map((note) => {
          const row = givenRow(note);
          const words = (
            <>
              <span className={cx("line-clamp-2 break-words text-md", row.canOpen ? "text-text" : "text-text-secondary")}>
                {row.title}
              </span>
              <span className="block break-words text-sm text-text-secondary">
                {row.kindWords !== "" && <>{row.kindWords} · </>}
                <span className="font-mono tabular">{row.name}</span>
              </span>
              {row.since !== null && <span className="block break-words text-sm text-text-secondary">{row.since}</span>}
              {quotes.filter((quote) => quote.itemId === row.id).map((quote) => (
                <span key={quote.n} className="mt-2 flex items-baseline gap-2 text-sm text-text-secondary">
                  <span className="shrink-0 font-mono tabular text-text-tertiary">{quote.n}</span>
                  <span className="min-w-0 break-words">“{quote.quote}”</span>
                </span>
              ))}
            </>
          );
          return (
            <li key={row.id} className="list-row">
              {row.canOpen ? (
                <button type="button" onClick={() => openItem(row.id)} className={cx(ROW, "min-h-tap w-full px-4 py-3")}>
                  {words}
                </button>
              ) : <div className="min-h-tap px-4 py-3">{words}</div>}
            </li>
          );
        })}
      </ListGroup>
    </section>
  );
}
