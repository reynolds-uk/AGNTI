// C3 by hand: what you say is saved at once, with Undo. And it can be found again with its source.
// Answers from a model arrive in order A3.
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { api } from "../api.ts";
import type { Hit, Item, Kind } from "../api.ts";
import { Page, Button, fieldClass } from "../ui.tsx";

const KINDS: { id: Kind; label: string }[] = [
  { id: "note", label: "Note" },
  { id: "decision", label: "Decision" },
  { id: "fact", label: "Fact" },
  { id: "commitment", label: "Promise" },
];

interface Said { item: Item; undoUntil: number; undone: boolean }

export function Chat() {
  const [said, setSaid] = useState<Said[]>([]);
  const [text, setText] = useState("");
  const [kind, setKind] = useState<Kind>("note");
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, tick] = useState(0);
  const end = useRef<HTMLDivElement>(null);

  // Re-render every second while an Undo is still open, so the button goes away on time.
  useEffect(() => {
    const t = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(t);
  }, []);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [said.length]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const words = text.trim();
    if (!words) return;
    setError(null);
    try {
      const r = await api.save(words, kind);
      setSaid((s) => [...s, { item: r.item, undoUntil: Date.parse(r.undoUntil), undone: false }]);
      setText("");
    } catch (err) { setError((err as Error).message); }
  };

  const undo = async (id: number) => {
    try {
      await api.undo(id);
      setSaid((s) => s.map((x) => (x.item.id === id ? { ...x, undone: true } : x)));
    } catch (err) { setError((err as Error).message); }
  };

  const find = async (e: FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    try { setHits((await api.search(query)).hits); } catch (err) { setError((err as Error).message); }
  };

  return (
    <Page title="Chat">
      <p className="text-meta mb-4 text-text-secondary">
        What you say here is kept in your record at once. You can undo it for five minutes.
        Answers from a model come next.
      </p>

      <ol className="mb-4 flex flex-col gap-2" aria-label="What you said">
        {said.map(({ item, undoUntil, undone }) => (
          <li key={item.id} className={`ml-auto max-w-[85%] rounded-card px-4 py-2 ${undone ? "bg-surface-hover text-text-tertiary line-through" : "bg-action text-action-text"}`}>
            <div>{item.text}</div>
            <div className="text-meta mt-1 flex items-center justify-end gap-3 opacity-80">
              <span>{undone ? "Taken back" : `Kept as a ${item.kind === "commitment" ? "promise" : item.kind}`}</span>
              {!undone && Date.now() < undoUntil && (
                <button type="button" className="underline" onClick={() => undo(item.id)}>Undo</button>
              )}
            </div>
          </li>
        ))}
      </ol>
      <div ref={end} />

      <form onSubmit={save} className="mb-8 flex flex-col gap-2">
        <textarea aria-label="Say something to keep" placeholder="Say something to keep" rows={2}
          className={`${fieldClass} py-2`} value={text} onChange={(e) => setText(e.target.value)} />
        <div className="flex items-center gap-2">
          <select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value as Kind)}
            className="text-button min-h-tap rounded-control border border-border-control bg-surface px-2 text-text">
            {KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
          </select>
          <div className="flex-1" />
          <Button type="submit" disabled={!text.trim()}>Keep</Button>
        </div>
      </form>

      <h2 className="text-card-title mb-2">Find in your record</h2>
      <form onSubmit={find} className="mb-4 flex gap-2">
        <input aria-label="Find" placeholder="What did I decide about…" className={fieldClass} value={query}
          onChange={(e) => setQuery(e.target.value)} />
        <Button type="submit" quiet disabled={!query.trim()}>Find</Button>
      </form>

      {hits && hits.length === 0 && <p className="text-text-secondary">Nothing found.</p>}
      {hits && hits.length > 0 && (
        <ul className="flex flex-col gap-2">
          {hits.map(({ item }) => (
            <li key={item.id} className="rounded-card border border-border bg-surface px-4 py-3">
              <div>{item.text}</div>
              <details className="text-meta mt-1 text-text-secondary">
                <summary className="cursor-pointer">Source</summary>
                <div className="mt-1">
                  {item.source.title}{item.source.locator ? ` (${item.source.locator})` : ""}.{" "}
                  {item.origin === "said" ? "You said it" : item.origin === "checked" ? "Checked against its source" : "Inferred"},{" "}
                  {new Date(item.importedAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}.
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="text-meta mt-3 text-danger">{error}</p>}
    </Page>
  );
}
