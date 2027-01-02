// Pictures and files in Chat: the button that adds them, what is in the box, and what stands with a question that was asked.
import { useEffect, useRef, useState } from "react";
import { FileText, Paperclip, X } from "lucide-react";
import { addAgainLine, ADD_FILES_LABEL, fileAddress, fileFaultLine, MAX_FILES, pictureSrc, TOO_MANY_LINE } from "./chat-files-model.ts";
import type { AddedFile, ChatFile, SaidFile } from "./chat-files-model.ts";
import type { Picked } from "./chat-files-read.ts";
import { Sheet } from "./overlays.tsx";
import { cx, ErrorState, SkeletonRows } from "./ui.tsx";

let nextId = 0;

/** The files in the box, and why any was not taken. */
export function useAddedFiles() {
  const [added, setAdded] = useState<AddedFile[]>([]);
  const [faults, setFaults] = useState<string[]>([]);
  const now = useRef(added);
  const put = (next: AddedFile[]) => { now.current = next; setAdded(next); };
  const add = async (picked: readonly Picked[]) => {
    if (picked.length === 0) return;
    const room = MAX_FILES - now.current.length;
    const taken = picked.slice(0, Math.max(0, room)).map((file) => ({ id: ++nextId, file }));
    const wrong = picked.length > room ? [TOO_MANY_LINE] : [];
    setFaults(wrong);
    put([...now.current, ...taken.map((t) => ({ id: t.id, name: t.file.name, file: null }))]);
    // One after another: six photos opened at once are more than an older phone can hold.
    for (const { id, file } of taken) {
      let read: { file: ChatFile } | { line: string };
      try {
        const got = await (await import("./chat-files-read.ts")).readFile(file);
        read = "file" in got ? got : { line: fileFaultLine(file.name, got.why) };
      } catch {
        read = { line: `${file.name} was not added: AGNTI can't be reached.` };
      }
      if ("file" in read) { const kept = read.file; put(now.current.map((a) => (a.id === id ? { ...a, file: kept } : a))); }
      else if (now.current.some((a) => a.id === id)) {
        const { line } = read;
        put(now.current.filter((a) => a.id !== id));
        setFaults((f) => [...f, line]);
      }
    }
  };
  return {
    added, faults, add,
    remove: (id: number) => { setFaults([]); put(now.current.filter((a) => a.id !== id)); },
    clear: () => { setFaults([]); put([]); },
    /** Files of a question that goes back in the box, and the names of those this device no longer has. */
    putBack: (files: readonly ChatFile[], gone: readonly string[]) => {
      // Pressed twice, they do not go in twice.
      const back = files.filter((file) => !now.current.some((a) => a.file === file));
      const room = Math.max(0, MAX_FILES - now.current.length);
      const missing = [...gone, ...back.slice(room).map((f) => f.name)];
      put([...now.current, ...back.slice(0, room).map((file) => ({ id: ++nextId, name: file.name, file }))]);
      setFaults(missing.length === 0 ? [] : [addAgainLine(missing)]);
    },
  };
}

export function AddFiles({ onAdd, disabled }: { onAdd: (files: File[]) => void; disabled: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" aria-label={ADD_FILES_LABEL} title={ADD_FILES_LABEL} disabled={disabled}
        onClick={() => input.current?.click()} onMouseDown={(e) => e.preventDefault()}
        className="btn relative flex size-11 shrink-0 items-center justify-center rounded-control text-text transition-colors duration-fast ease-out enabled:hover:bg-surface-hover enabled:hover:text-text enabled:active:bg-surface-selected disabled:cursor-not-allowed disabled:text-text-disabled focus-visible:-outline-offset-2">
        <Paperclip aria-hidden className="size-5" strokeWidth={1.75} />
      </button>
      <input ref={input} type="file" multiple hidden tabIndex={-1} aria-label={ADD_FILES_LABEL}
        onChange={(e) => {
          const files = [...(e.currentTarget.files ?? [])];
          // The same file can be chosen again after it was taken away.
          e.currentTarget.value = "";
          onAdd(files);
        }} />
    </>
  );
}

/** True while files are held over the page. They can be let go anywhere on it, and never open in place of the app. */
export function useDrop(on: boolean, onFiles: (files: File[]) => void): boolean {
  const [over, setOver] = useState(false);
  const give = useRef(onFiles);
  give.current = onFiles;
  useEffect(() => {
    if (!on) setOver(false);
    const holds = (e: DragEvent) => e.dataTransfer?.types.includes("Files") === true;
    const takes = () => on && document.querySelector("dialog[open]") === null;
    const drag = (e: DragEvent) => { if (holds(e)) { e.preventDefault(); if (takes()) setOver(true); } };
    const away = (e: DragEvent) => { if (e.relatedTarget === null) setOver(false); };
    const drop = (e: DragEvent) => {
      if (!holds(e)) return;
      e.preventDefault();
      setOver(false);
      if (takes()) give.current([...e.dataTransfer!.files]);
    };
    window.addEventListener("dragover", drag);
    window.addEventListener("dragleave", away);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", drag);
      window.removeEventListener("dragleave", away);
      window.removeEventListener("drop", drop);
    };
  }, [on]);
  return over;
}

