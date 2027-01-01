// The Bring in notes sheet: choose files, see what comes in, say where it goes, and bring it in.
// Design: one primary button at the foot, whose words are the next thing to do: choose, bring in, see them.
// Design: nothing is kept until the sheet has said how many notes come in and what is left out, and why.
// Design: files are chosen on a phone and on a desk, and can also be dropped anywhere while the sheet is open.
// Design: the files' words live in this component alone and go when it closes; the browser's storage never has them.
import { useEffect, useId, useRef, useState } from "react";
import { api } from "./api.ts";
import type { BringInReply, NotesFile, Project, Sorter } from "./api.ts";
import { sortByRules } from "../../../packages/shared/src/bring-in-sort.ts";
import type { Place as Told, Sorting } from "../../../packages/shared/src/bring-in-sort.ts";
import type { BringInFile } from "../../../packages/shared/src/bring-in.ts";
import { openAddress } from "./address.ts";
import { projectPageAddress } from "./project-page-model.ts";
import { ConfidentialSwitch } from "./capture.tsx";
import { copyText } from "./copy-words.ts";
import { openItem } from "./item-reader.tsx";
import { Sheet } from "./overlays.tsx";
import {
  Button, Card, ErrorState, Field, ListGroup, ListRow, Segmented, SkeletonRows, cx, fieldBase, useDesk, useOnline,
  useShowSkeleton,
} from "./ui.tsx";
import * as M from "./bring-in-model.ts";
import type { Chosen, PickedFile, Place } from "./bring-in-model.ts";
import * as S from "./bring-in-sort-model.ts";
import { LikeNotes, SortedNotes } from "./bring-in-sorted.tsx";

const LIFE = [
  { value: "work" as const, label: "Work" },
  { value: "personal" as const, label: "Personal" },
];

/** Notes that go to several projects: what was sorted, by whom, and what the record says of each project's part. */
interface SortedState { files: NotesFile[]; sorting: Sorting; by: Sorter | null; stopped: string | null; sorters: Sorter[]; /** The files that could not be read, and the lines that are no notes. */ aside: BringInFile[]; leftOut: string | null; reports: ReadonlyMap<string, readonly BringInFile[]> }

