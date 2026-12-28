// The Bring in notes sheet: choose files, see what comes in, say where it goes, and bring it in.
// Design: one primary button at the foot, whose words are the next thing to do: choose, bring in, see them.
// Design: nothing is kept until the sheet has said how many notes come in and what is left out, and why.
// Design: files are chosen on a phone and on a desk, and can also be dropped anywhere while the sheet is open.
// Design: the files' words live in this component alone and go when it closes; the browser's storage never has them.
import { useEffect, useId, useRef, useState } from "react";
import { api } from "./api.ts";
import type { BringInReply, Project } from "./api.ts";
import { openAddress } from "./address.ts";
import { projectPageAddress } from "./project-page-model.ts";
import { ConfidentialSwitch } from "./capture.tsx";
import { openItem } from "./item-reader.tsx";
import { Sheet } from "./overlays.tsx";
import {
  Button, Card, ErrorState, Field, ListGroup, ListRow, Segmented, SkeletonRows, cx, fieldBase, useDesk, useOnline,
  useShowSkeleton,
} from "./ui.tsx";
import * as M from "./bring-in-model.ts";
import type { Chosen, PickedFile, Place } from "./bring-in-model.ts";

const LIFE = [
  { value: "work" as const, label: "Work" },
  { value: "personal" as const, label: "Personal" },
];

type Problem = { kind: "too-much" | "read" | "save"; reason: string };