/** What is in the box, before it is sent. */
export function AddedFiles({ added, onRemove }: { added: readonly AddedFile[]; onRemove: (id: number) => void }) {
  if (added.length === 0) return null;
  return (
    <ul aria-label="Files to send" className={cx("mb-2 grid gap-2 lg:flex lg:flex-wrap", added.length > 2 && "grid-cols-2")}>
      {added.map((a) => {
        const src = a.file === null ? null : pictureSrc(a.file);
        return (
          <li key={a.id} className="flex min-w-0 items-center gap-2 rounded-control bg-surface pl-1 lg:max-w-60">
            {src !== null ? <img src={src} alt="" className="size-9 shrink-0 rounded-inner object-cover" />
              : a.file === null ? <span aria-hidden className="skeleton size-9 shrink-0 rounded-inner" />
                : <span className="flex size-9 shrink-0 items-center justify-center rounded-inner bg-surface-selected text-text-secondary"><FileText aria-hidden className="size-4" strokeWidth={1.75} /></span>}
            <span className="min-w-0 flex-1 truncate text-sm text-text">{a.name}{a.file === null && <span className="sr-only">, being read</span>}</span>
            <button type="button" aria-label={`Take away ${a.name}`} title="Take away" onClick={() => onRemove(a.id)} onMouseDown={(e) => e.preventDefault()}
              className="answer-action size-11 shrink-0"><X aria-hidden className="size-4 shrink-0" strokeWidth={1.75} /></button>
          </li>
        );
      })}
    </ul>
  );
}

/** The files over a question that was asked. Each one opens. */
export function QuestionFiles({ files, held, chatId, turnId, onOpen }: {
  files: readonly SaidFile[];
  /** What this device still has of them, so nothing is fetched to show what was just sent. */
  held: readonly ChatFile[] | undefined;
  chatId: string;
  turnId: number | undefined;
  onOpen: (file: OpenedFile) => void;
}) {
  return (
    <ul aria-label="Files with this question" className="mb-2 flex max-w-form flex-wrap gap-2">
      {files.map((f, i) => {
        const here = held?.[i];
        const address = turnId === undefined ? null : fileAddress(chatId, turnId, f.n);
        const src = f.picture ? (here === undefined ? address : pictureSrc(here)) : null;
        const words = here !== undefined && "words" in here ? here.words : null;
        const open = () => onOpen({ name: f.name, src, words, address });
        const gone = src === null && words === null && address === null;
        return (
          <li key={f.n} className="min-w-0">
            {src !== null ? (
              <button type="button" aria-label={`Open ${f.name}`} title={f.name} onClick={open}
                className="btn block size-28 min-h-tap overflow-hidden rounded-card border border-border bg-surface-selected focus-visible:outline-offset-2">
                <img src={src} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
              </button>
            ) : (
              <button type="button" aria-label={`Open ${f.name}`} disabled={gone} onClick={open}
                className={cx("btn flex min-h-tap max-w-60 items-center gap-2 rounded-card border border-border bg-surface px-3 text-md text-text transition-colors duration-fast ease-out enabled:hover:bg-surface-hover enabled:active:bg-surface-selected disabled:text-text-secondary focus-visible:-outline-offset-2 lg:text-sm")}>
                <FileText aria-hidden className="size-4 shrink-0 text-text-secondary" strokeWidth={1.75} />
                <span className="min-w-0 truncate">{f.name}</span>
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export interface OpenedFile { name: string; src: string | null; words: string | null; address: string | null }

/** A file as the AI was given it. */
export function FileSheet({ file, onClose }: { file: OpenedFile | null; onClose: () => void }) {
  const [words, setWords] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const from = file !== null && file.src === null && file.words === null ? file.address : null;
  useEffect(() => {
    setWords(null);
    setFailed(false);
    if (from === null) return;
    let live = true;
    void fetch(from, { credentials: "same-origin" }).then(async (res) => {
      const body: unknown = res.ok ? await res.json() : null;
      const got = typeof body === "object" && body !== null ? (body as { words?: unknown }).words : null;
      if (typeof got !== "string") throw new Error("not read");
      if (live) setWords(got);
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [from, tries]);
  const shown = file?.words ?? words;
  return (
    <Sheet open={file !== null} title={file?.name ?? ""} onClose={onClose}>
      {file !== null && (file.src !== null ? <img src={file.src} alt={file.name} className="mx-auto max-w-full rounded-card" />
        : shown !== null ? <p className="text-md whitespace-pre-wrap break-words text-text">{shown}</p>
          : failed ? <div role="alert"><ErrorState title="Couldn't open it" reason="Can't reach AGNTI, or the conversation was deleted." onRetry={() => setTries((n) => n + 1)} /></div>
            : <SkeletonRows rows={4} label="Opening the file" />)}
    </Sheet>
  );
}