type Problem = { kind: "too-much" | "read" | "check" | "save"; reason: string };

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
  const [busy, setBusy] = useState<"reading" | "sorting" | "checking" | "saving" | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [saved, setSaved] = useState<(BringInReply & { confidential: boolean }) | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [place, setPlace] = useState<Place>(() => M.firstPlace(projectId, "", []));
  const [confidential, setConfidential] = useState(false);
  const [keepBoth, setKeepBoth] = useState(false);
  const [overdue, setOverdue] = useState(false);
  /** Goes up when there is something new to read, and not when another project is chosen for the same files. */
  const [arrived, setArrived] = useState(0);
  const [over, setOver] = useState(false);
  const [all, setAll] = useState(false);
  const [from, setFrom] = useState<"files" | "ai">("ai");
  const [answer, setAnswer] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [sorted, setSorted] = useState<SortedState | null>(null);
  const [keep, setKeep] = useState<S.Keep>(S.KEEP);
  /** The AIs that read the beginnings of these notes to sort them. */
  const [readBy, setReadBy] = useState<string[]>([]);
  const [progress, setProgress] = useState<{ done: number; all: number; by: Sorter } | null>(null);
  /** An AI that could sort what stands in the plain list, when it is not done by itself. */
  const [canSort, setCanSort] = useState<Sorter | null>(null);
  const stop = useRef<AbortController | null>(null);
  const [mineName, setMineName] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const refusal = useRef<HTMLParagraphElement>(null);
  const picked = useRef<readonly PickedFile[]>([]);
  /** What was read on this device, before the server said what is there already. */
  const onDevice = useRef<Chosen>({ files: [], reports: [] });
  const ticket = useRef(0);
  /** What is in the record already of an answer about several projects, when a press got only part of the way. */
  const inNow = useRef({ notes: 0, projects: 0 });
  /** The projects that the files were written about, when another AI said so. */
  const names = useRef<readonly (Told | null)[]>([]);
  const looked = useRef<Omit<SortedState, "by" | "stopped" | "reports"> | null>(null);
  const selectId = useId();
  const answerId = useId();
  const questionId = useId();
  const showSkeleton = useShowSkeleton(busy === "reading");

  const reset = () => {
    ticket.current += 1;
    stop.current?.abort();
    inNow.current = { notes: 0, projects: 0 };
    picked.current = [];
    looked.current = null;
    setSorted(null);
    setKeep(S.KEEP);
    setProgress(null);
    setCanSort(null);
    setChosen(null);
    setBusy(null);
    setProblem(null);
    setSaved(null);
    setConfidential(false);
    setKeepBoth(false);
    setOverdue(false);
    setAll(false);
    setOver(false);
    setCopied(null);
  };

  /** What the record has of each project's part already. */
  const countEach = async (sorting: Sorting, files: NotesFile[], keep: S.Keep): Promise<ReadonlyMap<string, readonly BringInFile[]>> => {
    const reports = new Map<string, readonly BringInFile[]>();
    for (const g of S.groupsOf(sorting, keep)) reports.set(g.home.key, (await api.checkNotes(S.filesOf(g, files), g.home.id ?? S.joins(sorting, g.home)?.id ?? null)).files);
    return reports;
  };
  const show = async (to: Omit<SortedState, "reports">, which = keep) => {
    const mine = ++ticket.current;
    setBusy("checking");
    setProblem(null);
    setSorted((before) => ({ ...to, reports: before?.reports ?? new Map() }));
    try {
      const reports = await countEach(to.sorting, to.files, which);
      if (mine === ticket.current) setSorted({ ...to, reports });
    } catch (error) {
      if (mine === ticket.current) setProblem({ kind: "check", reason: error instanceof Error && error.message !== "" ? error.message : M.BRING_IN_FAILED_REASON });
    } finally {
      if (mine === ticket.current) setBusy(null);
    }
  };
  /** Has an AI place what stands open. The owner can stop it, and what it did stays. */
  const askAi = async (by: Sorter, from: Omit<SortedState, "by" | "stopped" | "reports">) => {
    const mine = ++ticket.current, control = new AbortController();
    stop.current = control;
    setBusy("sorting");
    setProblem(null);
    setProgress({ done: 0, all: S.openNotes(from.sorting), by });
    setReadBy((who) => [...new Set([...who, S.whoIs(by)])]);
    const done = await S.askThem(from.sorting, from.files, (projects, notes) => api.placeNotes(by.id, projects, notes, control.signal),
      (n, all) => { if (mine === ticket.current) setProgress({ done: n, all, by }); }, () => control.signal.aborted, by);
    if (mine !== ticket.current) return null;
    setProgress(null);
    return { ...from, sorting: done.sorting, by: done.placed > 0 || done.problem !== null ? by : null, stopped: done.problem };
  };

  const read = async (list: readonly PickedFile[], named: readonly (Told | null)[] = []) => {
    if (list.length === 0 || busy === "saving") return;
    names.current = named;
    stop.current?.abort();
    setSorted(null);
    setCanSort(null);
    looked.current = null;
    let mine = ++ticket.current;
    inNow.current = { notes: 0, projects: 0 };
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
      onDevice.current = here;
      const known = await api.projects().then((reply) => reply.projects).catch(() => projects);
      let first: Place = M.firstPlace(projectId, "", known);
      let checked = here;
      // Opened from a project, all of it goes there.
      let only: Place | null = null;
      if (projectId === null && here.files.length > 0) {
        const { notes, leftOut, sorters } = await api.lookAtNotes(here.files);
        if (mine !== ticket.current) return;
        setProjects(known);
        const sorting = sortByRules(here.files, notes, known, named), from = { files: here.files, sorting, sorters, aside: here.reports.filter((r) => r.why !== null), leftOut: M.leftOutWords(here.files.map((f, i) => ({ name: f.name, notes: 1, leftOut: leftOut[i] ?? 0, tooLong: 0, already: 0, why: null }))) };
        setReadBy([]);
        looked.current = from;
        // The one on this computer costs nothing and sends nothing away, so it is not asked for. A company's is.
        const mineOwn = sorters.find((s) => !s.outside) ?? null;
        let result: Omit<SortedState, "reports"> | null = null;
        if (S.worthSorting(sorting, mineOwn !== null)) {
          result = mineOwn !== null && S.openNotes(sorting) > 0 ? await askAi(mineOwn, from) : { ...from, by: null, stopped: null };
          if (result === null) return;
          mine = ticket.current;
          setBusy("reading");
          const one = S.onlyHome(result.sorting);
          if (one === null && result.sorting.notes.some((n) => n.home !== null)) { setChosen(null); setArrived((n) => n + 1); await show(result, S.KEEP); return; }
          only = one === null ? null : { projectId: one.id, name: one.name, life: one.life };
        } else {
          const one = S.onlyHome(sorting);
          only = one === null ? null : { projectId: one.id, name: one.name, life: one.life };
        }
        if (only === null && S.openNotes(sorting) > 3) setCanSort(sorters.find((s) => s.outside) ?? null);
      }
      if (here.files.length > 0) {
        const reply = await api.checkNotes(here.files, only !== null ? only.projectId : projectId ?? undefined);
        checked = M.withReports(here, reply.files);
        const seen = reply.projectId ?? null;
        first = only ?? M.firstPlace(projectId, M.suggestedName(checked.reports, checked.files), known, seen);
        if (first.projectId !== seen) checked = M.withReports(here, (await api.checkNotes(here.files, first.projectId)).files);
      }
      if (mine !== ticket.current) return;
      setProjects(known);
      setPlace((before) => ({ ...first, life: only?.life ?? before.life }));
      setChosen(checked);
      setArrived((n) => n + 1);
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
  const goesTo = (to: Place): number | null => to.projectId ?? M.projectNamed(projects, to.name)?.id ?? null;
  /** The same files for another project: what is there already is not the same. */
  const look = async (into: number | null) => {
    const mine = ++ticket.current;
    setBusy("checking");
    setProblem(null);
    try {
      const reply = await api.checkNotes(onDevice.current.files, into);
      if (mine === ticket.current) setChosen(M.withReports(onDevice.current, reply.files));
    } catch (error) {
      if (mine === ticket.current) setProblem({ kind: "check", reason: error instanceof Error && error.message !== "" ? error.message : M.BRING_IN_FAILED_REASON });
    } finally {
      if (mine === ticket.current) setBusy(null);
    }
  };
  const moveTo = (to: Place) => {
    setPlace(to);
    if (goesTo(to) !== goesTo(place)) void look(goesTo(to));
  };
  const readRef = useRef(read);
  useEffect(() => { readRef.current = read; });

  useEffect(() => {
    if (!open) return;
    reset();
    setFrom(files ? "files" : "ai");
    setAnswer("");
    setMineName(null);
    if (projectId !== null) void api.projects().then((r) => setMineName(r.projects.find((p) => p.id === projectId)?.name ?? null)).catch(() => { /* It is asked about in general. */ });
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
      if (!navigator.onLine) return;
      setFrom("files");
      void readRef.current(Array.from(event.dataTransfer?.files ?? []));
    };
    window.addEventListener("dragover", drag);
    window.addEventListener("dragleave", drag);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", drag);
      window.removeEventListener("dragleave", drag);
      window.removeEventListener("drop", drop);
      reset();
      // What was pasted goes with the sheet, like the words of a file.
      setAnswer("");
    };
  }, [open]);

  // The button that was pressed is gone once there is something to read, so the summary takes the focus.
  useEffect(() => { if (arrived > 0 || saved !== null) heading.current?.focus(); }, [arrived, saved]);

  useEffect(() => { if (problem?.kind === "save" || problem?.kind === "check") refusal.current?.scrollIntoView({ block: "nearest" }); }, [problem]);

  const groups = sorted === null ? [] : S.groupsOf(sorted.sorting, keep);
  const reports = sorted !== null ? groups.flatMap((g) => sorted.reports.get(g.home.key) ?? []) : chosen?.reports ?? [];
  const notes = M.notesIn(reports);
  const moved = M.movedIn(reports), late = M.overdueWords(reports);
  const taken = place.projectId === null ? M.projectNamed(projects, place.name) : null;
  const why = !online ? M.BRING_IN_OFFLINE_WHY : busy === "saving" ? M.BRING_IN_SAVING_WHY : busy === "checking" ? M.BRING_IN_CHECKING_WHY : problem?.kind === "check" ? problem.reason : sorted !== null ? (S.nameless(groups) ? S.SORT_NAMELESS_WHY : undefined) : M.placeWhy(place) ?? undefined;

  const bringIn = async () => {
    if ((chosen === null && sorted === null) || notes === 0 || why !== undefined) return;
    setBusy("saving");
    setProblem(null);
    const asked = { ...(M.movedCount(reports) > 0 ? { keepBoth } : {}), ...(late !== null ? { overdue } : {}) };
    try {
      if (sorted !== null) {
        // One after another. When one is refused, those before it are in, and trying again leaves them as they are.
        for (const g of groups) {
          const into = g.home.id ?? S.joins(sorted.sorting, g.home)?.id ?? null;
          const reply = await api.bringIn({ files: S.filesOf(g, sorted.files), confidential, ...asked, ...(into === null ? { projectName: S.savedName(groups, g.home), life: g.home.life } : { projectId: into }) });
          if (reply.notes > 0) { inNow.current.notes += reply.notes; inNow.current.projects += 1; }
        }
        setSorted(null);
        picked.current = [];
        setChosen(null);
        setAnswer("");
        const { notes: brought, projects: into } = inNow.current;
        setSaved({ files: [], notes: brought, projectId: null, projectName: into === 1 ? "one project" : `${into} projects`, firstId: null, confidential });
        onSaved?.();
        return;
      }
      if (chosen === null) return;
      const into = goesTo(place);
      const reply = await api.bringIn({
        files: chosen.files,
        confidential,
        ...asked,
        ...(into === null ? { projectName: place.name.trim(), life: place.life } : { projectId: into }),
      });
      picked.current = [];
      setChosen(null);
      setAnswer("");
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
  const question = M.questionFor(projectId === null ? null : mineName);
  const copy = async () => {
    setCopied(await copyText(question) ? M.OTHER_AI_COPIED : M.OTHER_AI_COPY_FAILED);
  };
  const seeAnswer = () => {
    const found = M.partsOf(answer);
    // Opened from a project, all of it goes there.
    if (projectId !== null) void read(M.asFiles(found.length < 2 ? found : [{ title: "", text: M.bareAnswer(answer) }]));
    else void read(M.asFiles(found), found.map((p) => (p.title === "" ? null : { name: p.title, life: p.life ?? M.lifeOf(p.title) })));
  };
  const see = () => {
    if (saved === null) return;
    const { confidential: hidden, firstId, projectId: into } = saved;
    onClose();
    if (hidden && firstId !== null) openItem(firstId);
    else if (into === null) openAddress("/projects");
    else if (into !== null) openAddress(projectPageAddress(into));
  };

  const alike = sorted === null ? [] : S.likeNotes(sorted.sorting, true), near = sorted === null ? [] : S.likeNotes(sorted.sorting, false);
  const keepThem = (to: S.Keep): void => { if (busy !== "saving" && sorted !== null) { setKeep(to); void show(sorted, to); } };
  // What the one on this computer could not tell, a larger one often can. It is asked only when the owner presses for it.
  const stronger = sorted !== null && S.openNotes(sorted.sorting) > 0 ? sorted.sorters.find((s) => s.outside && s.id !== sorted.by?.id) ?? null : null;
  const ready = (chosen !== null || sorted !== null) && notes > 0;
  // Nothing new for this project can be new for another one, so where it goes can still be chosen.
  const placeable = chosen !== null && M.knownIn(chosen.reports);
  const waitWhy = busy === "checking" ? M.BRING_IN_CHECKING_WHY : M.BRING_IN_SAVING_WHY;
  const start = chosen === null && sorted === null && saved === null && busy !== "reading" && busy !== "sorting" && problem === null;
  const chooseButton = (look: "primary" | "secondary", label: string) => (
    <Button look={look} wide={!desk} onClick={choose} disabled={!online || busy !== null}
      why={!online ? M.BRING_IN_OFFLINE_WHY : busy === "saving" ? M.BRING_IN_SAVING_WHY : busy === "reading" || busy === "sorting" ? M.BRING_IN_READING_LABEL : busy === "checking" ? waitWhy : undefined}>
      {label}
    </Button>
  );
  const again = (label: string) => from === "ai"
    ? <Button look="secondary" wide={!desk} disabled={busy !== null} why={busy !== null ? waitWhy : undefined} onClick={reset}>{M.OTHER_AI_AGAIN}</Button>
    : chooseButton("secondary", label);
  const footer = busy === "sorting" ? (
    <Button look="secondary" wide={!desk} onClick={() => stop.current?.abort()}>{S.SORT_STOP_LABEL}</Button>
  ) : saved !== null ? (
    <>
      {saved.notes > 0
        ? <Button wide={!desk} onClick={see}>{saved.confidential ? M.BRING_IN_OPEN_FIRST_LABEL : M.BRING_IN_SEE_LABEL}</Button>
        : <Button wide={!desk} onClick={onClose}>{M.BRING_IN_CLOSE_LABEL}</Button>}
      {again(M.BRING_IN_MORE_LABEL)}
    </>
  ) : ready ? (
    <>
      <Button wide={!desk} waiting={busy === "saving"} disabled={why !== undefined} why={why} onClick={() => { void bringIn(); }}>
        {M.bringInLabel(notes)}
        {why !== undefined && <span className="sr-only">{". "}{why}</span>}
      </Button>
      {again(M.BRING_IN_CHOOSE_AGAIN_LABEL)}
    </>
  ) : start && from === "ai" ? (
    <Button wide={!desk} onClick={seeAnswer} disabled={!online || answer.trim() === ""} why={!online ? M.BRING_IN_OFFLINE_WHY : answer.trim() === "" ? M.OTHER_AI_EMPTY : undefined}>{M.OTHER_AI_SEE}</Button>
  ) : from === "ai" && !start && (busy === null || busy === "checking") ? again("") : chooseButton("primary", chosen === null && sorted === null && problem === null ? M.BRING_IN_CHOOSE_LABEL : M.BRING_IN_CHOOSE_AGAIN_LABEL);

  const shown = all ? reports : reports.slice(0, M.BRING_IN_SHOWN);
  const leftOut = M.leftOutWords(reports);

  return (
    <Sheet open={open} title={M.BRING_IN_TITLE} onClose={onClose} footer={footer}>
      {/* First, and out of sight: a sheet starts in its first field, and here the keyboard would come up over the question that is to be copied. */}
      <input ref={input} type="file" multiple accept={M.BRING_IN_ACCEPT} hidden tabIndex={-1} aria-label={M.BRING_IN_CHOOSE_LABEL}
        onChange={(event) => {
          const list: PickedFile[] = Array.from(event.target.files ?? []);
          event.target.value = "";
          void read(list);
        }} />
      <p role="status" className="sr-only">
        {busy === "reading" ? M.BRING_IN_READING_LABEL : busy === "sorting" ? "Sorting your notes" : busy === "checking" ? M.BRING_IN_CHECKING_WHY
          : saved !== null ? `${M.savedWords(saved.notes, saved.projectName)} ${M.savedLine(saved.notes, saved.confidential)}`
            : sorted !== null ? S.sortedWords(groups, sorted.reports) : chosen !== null ? M.summaryWords(reports, from === "ai" ? "answer" : "files") : ""}
      </p>
      <div className="flex flex-col gap-4 pt-1">
        {!online && <p role="status" className="break-words text-md text-text-secondary">{M.BRING_IN_OFFLINE_LINE}</p>}
        {start && (
          <Segmented label="Where the notes are" value={from} onChange={(v) => { setFrom(v); setCopied(null); }}
            options={[{ value: "ai", label: M.OTHER_AI_TAB }, { value: "files", label: M.FILES_TAB }]} />
        )}
        {start && from === "ai" && (
          <div className="flex flex-col gap-6">
            <p className="break-words text-md text-text">{M.OTHER_AI_LINE}</p>
            <div className="flex flex-col items-start gap-3">
              <p id={questionId} className="text-sm font-medium text-text">The question to give it</p>
              <div role="region" tabIndex={0} aria-labelledby={questionId} className="max-h-40 w-full overflow-y-auto whitespace-pre-wrap break-words rounded-card bg-surface-selected p-4 text-sm text-text">{question}</div>
              <Button look="secondary" onClick={() => { void copy(); }}>{M.OTHER_AI_COPY}</Button>
              <p role="status" className="text-sm text-text-secondary">{copied ?? ""}</p>
            </div>
            <div className="flex flex-col">
              <label htmlFor={answerId} className="mb-2 text-sm font-medium text-text">{M.OTHER_AI_PASTE_LABEL}</label>
              <textarea id={answerId} value={answer} onChange={(event) => setAnswer(event.target.value)} className={cx(fieldBase, "min-h-40 border-border-control py-2")} />
              <p className="mt-2 text-sm text-text-secondary">{M.BRING_IN_NEXT_LINE}</p>
            </div>
          </div>
        )}
        {start && from === "files" && (
          <div className="flex flex-col gap-2">
            <p className="break-words text-md text-text">{M.BRING_IN_LINE}</p>
            <p className="break-words text-md text-text-secondary">{M.BRING_IN_NEXT_LINE}</p>
          </div>
        )}
        {desk && ((start && from === "files") || over) && (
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
          <ErrorState title={from === "ai" ? M.OTHER_AI_READ_FAILED_TITLE : M.BRING_IN_READ_FAILED_TITLE} reason={problem.reason}
            onRetry={online ? () => { void read(picked.current, names.current); } : undefined} />
        )}
        {saved !== null && (
          <div className="flex flex-col gap-1">
            <h3 ref={heading} tabIndex={-1} className="break-words text-lg focus-visible:-outline-offset-2">{M.savedWords(saved.notes, saved.projectName)}</h3>
            <p className="break-words text-md text-text-secondary">{from === "ai" && saved.notes > 0 && !saved.confidential ? M.OTHER_AI_CHECK : M.savedLine(saved.notes, saved.confidential)}</p>
          </div>
        )}
        {busy === "sorting" && progress !== null && (
          <div className="flex flex-col gap-2">
            <p className="text-lg text-text">{S.sortingWords(progress.done, progress.all)}</p>
            <svg aria-hidden viewBox="0 0 100 1" preserveAspectRatio="none" className="h-1 w-full rounded-pill bg-surface-selected"><rect height={1} width={Math.max(2, (100 * progress.done) / Math.max(1, progress.all))} className="fill-text transition-all duration-slow ease-out" /></svg>
            <p className="break-words text-md text-text-secondary">{S.sorterLine(progress.by)}</p>
          </div>
        )}
        {sorted !== null && busy !== "sorting" && (
          <section aria-label={S.sortedWords(groups, sorted.reports)} className="flex flex-col gap-3">
            <h3 ref={heading} tabIndex={-1} className="break-words text-lg focus-visible:-outline-offset-2">{S.sortedWords(groups, sorted.reports)}</h3>
            <p className="break-words text-md text-text-secondary">{S.howSorted(sorted.sorting)}</p>
            {sorted.stopped !== null && sorted.by !== null && <p role="alert" className="break-words text-md text-danger">{S.stoppedWords(sorted.by, sorted.stopped)}</p>}
            <SortedNotes sorting={sorted.sorting} groups={groups} reports={sorted.reports} disabled={busy === "saving"} onSorting={(sorting) => { void show({ ...sorted, sorting }); }} />
            {M.promisesWords(reports) !== null && <p className="break-words text-md text-text-secondary">{M.promisesWords(reports)}</p>}
            {S.closedWords(sorted.sorting) !== null && <p className="break-words text-md text-text-secondary">{S.closedWords(sorted.sorting)}</p>}
            {stronger !== null && !confidential && (
              <div className="flex flex-col items-start gap-2"><Button look="secondary" disabled={busy !== null || !online} why={busy !== null ? waitWhy : online ? undefined : M.BRING_IN_OFFLINE_WHY}
                onClick={() => { void askAi(stronger, sorted).then((to) => { if (to !== null) void show(to); }); }}>{S.askAbout(stronger, S.openNotes(sorted.sorting))}</Button>
                {S.questionsWords(S.openNotes(sorted.sorting)) !== null && <p className="text-sm text-text-secondary">{S.questionsWords(S.openNotes(sorted.sorting))}</p>}</div>
            )}
            {sorted.aside.length > 0 && (
              <div className="flex flex-col gap-2">
              <h4 className="text-md font-medium text-text">{S.ASIDE_TITLE}</h4>
              <ListGroup label={S.ASIDE_TITLE}>
                {sorted.aside.map((file, i) => <ListRow key={`${i}:${file.name}`} title={<span className="block whitespace-normal break-words">{file.name}</span>} line={M.fileWords(file)} />)}
              </ListGroup>
              </div>
            )}
            {sorted.leftOut !== null && <p className="break-words text-sm text-text-secondary">{sorted.leftOut}</p>}
          </section>
        )}
        {canSort !== null && !confidential && chosen !== null && looked.current !== null && (
          <div className="flex flex-col items-start gap-2">
            <Button look="secondary" disabled={busy !== null || !online} why={busy !== null ? waitWhy : online ? undefined : M.BRING_IN_OFFLINE_WHY}
              onClick={() => { const from = looked.current; if (from !== null) void askAi(canSort, from).then((to) => { if (to !== null) { setCanSort(null); setChosen(null); void show(to); } }); }}>{S.SORT_AGAIN_LABEL}</Button>
            <p className="text-sm text-text-secondary">{[S.sorterLine(canSort), S.questionsWords(S.openNotes(looked.current.sorting))].filter((w) => w !== null).join(" ")}</p>
          </div>
        )}
        {chosen !== null && busy !== "sorting" && (
          <section aria-label={M.summaryWords(reports, from === "ai" ? "answer" : "files")} className="flex flex-col gap-3">
            <h3 ref={heading} tabIndex={-1} className="break-words text-lg focus-visible:-outline-offset-2">{M.summaryWords(reports, from === "ai" ? "answer" : "files")}</h3>
            <ListGroup label="Files">
              {shown.map((file, index) => (
                <ListRow key={`${index}:${file.name}`}
                  title={<span className="block whitespace-normal break-words">{from === "ai" ? M.titleIn(file.name) || M.OTHER_AI_TAB : file.name}</span>}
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
            {M.promisesWords(reports) !== null && <p className="break-words text-md text-text-secondary">{M.promisesWords(reports)}</p>}
            {leftOut !== null && <p className="break-words text-sm text-text-secondary">{leftOut}</p>}
          </section>
        )}
        {(placeable || sorted !== null) && busy !== "sorting" && (
          <form className="flex flex-col gap-4 border-t border-border pt-4"
            onSubmit={(event) => { event.preventDefault(); void bringIn(); }}>
            {sorted === null && projects.length > 0 && (
              <div className="flex flex-col">
                <label htmlFor={selectId} className="mb-2 block text-sm font-medium text-text">{M.BRING_IN_PROJECT_LABEL}</label>
                <select id={selectId} value={place.projectId === null ? "" : String(place.projectId)}
                  disabled={busy === "saving"}
                  onChange={(event) => {
                    const id = event.target.value === "" ? null : Number(event.target.value);
                    moveTo({ ...place, projectId: id });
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
            {sorted === null && !ready && busy === null && <p className="text-md text-text-secondary">{M.BRING_IN_ELSEWHERE_LINE}</p>}
            {sorted === null && place.projectId === null && (
              <Field label={M.BRING_IN_NAME_LABEL} value={place.name} disabled={busy === "saving"} autoComplete="off"
                hint={taken !== null ? M.BRING_IN_NAME_TAKEN_LINE : undefined}
                error={place.name.trim() !== "" ? M.placeWhy(place) : null}
                onChange={(event) => { moveTo({ ...place, name: event.target.value }); }} />
            )}
            {sorted === null && place.projectId === null && taken === null && (
              <div>
                <p className="mb-2 text-sm font-medium text-text">{M.BRING_IN_LIFE_LABEL}</p>
                <Segmented label={M.BRING_IN_LIFE_LABEL} value={place.life} options={LIFE}
                  onChange={(life) => { if (busy === null) setPlace((before) => ({ ...before, life })); }} />
              </div>
            )}
            {sorted !== null && alike.length > 0 && <LikeNotes notes={alike} title={S.likeTitle(alike.length)} label={S.SORT_LIKE_LABEL} keep={keep.same} onKeep={(same) => keepThem({ ...keep, same })} />}
            {sorted !== null && near.length > 0 && <LikeNotes notes={near} title={S.nearTitle(near.length)} label={S.SORT_NEAR_LABEL} keep={keep.near} onKeep={(on) => keepThem({ ...keep, near: on })} />}
            {moved !== null && (
              <div className="flex flex-col gap-3">
                <h4 className="text-md font-medium text-text">{moved.title}</h4>
                <ul className="flex flex-col gap-3">
                  {moved.rows.map((row, i) => (
                    <li key={i} className="flex flex-col">
                      <span className="line-clamp-2 break-words text-md text-text">{row.text}</span>
                      <span className="text-sm text-text-secondary">{row.line}</span>
                    </li>
                  ))}
                </ul>
                {moved.rest !== null && <p className="text-sm text-text-secondary">{moved.rest}</p>}
                <Segmented label={M.BRING_IN_MOVED_LABEL} value={keepBoth ? "both" : "move"} onChange={(v: "move" | "both") => { if (busy !== "saving") setKeepBoth(v === "both"); }}
                  options={[{ value: "move", label: "Move the day" }, { value: "both", label: "Keep both" }]} />
                <p className="text-sm text-text-secondary">{M.movedLine(M.movedCount(reports), keepBoth)}</p>
              </div>
            )}
            {late !== null && (
              <div className="flex flex-col gap-3">
                <h4 className="text-md font-medium text-text">{late}</h4>
                <Segmented label={M.BRING_IN_OVERDUE_LABEL} value={overdue ? "today" : "notes"} onChange={(v: "notes" | "today") => { if (busy !== "saving") setOverdue(v === "today"); }}
                  options={[{ value: "notes", label: "Keep as notes" }, { value: "today", label: "Put on Today" }]} />
              </div>
            )}
            {ready && <ConfidentialSwitch checked={confidential} onChange={setConfidential} disabled={busy === "saving"} {...(readBy.length === 0 ? {} : { line: S.readWords(readBy) })} />}
          </form>
        )}
        {problem?.kind === "check" && (
          <div className="flex flex-col items-start gap-3">
            <p ref={refusal} role="alert" className="break-words text-md text-danger"><span className="block font-medium">{M.BRING_IN_CHECK_FAILED_TITLE}</span>{problem.reason}</p>
            <Button look="secondary" disabled={!online} why={online ? undefined : M.BRING_IN_OFFLINE_WHY} onClick={() => { if (sorted !== null) void show(sorted); else void look(goesTo(place)); }}>{M.BRING_IN_CHECK_AGAIN}</Button>
          </div>
        )}
        {/* Beside the button that was pressed, not above a list that may be scrolled away. */}
        {problem?.kind === "save" && (
          <p ref={refusal} role="alert" className="break-words text-md text-danger">
            <span className="block font-medium">{M.BRING_IN_SAVE_FAILED_TITLE}</span>{problem.reason}
          </p>
        )}
      </div>
    </Sheet>
  );
}