export function BringInSheet({ open, onClose, projectId = null, onSaved, files }: {
  open: boolean;
  onClose: () => void;
  /** The project already chosen when the sheet is opened from that project's own page. */
  projectId?: number | null;
  onSaved?: () => void;
  /** Files chosen before the sheet opens, for the gallery's states. */
  files?: readonly PickedFile[];
}) {
  const online = useOnline();
  const desk = useDesk();
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [busy, setBusy] = useState<"reading" | "saving" | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [saved, setSaved] = useState<(BringInReply & { confidential: boolean }) | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [place, setPlace] = useState<Place>(() => M.firstPlace(projectId, "", []));
  const [confidential, setConfidential] = useState(false);
  const [over, setOver] = useState(false);
  const [all, setAll] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const refusal = useRef<HTMLParagraphElement>(null);
  const picked = useRef<readonly PickedFile[]>([]);
  const ticket = useRef(0);
  const selectId = useId();
  const showSkeleton = useShowSkeleton(busy === "reading");

  const reset = () => {
    ticket.current += 1;
    picked.current = [];
    setChosen(null);
    setBusy(null);
    setProblem(null);
    setSaved(null);
    setConfidential(false);
    setAll(false);
    setOver(false);
  };

  const read = async (list: readonly PickedFile[]) => {
    if (list.length === 0 || busy === "saving") return;
    const mine = ++ticket.current;
    picked.current = list;
    setSaved(null);
    setChosen(null);
    setAll(false);
    const tooMuch = M.tooMuchWords(list);
    setProblem(tooMuch === null ? null : { kind: "too-much", reason: tooMuch });
    if (tooMuch !== null) { setBusy(null); return; }
    setBusy("reading");
    try {
      const here = await M.readChosen(list);
      const checked = here.files.length === 0 ? here : M.withReports(here, (await api.checkNotes(here.files)).files);
      const known = await api.projects().then((reply) => reply.projects).catch(() => projects);
      if (mine !== ticket.current) return;
      setProjects(known);
      setPlace((before) => ({
        ...M.firstPlace(projectId, M.suggestedName(checked.reports), known),
        life: before.life,
      }));
      setChosen(checked);
    } catch (error) {
      if (mine !== ticket.current) return;
      const tooLarge = (error as { status?: number }).status === 413;
      setProblem({
        kind: tooLarge ? "too-much" : "read",
        reason: error instanceof Error && error.message !== "" ? error.message : M.BRING_IN_FAILED_REASON,
      });
    } finally {
      if (mine === ticket.current) setBusy(null);
    }
  };
  const readRef = useRef(read);
  useEffect(() => { readRef.current = read; });

  useEffect(() => {
    if (!open) return;
    reset();
    if (files) void readRef.current(files);
    // A file dropped beside the sheet would otherwise open in place of the app.
    const carriesFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") === true;
    const drag = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      setOver(event.type === "dragover");
    };
    const drop = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      setOver(false);
      if (navigator.onLine) void readRef.current(Array.from(event.dataTransfer?.files ?? []));
    };
    window.addEventListener("dragover", drag);
    window.addEventListener("dragleave", drag);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", drag);
      window.removeEventListener("dragleave", drag);
      window.removeEventListener("drop", drop);
      reset();
    };
  }, [open]);

  // The button that was pressed is gone once there is something to read, so the summary takes the focus.
  useEffect(() => { if (chosen !== null || saved !== null) heading.current?.focus(); }, [chosen, saved]);

  useEffect(() => { if (problem?.kind === "save") refusal.current?.scrollIntoView({ block: "nearest" }); }, [problem]);

  const notes = chosen === null ? 0 : M.notesIn(chosen.reports);
  const taken = place.projectId === null ? M.projectNamed(projects, place.name) : null;
  const why = !online ? M.BRING_IN_OFFLINE_WHY : busy === "saving" ? M.BRING_IN_SAVING_WHY : M.placeWhy(place) ?? undefined;

  const bringIn = async () => {
    if (chosen === null || notes === 0 || why !== undefined) return;
    setBusy("saving");
    setProblem(null);
    try {
      const into = place.projectId ?? taken?.id ?? null;
      const reply = await api.bringIn({
        files: chosen.files,
        confidential,
        ...(into === null ? { projectName: place.name.trim(), life: place.life } : { projectId: into }),
      });
      picked.current = [];
      setChosen(null);
      setSaved({ ...reply, confidential });
      onSaved?.();
    } catch (error) {
      setProblem({
        kind: "save",
        reason: error instanceof Error && error.message !== "" ? error.message : M.BRING_IN_FAILED_REASON,
      });
    } finally {
      setBusy(null);
    }
  };

  const choose = () => input.current?.click();
  const see = () => {
    if (saved === null) return;
    const { confidential: hidden, firstId, projectId: into } = saved;
    onClose();
    if (hidden && firstId !== null) openItem(firstId);
    else if (into !== null) openAddress(projectPageAddress(into));
  };

  const ready = chosen !== null && notes > 0;
  const chooseButton = (look: "primary" | "secondary", label: string) => (
    <Button look={look} wide={!desk} onClick={choose} disabled={!online || busy !== null}
      why={!online ? M.BRING_IN_OFFLINE_WHY : busy === "saving" ? M.BRING_IN_SAVING_WHY : busy === "reading" ? M.BRING_IN_READING_LABEL : undefined}>
      {label}
    </Button>
  );
  const footer = saved !== null ? (
    <>
      {saved.notes > 0
        ? <Button wide={!desk} onClick={see}>{saved.confidential ? M.BRING_IN_OPEN_FIRST_LABEL : M.BRING_IN_SEE_LABEL}</Button>
        : <Button wide={!desk} onClick={onClose}>{M.BRING_IN_CLOSE_LABEL}</Button>}
      {chooseButton("secondary", M.BRING_IN_MORE_LABEL)}
    </>
  ) : ready ? (
    <>
      <Button wide={!desk} waiting={busy === "saving"} disabled={why !== undefined} why={why} onClick={() => { void bringIn(); }}>
        {M.bringInLabel(notes)}
        {why !== undefined && <span className="sr-only">{". "}{why}</span>}
      </Button>
      {chooseButton("secondary", M.BRING_IN_CHOOSE_AGAIN_LABEL)}
    </>
  ) : chooseButton("primary", chosen === null && problem === null ? M.BRING_IN_CHOOSE_LABEL : M.BRING_IN_CHOOSE_AGAIN_LABEL);

  const reports = chosen?.reports ?? [];
  const shown = all ? reports : reports.slice(0, M.BRING_IN_SHOWN);
  const leftOut = M.leftOutWords(reports);
  const start = chosen === null && saved === null && busy !== "reading" && problem === null;

  return (
    <Sheet open={open} title={M.BRING_IN_TITLE} onClose={onClose} footer={footer}>
      <p role="status" className="sr-only">
        {busy === "reading" ? M.BRING_IN_READING_LABEL
          : saved !== null ? `${M.savedWords(saved.notes, saved.projectName)} ${M.savedLine(saved.notes, saved.confidential)}`
            : chosen !== null ? M.summaryWords(reports) : ""}
      </p>
      <div className="flex flex-col gap-4 pt-1">
        {!online && <p role="status" className="break-words text-md text-text-secondary">{M.BRING_IN_OFFLINE_LINE}</p>}
        {start && (
          <div className="flex flex-col gap-2">
            <p className="break-words text-md text-text">{M.BRING_IN_LINE}</p>
            <p className="break-words text-md text-text-secondary">{M.BRING_IN_NEXT_LINE}</p>
          </div>
        )}
        {desk && (start || over) && (
          <p className={cx("flex min-h-40 items-center justify-center rounded-card border p-4 text-center text-md",
            over ? "border-accent bg-accent-bg text-accent" : "border-border-strong text-text-secondary")}>
            {M.BRING_IN_DROP_LINE}
          </p>
        )}
        {showSkeleton && busy === "reading" && <SkeletonRows rows={3} label={M.BRING_IN_READING_LABEL} />}
        {problem?.kind === "too-much" && (
          <Card label={M.BRING_IN_TOO_MUCH_TITLE}>
            <div role="alert">
              <h3 className="text-lg">{M.BRING_IN_TOO_MUCH_TITLE}</h3>
              <p className="mt-1 break-words text-md text-text-secondary">{problem.reason}</p>
            </div>
          </Card>
        )}
        {problem?.kind === "read" && (
          <ErrorState title={M.BRING_IN_READ_FAILED_TITLE} reason={problem.reason}
            onRetry={online ? () => { void read(picked.current); } : undefined} />
        )}
        {saved !== null && (
          <div className="flex flex-col gap-1">
            <h3 ref={heading} tabIndex={-1} className="break-words text-lg focus-visible:-outline-offset-2">{M.savedWords(saved.notes, saved.projectName)}</h3>
            <p className="break-words text-md text-text-secondary">{M.savedLine(saved.notes, saved.confidential)}</p>
          </div>
        )}
        {chosen !== null && (
          <section aria-label={M.summaryWords(reports)} className="flex flex-col gap-3">
            <h3 ref={heading} tabIndex={-1} className="break-words text-lg focus-visible:-outline-offset-2">{M.summaryWords(reports)}</h3>
            <ListGroup label="Files">
              {shown.map((file, index) => (
                <ListRow key={`${index}:${file.name}`}
                  title={<span className="block whitespace-normal break-words">{file.name}</span>}
                  line={M.fileWords(file)}
                  trailing={(
                    <span className={cx("font-mono tabular text-md", file.notes > 0 ? "text-text" : "text-text-tertiary")}>
                      {file.notes.toLocaleString("en-GB")}<span className="sr-only">{file.notes === 1 ? " note" : " notes"}</span>
                    </span>
                  )} />
              ))}
            </ListGroup>
            {shown.length < reports.length && (
              <div className="flex justify-end">
                <Button look="quiet" onClick={() => setAll(true)}>{`Show all ${reports.length} files`}</Button>
              </div>
            )}
            {leftOut !== null && <p className="break-words text-sm text-text-secondary">{leftOut}</p>}
          </section>
        )}
        {ready && (
          <form className="flex flex-col gap-4 border-t border-border pt-4"
            onSubmit={(event) => { event.preventDefault(); void bringIn(); }}>
            {projects.length > 0 && (
              <div className="flex flex-col">
                <label htmlFor={selectId} className="mb-2 block text-sm font-medium text-text">{M.BRING_IN_PROJECT_LABEL}</label>
                <select id={selectId} value={place.projectId === null ? "" : String(place.projectId)}
                  disabled={busy === "saving"}
                  onChange={(event) => {
                    const id = event.target.value === "" ? null : Number(event.target.value);
                    setPlace((before) => ({ ...before, projectId: id }));
                  }}
                  className={cx(fieldBase, "h-tap border-border-control active:bg-surface-selected")}>
                  <option value="">{M.BRING_IN_NEW_PROJECT_LABEL}</option>
                  {projects.map((project) => <option key={project.id} value={String(project.id)}>{project.name}</option>)}
                </select>
                {projects.filter((project) => project.id === place.projectId).map((project) => (
                  <p key={project.id} className="mt-1 text-sm text-text-secondary">{M.lifeLine(project.life)}</p>
                ))}
              </div>
            )}
            {place.projectId === null && (
              <Field label={M.BRING_IN_NAME_LABEL} value={place.name} disabled={busy === "saving"} autoComplete="off"
                hint={taken !== null ? M.BRING_IN_NAME_TAKEN_LINE : undefined}
                error={place.name.trim() !== "" ? M.placeWhy(place) : null}
                onChange={(event) => { const name = event.target.value; setPlace((before) => ({ ...before, name })); }} />
            )}
            {place.projectId === null && taken === null && (
              <div>
                <p className="mb-2 text-sm font-medium text-text">{M.BRING_IN_LIFE_LABEL}</p>
                <Segmented label={M.BRING_IN_LIFE_LABEL} value={place.life} options={LIFE}
                  onChange={(life) => { if (busy === null) setPlace((before) => ({ ...before, life })); }} />
              </div>
            )}
            <ConfidentialSwitch checked={confidential} onChange={setConfidential} disabled={busy === "saving"} />
          </form>
        )}
        {/* Beside the button that was pressed, not above a list that may be scrolled away. */}
        {problem?.kind === "save" && (
          <p ref={refusal} role="alert" className="break-words text-md text-danger">
            <span className="block font-medium">{M.BRING_IN_SAVE_FAILED_TITLE}</span>{problem.reason}
          </p>
        )}
      </div>
      {/* Last, and out of sight: the sheet's first field takes the focus when it opens, and this is not one to land on. */}
      <input ref={input} type="file" multiple accept={M.BRING_IN_ACCEPT} hidden tabIndex={-1} aria-label={M.BRING_IN_CHOOSE_LABEL}
        onChange={(event) => {
          const list: PickedFile[] = Array.from(event.target.files ?? []);
          event.target.value = "";
          void read(list);
        }} />
    </Sheet>
  );
}
