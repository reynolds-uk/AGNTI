// Find in your record: a sheet on a phone, a side panel on desk. Opened from the top bar (B9, B20).
import { useState } from "react";
import type { FormEvent } from "react";
import { Search } from "lucide-react";
import { api } from "../api.ts";
import type { Hit, Item } from "../api.ts";
import { Sheet, Sources } from "../overlays.tsx";
import type { SourceInfo } from "../overlays.tsx";
import { Button, Empty, ErrorState, SkeletonRows, Tag, fieldBase, cx, useShowSkeleton, useOnline } from "../ui.tsx";
import { KIND_LABEL } from "./Chat.tsx";

export function sourceOf(item: Item): SourceInfo {
  const kind: SourceInfo["kind"] = item.origin === "checked" ? "checked"
    : item.source.kind === "web" ? "web" : item.source.kind === "file" || item.source.kind === "pack" ? "document" : "said";
  return {
    title: item.source.title, locator: item.source.locator, kind,
    origin: item.origin, at: new Date(item.importedAt), passage: item.passage,
  };
}

export function SearchPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const skeleton = useShowSkeleton(loading);
  const online = useOnline();

  const find = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!online) return;
    if (!query.trim()) return;
    setLoading(true);
    setError(null);
    try { setHits((await api.search(query.trim())).hits); } catch (err) { setError((err as Error).message); } finally { setLoading(false); }
  };

  return (
    <Sheet open={open} title="Find in your record" onClose={onClose}>
      <form onSubmit={find} role="search" className="mb-4 flex gap-2">
        <div className="relative flex-1">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-tertiary" strokeWidth={1.75} />
          <input type="search" aria-label="Find in your record" placeholder="What did I decide about…" value={query}
            onChange={(e) => setQuery(e.target.value)} enterKeyHint="search" autoFocus
            className={cx(fieldBase, "h-tap border-border-control pl-9 lg:h-9")} />
        </div>
        <Button type="submit" look="secondary" disabled={!online || !query.trim()} why={!online ? "You're offline" : undefined} waiting={loading}>Find</Button>
      </form>
      {skeleton && <SkeletonRows />}
      {!loading && error && <ErrorState title="Couldn't search your record" reason={error} onRetry={() => void find()} />}
      {!loading && !error && hits?.length === 0 && (
        <Empty icon={Search} title="Nothing found">Try fewer words, or the words you used when you said it.</Empty>
      )}
      {!loading && !error && hits && hits.length > 0 && (
        <ul className="flex flex-col gap-3" aria-label="Found">
          {hits.map(({ item }) => (
            <li key={item.id} className="rounded-card border border-border bg-surface p-4">
              <div className="mb-1"><Tag>{KIND_LABEL[item.kind]}</Tag></div>
              <p className="text-md">{item.text}</p>
              <Sources items={[sourceOf(item)]} />
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}
