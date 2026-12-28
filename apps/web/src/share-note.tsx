import { useState } from "react";
import type { FormEvent } from "react";
import { MessageSquare } from "lucide-react";
import { api } from "./api.ts";
import type { Item } from "./api.ts";
import { Button, Empty, ErrorState, Page, fieldBase, cx } from "./ui.tsx";
import { shareCheck } from "./share-model.ts";
import type { ShareState } from "./share-model.ts";

export type SavedNote = { item: Item; undoUntil: string };

export function ShareNote({ state, online, offlineWhy, onKept }: {
  state: ShareState;
  online: boolean;
  offlineWhy: string | null;
  onKept: (saved: SavedNote, text: string) => void;
}) {
  const [draft, setDraft] = useState(state.kind === "ready" ? state.text : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (state.kind === "empty") {
    return (
      <Page title="Share to AGNTI">
        <Empty icon={MessageSquare} title={state.title}>{state.body}</Empty>
      </Page>
    );
  }
  if (state.kind === "too-long") {
    return (
      <Page title="Share to AGNTI">
        <ErrorState title={state.title} reason={state.reason} />
      </Page>
    );
  }

  const check = shareCheck(draft);
  const reason = !online
    ? (offlineWhy ?? "You're offline")
    : check.kind === "empty"
      ? "Type what to keep"
      : check.kind === "too-long"
        ? check.reason
        : null;
  const off = reason !== null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const checked = shareCheck(draft);
    if (busy || !online || checked.kind !== "ready") return;
    setBusy(true);
    setError(null);
    try {
      const saved = await api.save(checked.text, "note");
      onKept(saved, checked.text);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <Page title="Share to AGNTI">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="rounded-card border border-border bg-surface p-4">
          <label htmlFor="share-note" className="mb-2 block text-sm font-medium text-text">Note</label>
          <textarea id="share-note" rows={5} value={draft} aria-label="Note" aria-describedby={state.source ? "share-note-source" : undefined}
            onChange={(e) => { setDraft(e.target.value); setError(null); }}
            className={cx(fieldBase, "min-h-tap resize-y py-2")} />
          {state.source && (
            <p id="share-note-source" className="mt-3 break-words text-md text-text-secondary lg:text-sm">
              From <span className="break-all">{state.source}</span>
            </p>
          )}
        </div>
        {error !== null && <p role="alert" className="break-words text-md text-danger lg:text-sm">Couldn't keep the note: {error}</p>}
        <p role="status" className="sr-only">{busy ? "Keeping the note" : ""}</p>
        <div className="flex justify-end">
          <Button type="submit" waiting={busy} disabled={off} why={reason ?? undefined}>Keep</Button>
        </div>
      </form>
    </Page>
  );
}
