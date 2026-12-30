// Building on Work: the list of changes, asking for one, and where each project's code is. One change has a page of its own.
// Design: the sentence comes first. What is needed only once (the code's address, a key) is asked for in the same place, when it is needed.
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, Plus } from "lucide-react";
import { api } from "./api.ts";
import type { Project } from "./api.ts";
import { openAddress } from "./address.ts";
import { Dialog, Sheet } from "./overlays.tsx";
import { frontPanel } from "./panel-room.ts";
import { Button, Field, ListGroup, ListRow, SectionHeader, SkeletonRows, cx, fieldBase, useDesk, useShowSkeleton } from "./ui.tsx";
import { TextLink } from "./ais-parts.tsx";
import * as M from "./building-model.ts";
import type { BuildingView, ProjectCode, WholeChange } from "./building-model.ts";
import { heldWords, holdWords } from "./typed-words.ts";

const LOOK_MS = 2_500;
const REST_MS = 30_000;
export const failWords = (e: unknown, other: string): string => (e instanceof Error && e.message !== "" ? e.message : other);

function Pick({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col">
      <label htmlFor={id} className="mb-2 text-sm font-medium text-text">{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={cx(fieldBase, "h-tap border-border-control active:bg-surface-selected")}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

/** How a key is made, and the box for it. Shown until there is one. */
function KeyPart({ host, value, onChange }: { host: BuildingView["host"]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="text-md text-text">
        <p>AGNTI needs a key to {host.name}, once.</p>
        <TextLink out href={host.keyPage}>Make a key on {host.name}</TextLink>
        <ol className="mt-2 list-decimal pl-5 text-text-secondary">{host.steps.map((s) => <li key={s} className="mt-1">{s}</li>)}</ol>
      </div>
      <Field label="The key" type="password" value={value} autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(e) => onChange(e.target.value)} hint={`It is kept in a file on your own computer and sent to ${host.name} only.`} />
    </div>
  );
}

/** Asks for a change, or for more on one that is there. Also opened from Chat, with what was typed. */
export function NewChangeSheet({ open, view, start = "", projectId = null, from = null, onClose, onView, onMade }: {
  open: boolean; view: BuildingView; start?: string; projectId?: number | null; from?: Pick<WholeChange, "id" | "project"> | null; onClose: () => void; onView: (v: BuildingView) => void; onMade: (id: string) => void;
}) {
  const [ask, setAsk] = useState("");
  const [project, setProject] = useState("");
  const [repo, setRepo] = useState("");
  const [key, setKey] = useState("");
  const [ai, setAi] = useState("");
  const [projects, setProjects] = useState<Project[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const [empty, setEmpty] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const askId = useId();
  const place = `change:${from?.id ?? ""}`;
  useEffect(() => {
    if (!open) return;
    setAsk(start || heldWords(place)); setRepo(""); setKey(""); setFailed(null); setEmpty(false);
    setProject(from?.project ? String(from.project.id) : projectId !== null ? String(projectId) : view.code.length === 1 ? String(view.code[0]!.project.id) : "");
    if (from === null) void api.projects().then((r) => setProjects(r.projects)).catch(() => { /* The ones with code are known already. */ });
    const timer = setTimeout(() => { const b = box.current; if (b) { b.focus(); b.setSelectionRange(b.value.length, b.value.length); } }, 60);
    return () => clearTimeout(timer);
  }, [open, start, from?.id, projectId]);
  const its = view.code.find((c) => String(c.project.id) === project);
  const none = M.noBuilderWords(view);
  const by = M.builderFor(view, ai);
  const can = view.ais.filter((a) => a.why === null);
  const names = new Map([...view.code.map((c) => [c.project.id, c.project.name] as const), ...projects.map((p) => [p.id, p.name] as const)]);
  const build = async (): Promise<void> => {
    if (waiting) return;
    if (ask.trim() === "") { setEmpty(true); box.current?.focus(); return; }
    if (project === "") { setFailed("Choose the project it is for."); return; }
    setWaiting(true);
    setFailed(null);
    try {
      if (!view.host.hasKey) onView(await api.buildingKey(key.trim()));
      if (its === undefined) onView(await api.buildingCode(Number(project), { repo: repo.trim(), branch: null, checks: null }));
      const made = await api.buildingAsk({ ask: ask.trim(), projectId: Number(project), ai: by?.id ?? "", from: from?.id ?? null });
      holdWords(place, "");
      onView(made);
      onMade(made.made ?? "");
    } catch (e) {
      setFailed(failWords(e, "It could not be started. Try again."));
      // A key that was refused has to be asked for again, here.
      void api.building().then(onView).catch(() => { /* What went wrong is said already. */ });
    } finally { setWaiting(false); }
  };
  return (
    <Sheet open={open} title={from === null ? M.BUILDING_NEW : "Ask for a change to it"} onClose={onClose}
      footer={(
        <div className="flex w-full flex-col gap-2">
          {failed !== null && <p role="alert" className="break-words text-md text-danger">{failed}</p>}
          <Button wide waiting={waiting} disabled={none !== null} why={none ?? undefined} onClick={() => { void build(); }}>Build it</Button>
        </div>
      )}>
      <form className="flex flex-col gap-6" onSubmit={(e) => { e.preventDefault(); void build(); }}>
        <div className="flex flex-col">
          <label htmlFor={askId} className="mb-2 text-sm font-medium text-text">What should change?</label>
          <textarea ref={box} id={askId} value={ask} maxLength={8000} onChange={(e) => { setAsk(e.target.value); holdWords(place, e.target.value); setEmpty(false); setFailed(null); }}
            aria-invalid={empty || undefined} aria-describedby={empty ? `${askId}-fault` : undefined} className={cx(fieldBase, "min-h-32 py-2", empty ? "border-danger" : "border-border-control")} />
          {empty && <p id={`${askId}-fault`} role="alert" className="mt-1 text-sm text-danger">Say what should change.</p>}
        </div>
        {from === null && (
          <Pick label="Which project" value={project} onChange={(v) => { setProject(v); setFailed(null); }} options={[{ value: "", label: "Choose one" }, ...[...names].map(([id, name]) => ({ value: String(id), label: name }))]} />
        )}
        {project !== "" && its === undefined && (
          <Field label={`Where is its code on ${view.host.name}?`} value={repo} placeholder="you/shop" autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => { setRepo(e.target.value); setFailed(null); }} hint="Paste the page's address, or type its name." />
        )}
        {its !== undefined && <p className="-mt-3 break-words text-sm text-text-secondary">{its.repo}, {its.branch}</p>}
        {!view.host.hasKey && <KeyPart host={view.host} value={key} onChange={(v) => { setKey(v); setFailed(null); }} />}
        {can.length > 1 && <Pick label="Who builds it" value={by?.id ?? ""} options={can.map((a) => ({ value: a.id, label: a.name }))} onChange={setAi} />}
        <p role="status" className={cx("text-sm", none === null ? "text-text-secondary" : "text-danger")}>{none ?? (by === null ? "" : `${can.length > 1 ? "" : `${by.name} builds it. `}${M.sentWords(by)}`)}</p>
      </form>
    </Sheet>
  );
}

/** Where each project's code is, its checks, and the key. */
function CodeSheet({ open, view, onClose, onView }: { open: boolean; view: BuildingView; onClose: () => void; onView: (v: BuildingView) => void }) {
  const [one, setOne] = useState<ProjectCode | null>(null);
  const [repo, setRepo] = useState("");
  const [branch, setBranch] = useState("");
  const [checks, setChecks] = useState("");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const checksId = useId();
  useEffect(() => { if (open) { setOne(null); setKey(""); setFailed(null); } }, [open]);
  const pick = (c: ProjectCode): void => { setOne(c); setRepo(c.repo); setBranch(c.branch); setChecks(M.checksToText(c.checks)); setFailed(null); };
  const act = async (what: string, call: () => Promise<BuildingView>): Promise<void> => {
    if (busy !== null) return;
    setBusy(what);
    setFailed(null);
    try { onView(await call()); setOne(null); setKey(""); } catch (e) { setFailed(failWords(e, "That did not work. Try again.")); } finally { setBusy(null); }
  };
  return (
    <Sheet open={open} title={one === null ? M.BUILDING_CODE : one.project.name} onClose={() => { if (one === null) onClose(); else setOne(null); }}
      footer={one === null ? undefined : <Button wide waiting={busy === "save"} onClick={() => { void act("save", () => api.buildingCode(one.project.id, { repo: repo.trim(), branch: branch.trim(), checks: M.textToChecks(checks) })); }}>Save</Button>}>
      {one === null ? (
        <div className="flex flex-col gap-8">
          {view.code.length === 0 ? <p className="text-md text-text-secondary">No project has its code here yet. You are asked for it when you ask for the first change.</p> : (
            <ListGroup label={M.BUILDING_CODE}>
              {view.code.map((c) => <ListRow key={c.project.id} title={c.project.name} line={<span className="break-words">{c.repo}, {c.branch}</span>} onClick={() => pick(c)} trailing={<ChevronRight aria-hidden className="size-4 text-text-tertiary" strokeWidth={1.75} />} />)}
            </ListGroup>
          )}
          {view.host.hasKey ? (
            <div className="flex flex-col gap-3">
              <p className="text-md text-text">AGNTI has a key to {view.host.name}.</p>
              <div><Button look="danger-quiet" waiting={busy === "key"} onClick={() => { void act("key", () => api.buildingKeyAway()); }}>Take the key away</Button></div>
              <p className="text-sm text-text-secondary">That removes it from this computer. End it on {view.host.name} as well.</p>
            </div>
          ) : (
            <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void act("key", () => api.buildingKey(key.trim())); }}>
              <KeyPart host={view.host} value={key} onChange={setKey} />
              <div><Button type="submit" look="secondary" waiting={busy === "key"}>Keep this key</Button></div>
            </form>
          )}
          {failed !== null && <p role="alert" className="break-words text-md text-danger">{failed}</p>}
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          <Field label={`Its address on ${view.host.name}`} value={repo} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => setRepo(e.target.value)} />
          <Field label="Branch" value={branch} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => setBranch(e.target.value)} hint="Changes start from it, and are put into it." />
          <div className="flex flex-col">
            <label htmlFor={checksId} className="mb-2 text-sm font-medium text-text">Checks, one on a line</label>
            <textarea id={checksId} value={checks} rows={4} placeholder="npm test" autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => setChecks(e.target.value)} className={cx(fieldBase, "min-h-24 border-border-control py-2 font-mono lg:text-sm")} />
            <p className="mt-1 text-sm text-text-secondary">Commands that say whether the code is sound. Left empty, AGNTI runs the ones the project names itself: types, style and tests. They run without the internet.</p>
          </div>
          {failed !== null && <p role="alert" className="break-words text-md text-danger">{failed}</p>}
          <div><Button look="danger-quiet" waiting={busy === "away"} onClick={() => { void act("away", () => api.buildingCodeAway(one.project.id)); }}>Leave this project's code alone</Button></div>
        </div>
      )}
    </Sheet>
  );
}

