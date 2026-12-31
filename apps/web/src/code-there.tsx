// The owner's projects on the code host that are not here yet, to tick several of them and have them here in one go. Each is added as
// if its address had been typed, one after the other, and one that cannot be says why.
import { useEffect, useState } from "react";
import { api } from "./api.ts";
import { recentDay } from "./dates.ts";
import { Button, cx, fieldBase } from "./ui.tsx";
import * as M from "./code-there-model.ts";
import type { There } from "./code-there-model.ts";
import type { BuildingView } from "./building-model.ts";

export function CodeThere({ view, onView, onAdded }: { view: BuildingView; onView: (v: BuildingView) => void; /** One was added, and nothing went wrong. */ onAdded?: (project: { id: number; name: string }) => void }) {
  const [there, setThere] = useState<There[] | null>(null);
  const [projects, setProjects] = useState<{ id: number; name: string }[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  /** What is ticked, and the project it goes to. Null is a new one. */
  const [picked, setPicked] = useState<ReadonlyMap<string, number | null>>(new Map());
  const [all, setAll] = useState(false);
  const [now, setNow] = useState<string | null>(null);
  const [done, setDone] = useState(0);
  const [not, setNot] = useState<ReadonlyMap<string, string>>(new Map());
  const load = (): void => {
    void Promise.all([api.buildingThere(), api.projects()]).then(([t, p]) => { setThere(t); setProjects(p.projects); setFailed(null); }).catch((e: unknown) => setFailed(e instanceof Error && e.message !== "" ? e.message : "Your projects could not be listed."));
  };
  useEffect(load, []);
  if (failed !== null) return <p className="break-words text-sm text-text-secondary">{failed}</p>;
  if (there === null) return <p role="status" className="text-sm text-text-secondary">Looking on {view.host.name}…</p>;
  if (there.length === 0) return <p role="status" className="text-sm text-text-secondary">{M.thereAdded(done)}</p>;
  const free = projects.filter((p) => !view.code.some((c) => c.project.id === p.id));
  const rows = all ? there : there.filter((r, i) => i < M.THERE_MOST || picked.has(r.repo));
  const twice = M.twice([...picked].map(([repo, into]) => ({ repo, into })));
  const tick = (repo: string, on: boolean): void => { const next = new Map(picked); if (on) next.set(repo, M.belongsTo(repo, free)); else next.delete(repo); setPicked(next); setDone(0); };
  const add = async (): Promise<void> => {
    if (now !== null || picked.size === 0 || twice !== null) return;
    const bad = new Map<string, string>(), left = new Map(picked);
    let n = 0, last: { id: number; name: string } | undefined;
    setNot(bad); setDone(0);
    for (const [repo, into] of picked) {
      setNow(repo);
      try { const next = await api.buildingCode(into ?? "new", { repo, branch: null, checks: null }); last = next.code.find((c) => c.project.id === next.project)?.project; onView(next); left.delete(repo); n++; } catch (e) { bad.set(repo, e instanceof Error && e.message !== "" ? e.message : "It could not be added."); }
    }
    setNow(null); setPicked(left); setNot(new Map(bad)); setDone(n);
    if (n === 1 && bad.size === 0 && last !== undefined && onAdded !== undefined) onAdded(last); else load();
  };
  return (
    <section aria-label={M.THERE_TITLE} className="flex flex-col gap-3">
      <div><h3 className="text-md font-medium text-text">{M.THERE_TITLE}</h3><p className="text-sm text-text-secondary">{M.THERE_HINT}</p></div>
      <ul className="list-group">
        {rows.map((r) => {
          const on = picked.has(r.repo), wrong = not.get(r.repo);
          return (
            <li key={r.repo} className="list-row flex flex-col px-4 py-2">
              <label className="flex min-h-tap cursor-pointer items-center gap-3">
                <input type="checkbox" checked={on} disabled={now !== null} onChange={(e) => tick(r.repo, e.target.checked)} className="size-5 shrink-0 accent-accent" />
                <span className="min-w-0 flex-1"><span className="block truncate text-md text-text">{M.nameOfRepo(r.repo)}</span><span className="block truncate text-sm text-text-secondary">{now === r.repo ? "Being added…" : `${r.repo}${r.at === null ? "" : `, last change ${recentDay(new Date(r.at))}`}`}</span></span>
              </label>
              {on && free.length > 0 && (
                <label className="mb-2 ml-8 flex min-w-0 flex-col text-sm text-text-secondary">It belongs to
                  <select value={picked.get(r.repo) ?? ""} disabled={now !== null} onChange={(e) => { const next = new Map(picked); next.set(r.repo, e.target.value === "" ? null : Number(e.target.value)); setPicked(next); }} className={cx(fieldBase, "mt-1 h-tap border-border-control active:bg-surface-selected")}>
                    <option value="">{M.THERE_NEW}</option>
                    {free.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </label>
              )}
              {wrong !== undefined && <p role="alert" className="mb-2 ml-8 break-words text-sm text-danger">{wrong}</p>}
            </li>
          );
        })}
      </ul>
      {there.length > rows.length && <div><Button look="quiet" onClick={() => setAll(true)}>{M.thereMore(there.length - rows.length)}</Button></div>}
      {twice !== null && <p role="alert" className="break-words text-sm text-danger">{twice}</p>}
      <div className="flex flex-wrap items-center gap-3">
        {picked.size > 0 && <Button waiting={now !== null} disabled={twice !== null} onClick={() => { void add(); }}>{M.thereAdd(picked.size)}</Button>}
        <p role="status" className="text-md text-text-secondary">{M.thereAdded(done)}</p>
      </div>
    </section>
  );
}
