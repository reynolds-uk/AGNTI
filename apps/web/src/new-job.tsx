// The New job sheet: starters first, then the work. Research is a question, what it reads and, for notes, the notes and the person's word.
// Design: the sheet opens on a short list of starters, with Start from nothing as a quiet last row.
// Design: what a job reads is one choice, notes or the web, and never both; the web says what leaves before it is chosen.
// Design: research is numbered and spends nothing, so it has no money field; its title may be left blank.
// Design: the switch is off whenever the sheet opens or the notes change, and nothing but a press turns it on.
// Design: kind of work has a visible label and comes first, because it decides what the rest asks for.
// Design: a refused Start puts the focus on the first thing to put right, with its reason beside it.
// Design: offline is one quiet row rather than a large card, and Start job stays the only primary button.
// Design: Choose notes rises over this sheet on a phone; on a desk it stands beside it, or in its place where there is no room.
import { useEffect, useId, useReducer, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { CircleAlert } from "lucide-react";
import { ChooseNotesSheet } from "./lazy.tsx";
import { Sheet } from "./overlays.tsx";
import {
  Button, ErrorState, Field, ListGroup, ListRow, Segmented, cx, fieldBase, useOnline,
} from "./ui.tsx";
import {
  JOB_STARTERS,
  blankIn,
  starterFill,
  starterLine,
} from "./job-starters.ts";
import type { JobStarter } from "./job-starters.ts";
import { NotesToRead, PublicSwitch, StepLabel } from "./job-notes.tsx";
import { NOTES_SPEND_LINE, notesReducer, openNotes } from "./job-notes-model.ts";
import type { NotesAction } from "./job-notes-model.ts";
import { money } from "./dates.ts";
import {
  ASK_LABEL,
  BUILD_LINE,
  NEW_JOB_ERROR_REASON,
  QUESTION_LABEL,
  READS_LABEL,
  READS_NOTES,
  READS_WEB,
  READS_WEB_LINE,
  RESEARCH_AGAIN_LINE,
  RESEARCH_LINE,
  TITLE_HINT,
  checkNewJob,
  newJobAnnouncement,
  newJobCapLine,
  newJobSurface,
  poundsError,
  questionCount,
  questionLine,
} from "./new-job-model.ts";
import type { NewJobBody, NewJobErrors, NewJobForm, NewJobStart } from "./new-job-model.ts";
import { useWorkshopSetUp } from "./workshop-hook.ts";
import { newJobWorkshopLine } from "./workshop-model.ts";

/** Where the cursor goes when the sheet opens on a filled form: over the blank, or after the last word. */
function cursorFor(start: NewJobStart | undefined): { start: number; end: number } | null {
  if (start?.step !== "edit") return null;
  const end = start.form.ask.length;
  return blankIn(start.form.ask) ?? { start: end, end };
}

export function NewJobSheet({ open, onClose, onStart, initial, again = false }: {
  open: boolean;
  onClose: () => void;
  onStart: (body: NewJobBody) => Promise<void>;
  /** The step and values the sheet starts with each time it opens; without it, the starters. */
  initial?: NewJobStart;
  /** A finished job started again: the same sheet under its own name. */
  again?: boolean;
}) {
  const [stage, setStage] = useState<"choose" | "edit">(initial?.step ?? "choose");
  const [title, setTitle] = useState(initial?.form.title ?? "");
  const [ask, setAsk] = useState(initial?.form.ask ?? "");
  const [lane, setLane] = useState<NewJobForm["lane"]>(initial?.form.lane ?? "research");
  const [reads, setReads] = useState<"notes" | "web">(initial?.form.reads ?? "notes");
  const [pounds, setPounds] = useState(initial?.form.pounds ?? "");
  const [notes, tellNotes] = useReducer(notesReducer, initial?.form.notes, openNotes);
  const [choosing, setChoosing] = useState(false);
  const [errors, setErrors] = useState<NewJobErrors>(() => ({ ...(initial?.errors ?? {}) }));
  const [failure, setFailure] = useState<string | null>(initial?.failure ?? null);
  const [waiting, setWaiting] = useState(initial?.waiting ?? false);
  const [focusTick, setFocusTick] = useState(0);
  const [refusals, setRefusals] = useState(0);
  const formRef = useRef<HTMLDivElement>(null);
  const failureRef = useRef<HTMLDivElement>(null);
  const askRef = useRef<HTMLTextAreaElement>(null);
  const chooseRef = useRef<HTMLButtonElement>(null);
  const readsRef = useRef<HTMLDivElement>(null);
  const focusTarget = useRef(open ? cursorFor(initial) : null);
  const wasOpen = useRef(open);
  const askId = useId();
  const askBelow = `${askId}-below`;
  const online = useOnline();
  const form: NewJobForm = {
    title, ask, lane, pounds, reads, notes: notes.chosen, notesPublic: notes.saidPublic,
  };
  const state = newJobSurface({ online, starting: waiting, failure, form });
  const starting = state.kind === "loading";
  const research = lane === "research";
  const web = research && reads === "web";
  const count = research ? questionCount(ask) : null;
  const capLine = newJobCapLine(pounds);
  const workshopLine = newJobWorkshopLine(useWorkshopSetUp(open && online));

  const fill = (next: NewJobStart["form"] | undefined) => {
    setTitle(next?.title ?? "");
    setAsk(next?.ask ?? "");
    setLane(next?.lane ?? "research");
    setReads(next?.reads ?? "notes");
    setPounds(next?.pounds ?? "");
    tellNotes({ type: "open", chosen: next?.notes });
    setErrors({});
    setFailure(null);
  };

  const clear = () => {
    setStage(initial?.step ?? "choose");
    fill(initial?.form);
    setChoosing(false);
    setWaiting(false);
    focusTarget.current = null;
  };

  // Each opening and each closing starts the sheet afresh, so no draft and no word outlives it.
  useEffect(() => {
    if (wasOpen.current === open) return;
    wasOpen.current = open;
    clear();
    if (!open) return;
    focusTarget.current = cursorFor(initial);
    setFocusTick((tick) => tick + 1);
  }, [open]);

  useEffect(() => {
    if (stage !== "edit") return;
    const target = focusTarget.current;
    const field = askRef.current;
    if (!target || !field) return;
    focusTarget.current = null;
    field.focus();
    field.setSelectionRange(target.start, target.end);
  }, [stage, focusTick]);

  // A refused Start goes to the first thing to put right; the switch takes the focus on its own Off.
  useEffect(() => {
    if (refusals === 0) return;
    const wrong = formRef.current?.querySelector<HTMLElement>("[data-wrong]");
    if (!wrong) return;
    (wrong.matches("fieldset") ? wrong.querySelector<HTMLElement>('[aria-checked="true"]') : wrong)?.focus();
  }, [refusals]);

  useEffect(() => {
    if (failure !== null) failureRef.current?.scrollIntoView({ block: "nearest" });
  }, [failure]);

  const chooseStarter = (starter: JobStarter) => {
    const filled = starterFill(starter);
    fill(filled.form);
    focusTarget.current = { start: filled.blank.start, end: filled.blank.end };
    setFocusTick((tick) => tick + 1);
    setStage("edit");
  };

  const startFromNothing = () => {
    fill(undefined);
    focusTarget.current = { start: 0, end: 0 };
    setFocusTick((tick) => tick + 1);
    setStage("edit");
  };

  const close = () => {
    clear();
    onClose();
  };

  const edited = () => {
    if (failure !== null) setFailure(null);
  };

  const clearError = (...keys: (keyof NewJobErrors)[]) => {
    setErrors((prev) => {
      if (keys.every((key) => prev[key] === undefined)) return prev;
      const next = { ...prev };
      for (const key of keys) delete next[key];
      return next;
    });
  };

  const tell = (action: NotesAction) => {
    tellNotes(action);
    if (action.type === "say") clearError("notesPublic");
    else clearError("notes", "notesPublic");
    edited();
  };

  const changeAsk = (value: string) => {
    setAsk(research ? questionLine(value) : value);
    clearError("ask");
    edited();
  };

  // A question is one line, so Enter goes on to the next step instead of starting a new line.
  const askKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!research || event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    (chooseRef.current ?? readsRef.current?.querySelector<HTMLElement>('[aria-checked="true"]'))?.focus();
  };

  const changeLane = (next: NewJobForm["lane"]) => {
    if (starting || next === lane) return;
    setLane(next);
    setErrors({});
    tellNotes({ type: "unsay" });
    edited();
  };

  // Going to the web takes the word about the notes off again: it was given for a job that reads them.
  const changeReads = (next: "notes" | "web") => {
    if (starting || next === reads) return;
    setReads(next);
    clearError("notes", "notesPublic");
    tellNotes({ type: "unsay" });
    edited();
  };

  const changePounds = (value: string) => {
    setPounds(value);
    edited();
    setErrors((prev) => {
      if (prev.pounds === undefined) return prev;
      const next = { ...prev };
      const reason = poundsError(value);
      if (reason) next.pounds = reason;
      else delete next.pounds;
      return next;
    });
  };

  const blurPounds = () => {
    const reason = poundsError(pounds);
    setErrors((prev) => {
      const next = { ...prev };
      if (reason) next.pounds = reason;
      else delete next.pounds;
      return next;
    });
  };

  const submit = async () => {
    if (!online || waiting) return;
    const checked = checkNewJob(form);
    if (!checked.ok) {
      setErrors(checked.errors);
      setFailure(null);
      setRefusals((n) => n + 1);
      return;
    }
    setErrors({});
    setFailure(null);
    setWaiting(true);
    try {
      await onStart(checked.body);
    } catch (e) {
      setFailure(e instanceof Error && e.message ? e.message : NEW_JOB_ERROR_REASON);
    } finally {
      setWaiting(false);
    }
  };

  const offlineWhy = state.kind === "offline" ? state.why : undefined;
  // Under Build the sheet says that nothing can run it, whether or not a workshop is connected.
  // The line about connecting one would say it twice, and would promise that connecting one is enough.
  const showWorkshopLine = workshopLine !== null && (stage === "choose" || research);
  const showFooter = state.kind === "offline" || stage === "edit";
  const line = research ? (again ? RESEARCH_AGAIN_LINE : RESEARCH_LINE) : BUILD_LINE;
  const askName = research ? QUESTION_LABEL : ASK_LABEL;

  return (
    <>
      <Sheet open={open} title={again ? "Start again" : "New job"} onClose={close}
        footer={showFooter ? (
          <div className="flex w-full flex-col gap-2">
            <Button wide waiting={starting} disabled={state.kind === "offline"} why={offlineWhy}
              onClick={() => { void submit(); }}>
              Start job
              {offlineWhy && <span className="sr-only">{". "}{offlineWhy}</span>}
            </Button>
          </div>
        ) : undefined}>
        <p role="status" className="sr-only">{newJobAnnouncement(state)}</p>
        {state.kind === "offline" && (
          <ListGroup label="New job">
            <ListRow
              title={<span className="line-clamp-2 whitespace-normal break-words">{state.title}</span>}
              line={state.body} />
          </ListGroup>
        )}
        {state.kind !== "offline" && showWorkshopLine && (
          <p role="status" className="mb-4 break-words text-md text-text">{workshopLine}</p>
        )}
        {state.kind !== "offline" && stage === "choose" && (
          <div className="flex flex-col gap-4">
            <p className="text-md text-text-secondary">Pick a starter to fill in the form. You can change anything before you start.</p>
            <ListGroup label="Starters">
              {JOB_STARTERS.map((starter) => (
                <ListRow key={starter.id}
                  title={<span className="line-clamp-2 whitespace-normal break-words">{starter.name}</span>}
                  line={<span className="break-words">{starterLine(starter)}</span>}
                  onClick={() => chooseStarter(starter)} />
              ))}
            </ListGroup>
            <Button look="quiet" wide onClick={startFromNothing}>Start from nothing</Button>
          </div>
        )}
        {state.kind !== "offline" && stage === "edit" && (
          <div ref={formRef} className="flex flex-col gap-6">
            {state.kind === "error" && (
              <div ref={failureRef}>
                <ErrorState title={state.title} reason={state.reason} onRetry={() => { void submit(); }} />
              </div>
            )}
            <div className="flex flex-col">
              <span aria-hidden className="text-sm mb-2 font-medium text-text">Kind of work</span>
              <Segmented label="Kind of work" value={lane} onChange={changeLane}
                options={[{ value: "research", label: "Research" }, { value: "build", label: "Build" }]} />
              <p className="mt-2 break-words text-md text-text-secondary">{line}</p>
            </div>
            <div className="flex flex-col">
              {research
                ? <StepLabel n={1} figure={count}><label htmlFor={askId}>{askName}</label></StepLabel>
                : <label htmlFor={askId} className="text-sm mb-2 font-medium text-text">{askName}</label>}
              <textarea id={askId} ref={askRef} value={ask} disabled={starting}
                enterKeyHint={research ? "next" : undefined} onKeyDown={askKey}
                onChange={(e) => changeAsk(e.target.value)}
                aria-invalid={errors.ask ? true : undefined} data-wrong={errors.ask ? true : undefined}
                aria-describedby={errors.ask ? askBelow : undefined}
                className={cx(fieldBase, "py-2", research ? "min-h-20 resize-none" : "min-h-28",
                  errors.ask ? "border-danger hover:border-danger" : "border-border-control")} />
              {errors.ask && (
                <p id={askBelow} className="text-sm mt-1 flex items-center gap-1 text-danger">
                  <CircleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
                  <span className="min-w-0 break-words">{errors.ask}</span>
                </p>
              )}
            </div>
            {research && (
              <>
                <div ref={readsRef}>
                  <StepLabel n={2}>{READS_LABEL}</StepLabel>
                  <Segmented label={READS_LABEL} value={reads} onChange={changeReads}
                    options={[{ value: "notes", label: READS_NOTES }, { value: "web", label: READS_WEB }]} />
                  {web && <p className="mt-2 break-words text-sm text-text-secondary">{READS_WEB_LINE}</p>}
                </div>
                {!web && (
                  <NotesToRead n={3} state={notes} tell={tell} disabled={starting} error={errors.notes}
                    chooseRef={chooseRef} onChoose={() => setChoosing(true)} />
                )}
                {!web && notes.chosen.length > 0 && (
                  <PublicSwitch n={4} state={notes} tell={tell} disabled={starting} error={errors.notesPublic} />
                )}
              </>
            )}
            <Field label="Title" value={title} disabled={starting} hint={research ? TITLE_HINT : undefined}
              onChange={(e) => { setTitle(e.target.value); clearError("title"); edited(); }}
              error={errors.title} data-wrong={errors.title ? true : undefined} />
            {research ? (
              <div className="flex items-baseline justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-text">Most it may spend</p>
                  <p className="mt-1 break-words text-sm text-text-secondary">{NOTES_SPEND_LINE}</p>
                </div>
                <span className="shrink-0 font-mono tabular text-md text-text">{money(0)}</span>
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                <Field label="Most it may spend (£)" hint="Anything above £0 asks for your yes first."
                  inputMode="decimal" enterKeyHint="done" value={pounds} disabled={starting}
                  onChange={(e) => changePounds(e.target.value)} onBlur={blurPounds} error={errors.pounds}
                  data-wrong={errors.pounds ? true : undefined} />
                {capLine && <p className="text-md text-text-secondary">{capLine}</p>}
              </div>
            )}
          </div>
        )}
        {open && !showFooter && <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />}
      </Sheet>
      <ChooseNotesSheet open={open && choosing && !web} chosen={notes.chosen}
        onAdd={(note) => tell({ type: "add", note })} onTakeOut={(id) => tell({ type: "take-out", id })}
        onClose={() => setChoosing(false)} />
    </>
  );
}