export function BuildingSection({ beside = null, online = true }: { beside?: HTMLElement | null; online?: boolean }) {
  const desk = useDesk();
  const [view, setView] = useState<BuildingView | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const [code, setCode] = useState(false);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const look = (): void => { void api.building().then((v) => { if (live.current) { setView(v); setLost(null); } }).catch((e: unknown) => { if (live.current) setLost(failWords(e, "The changes could not be read.")); }); };
  useEffect(() => { if (online) look(); }, [online]);
  const running = view !== null && view.running !== null;
  useEffect(() => {
    if (!online) return;
    const timer = setInterval(() => { if (!document.hidden) look(); }, running ? LOOK_MS : REST_MS);
    return () => clearInterval(timer);
  }, [online, running]);
  const skeleton = useShowSkeleton(view === null && lost === null && online);
  const why = !online ? "You are offline" : running ? "One change is made at a time" : undefined;
  const sheets = view !== null && (
    <>
      {making && <NewChangeSheet open view={view} onClose={() => setMaking(false)} onView={setView} onMade={(id) => openAddress(`/build/${id}`)} />}
      {code && <CodeSheet open view={view} onClose={() => setCode(false)} onView={setView} />}
    </>
  );
  return (
    <section aria-label={M.BUILDING_TITLE} className="mt-16 flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionHeader title={M.BUILDING_TITLE} count={view !== null && view.changes.length > 0 ? view.changes.length : undefined} />
        <div className="flex flex-wrap items-center gap-2">
          {view !== null && (view.code.length > 0 || view.host.hasKey) && <Button look="quiet" onClick={() => { setMaking(false); setCode(true); frontPanel(M.BUILDING_CODE); }}>{M.BUILDING_CODE}</Button>}
          <Button icon={Plus} look="secondary" onClick={() => { setCode(false); setMaking(true); frontPanel(M.BUILDING_NEW); }} disabled={!online || view === null || running} why={why}>{M.BUILDING_NEW}</Button>
        </div>
      </div>
      {skeleton && <SkeletonRows rows={1} label="Loading the changes" />}
      {lost !== null && view === null && <div className="flex flex-col items-start gap-3"><p role="alert" className="break-words text-md text-danger">{lost}</p><Button look="secondary" onClick={look}>Try again</Button></div>}
      {view !== null && view.changes.length === 0 && <p className="max-w-reading text-md text-text-secondary">{M.BUILDING_OFFER}</p>}
      {view !== null && view.changes.length > 0 && (
        <ListGroup label={M.BUILDING_TITLE}>
          {view.changes.map((c) => {
            const state = M.rowWords(c);
            return (
              <li key={c.id} className="list-row">
                <button type="button" onClick={() => openAddress(`/build/${c.id}`)}
                  className="flex min-h-tap w-full items-start gap-3 px-4 py-4 text-left transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2">
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className={cx("line-clamp-2 break-words text-lg text-text", !c.seen && c.state !== "working" && "font-semibold")}>{c.title}</span>
                    <span className="break-words text-sm text-text-secondary">{c.project?.name ?? c.repo}, by {c.aiName}</span>
                    <span className={cx("line-clamp-2 break-words text-sm", state.bad ? "text-danger" : "text-text-secondary")}>{state.words}</span>
                  </span>
                  <ChevronRight aria-hidden className="mt-1 size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />
                </button>
              </li>
            );
          })}
        </ListGroup>
      )}
      {desk && beside ? createPortal(sheets, beside) : sheets}
    </section>
  );
}

/** For Chat: what was typed, as a change to build. It reads the state itself, when it is opened. */
export function BuildFromChat({ open, start, projectId, onClose }: { open: boolean; start: string; projectId: number | null; onClose: () => void }) {
  const [view, setView] = useState<BuildingView | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  useEffect(() => { if (open) { setLost(null); void api.building().then(setView).catch((e: unknown) => setLost(failWords(e, "It could not be opened. Try again."))); } }, [open]);
  if (view === null) return <Dialog open={open && lost !== null} title="That did not open" body={lost ?? ""} action="Close" onAction={onClose} onCancel={onClose} />;
  return open && <NewChangeSheet open view={view} start={start} projectId={projectId} onClose={onClose} onView={setView} onMade={(id) => { onClose(); openAddress(`/build/${id}`); }} />;
}
