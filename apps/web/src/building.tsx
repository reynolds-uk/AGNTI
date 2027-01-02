// Changes to a project's code: asking for one, and where each project's code is. One change has a page of its own.
// Design: the sentence comes first. What is needed only once (the code's address, a key) is asked for in the same place, when it is needed.
import { useKeptPage } from "./kept-page.ts";
import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronRight, Plus } from "lucide-react";
import { api } from "./api.ts";
import type { Project } from "./api.ts";
import { openAddress } from "./address.ts";
import { Dialog, Sheet } from "./overlays.tsx";
import { Button, Field, ListGroup, ListRow, cx, fieldBase } from "./ui.tsx";
import { AisWords, PageButton } from "./ais-parts.tsx";
import * as M from "./building-model.ts";
import type { BuildingView, ProjectCode, WholeChange } from "./building-model.ts";
import { CodeThere } from "./code-there.tsx";
import { heldWords, holdWords } from "./typed-words.ts";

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
        <div className="my-3"><PageButton href={host.keyPage}>Make a key on {host.name}</PageButton></div>
        <ol className=" list-decimal pl-5 text-text-secondary">{host.steps.map((s) => <li key={s} className="mt-1">{s}</li>)}</ol>
      </div>
      <Field label="The key" type="password" value={value} autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(e) => onChange(e.target.value)} hint={`It is kept in a file on your own computer and sent to ${host.name} only.`} />
    </div>
  );
}

/** As many letters as the server takes. */
const MOST = 8000;
/** How many pieces are shown before the rest is asked for. */
const FEW = 5;
/** What was said in Chat, to press into the box. It copies words and asks no AI. */
function FromChat({ said, typed, onAdd }: { said: M.SaidBefore[]; typed: string; onAdd: (part: string) => void }) {
  const [all, setAll] = useState(false);
  const rows = said.flatMap((s) => s.parts.map((part, i) => ({ id: `${s.key}:${i}`, by: s.by, part })));
  if (rows.length === 0) return null;
  return (
    <section aria-label={M.SAID_BEFORE} className="flex flex-col gap-3">
      <div>
        <h3 className="text-sm font-medium text-text">{M.SAID_BEFORE}</h3>
        <p className="mt-1 text-sm text-text-secondary">{M.SAID_BEFORE_LINE}</p>
      </div>
      <ListGroup label={M.SAID_BEFORE}>
        {(all ? rows : rows.slice(0, FEW)).map((r) => {
          const has = M.hasPart(typed, r.part);
          return <ListRow key={r.id} title={<span className="line-clamp-3 whitespace-pre-line break-words">{r.part}</span>} line={has ? `Added. ${r.by}` : r.by} onClick={has ? undefined : () => onAdd(r.part)}
            trailing={has ? <Check aria-hidden className="size-4 text-text-secondary" strokeWidth={2} /> : <Plus aria-hidden className="size-4 text-text-tertiary" strokeWidth={1.75} />} />;
        })}
      </ListGroup>
      {!all && rows.length > FEW && <div><Button look="quiet" onClick={() => setAll(true)}>{`Show ${rows.length - FEW} more`}</Button></div>}
    </section>
  );
}

/** Asks for a change, or for more on one that is there. Also opened from Chat, with what was typed. */
export function NewChangeSheet({ open, view, start = "", said = [], projectId = null, from = null, onClose, onView, onMade }: {
  open: boolean; view: BuildingView; start?: string; /** What was said in Chat before it. */ said?: M.SaidBefore[]; projectId?: number | null; from?: Pick<WholeChange, "id" | "project"> | null; onClose: () => void; onView: (v: BuildingView) => void; onMade: (id: string) => void;
}) {
  const [ask, setAsk] = useState("");
  const [project, setProject] = useState("");
  const [repo, setRepo] = useState("");
  const [key, setKey] = useState("");
  const [ai, setAi] = useState("");
  const [long, setLong] = useState(false);
  const [projects, setProjects] = useState<Project[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const [empty, setEmpty] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const askId = useId();
  const place = `change:${from?.id ?? ""}`;
  useEffect(() => {
    if (!open) return;
    setAsk(start || heldWords(place)); setRepo(heldWords(`${place}:code`)); setKey(""); setFailed(null); setEmpty(false); setLong(false);
    setProject(from?.project ? String(from.project.id) : projectId !== null ? String(projectId) : view.code.length === 1 ? String(view.code[0]!.project.id) : "");
    if (from === null) void api.projects().then((r) => { setProjects(r.projects); if (r.projects.length === 0) setProject((p) => (p === "" ? M.NEW_PROJECT : p)); }).catch(() => { /* The ones with code are known already. */ });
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
    if (its === undefined && repo.trim() === "") { setFailed(`Say where its code is on ${view.host.name}.`); return; }
    if (!view.host.hasKey && key.trim() === "") { setFailed(`Put in a key to ${view.host.name}. The steps are above.`); return; }
    setWaiting(true);
    setFailed(null);
    try {
      if (!view.host.hasKey) onView(await api.buildingKey(key.trim()));
      let at = Number(project);
      if (its === undefined) {
        const next = await api.buildingCode(project === M.NEW_PROJECT ? M.NEW_PROJECT : at, { repo: repo.trim(), branch: null, checks: null });
        at = next.project ?? at;
        onView(next);
        setProject(String(at));
      }
      const made = await api.buildingAsk({ ask: ask.trim(), projectId: at, ai: by?.id ?? "", from: from?.id ?? null, ...(long ? { long } : {}) });
      holdWords(place, "");
      holdWords(`${place}:code`, "");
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
          <textarea ref={box} id={askId} value={ask} maxLength={MOST} onChange={(e) => { setAsk(e.target.value); holdWords(place, e.target.value); setEmpty(false); setFailed(null); }}
            aria-invalid={empty || undefined} aria-describedby={empty ? `${askId}-fault` : undefined} className={cx(fieldBase, "min-h-32 py-2", empty ? "border-danger" : "border-border-control")} />
          {empty && <p id={`${askId}-fault`} role="alert" className="mt-1 text-sm text-danger">Say what should change.</p>}
        </div>
        <FromChat said={said} typed={ask} onAdd={(part) => { const next = M.addPart(ask, part); if (next.length > MOST) { setFailed("That is too long to add. Take something out first."); return; } setAsk(next); holdWords(place, next); setEmpty(false); setFailed(null); }} />
        {from === null && (
          <Pick label="Which project" value={project} onChange={(v) => { setProject(v); setFailed(null); }} options={[{ value: "", label: "Choose one" }, ...[...names].map(([id, name]) => ({ value: String(id), label: name })), { value: M.NEW_PROJECT, label: "A new project" }]} />
        )}
        {project !== "" && its === undefined && (
          <Field label={`Where is its code on ${view.host.name}?`} value={repo} placeholder="you/shop" autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => { setRepo(e.target.value); holdWords(`${place}:code`, e.target.value); setFailed(null); }} hint={project === M.NEW_PROJECT ? M.NEW_PROJECT_HINT : "Paste the page's address, or type its name."} />
        )}
        {its !== undefined && <p className="-mt-3 break-words text-sm text-text-secondary">{its.repo}, {its.branch}</p>}
        {!view.host.hasKey && <KeyPart host={view.host} value={key} onChange={(v) => { setKey(v); setFailed(null); }} />}
        {can.length > 1 && <Pick label="Who builds it" value={by?.id ?? ""} options={can.map((a) => ({ value: a.id, label: a.name }))} onChange={setAi} />}
        <label className="flex min-h-tap cursor-pointer items-start gap-3 text-md text-text">
          <input type="checkbox" checked={long} onChange={(e) => setLong(e.target.checked)} className="mt-1 size-5 shrink-0 accent-accent" />
          <span className="min-w-0 break-words">{M.LONG_LABEL}<span className="mt-1 block text-sm text-text-secondary">{M.LONG_HINT}</span></span>
        </label>
        <p role="status" className={cx("text-sm", none === null ? "text-text-secondary" : "text-danger")}>{none !== null ? <AisWords words={none} /> : (by === null ? "" : `${can.length > 1 ? "" : `${by.name} builds it. `}${M.sentWords(by, M.fromNotes(ask, said))}`)}</p>
      </form>
    </Sheet>
  );
}

/** Where each project's code is, its checks, and the key. */
export function CodeSheet({ open, view, into = null, onClose, onView, onAdded }: { open: boolean; view: BuildingView; /** The project the code that is added belongs to. Left out, it gets one of its own. */ into?: { id: number; name: string } | null; onClose: () => void; onView: (v: BuildingView) => void; /** The code of this project is here now. */ onAdded?: (project: { id: number; name: string }) => void }) {
  const [one, setOne] = useState<ProjectCode | null>(null);
  const [repo, setRepo] = useState("");
  const [branch, setBranch] = useState("");
  const [checks, setChecks] = useState("");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [adding, setAdding] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const checksId = useId();
  useEffect(() => { if (open) { setOne(null); setKey(""); setFailed(null); setAdding(""); setDone(null); } }, [open]);
  const add = async (): Promise<void> => {
    if (busy !== null) return;
    // With a key alone, the owner's projects are listed to choose from.
    if (adding.trim() === "" && (into !== null || view.host.hasKey || key.trim() === "")) { setFailed(`Say where its code is on ${view.host.name}.`); return; }
    if (!view.host.hasKey && key.trim() === "") { setFailed(`Put in a key to ${view.host.name}. The steps are below.`); return; }
    setBusy("add"); setFailed(null); setDone(null);
    try {
      if (!view.host.hasKey) { onView(await api.buildingKey(key.trim())); setKey(""); }
      if (adding.trim() === "") return;
      const next = await api.buildingCode(into?.id ?? M.NEW_PROJECT, { repo: adding.trim(), branch: null, checks: null });
      const its = next.code.find((c) => c.project.id === next.project);
      onView(next); setAdding(""); setDone(its === undefined ? null : `${its.project.name} has its code here now.`);
      if (its !== undefined) onAdded?.(its.project);
    } catch (e) {
      setFailed(failWords(e, "That did not work. Try again."));
      void api.building().then(onView).catch(() => { /* What went wrong is said already. */ });
    } finally { setBusy(null); }
  };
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
          {into === null && view.host.hasKey && <CodeThere view={view} onView={onView} onAdded={onAdded} />}
          <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void add(); }}>
            <Field label={into === null ? M.ADD_CODE : `Where is the code of ${into.name} on ${view.host.name}?`} value={adding} placeholder="you/shop" autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => { setAdding(e.target.value); setFailed(null); setDone(null); }} hint={into === null ? (view.host.hasKey ? M.NEW_PROJECT_HINT : M.ADD_CODE_FIRST) : "Paste the page's address, or type its name."} />
            {!view.host.hasKey && <KeyPart host={view.host} value={key} onChange={(v) => { setKey(v); setFailed(null); }} />}
            <div className="flex flex-wrap items-center gap-3"><Button type="submit" look="secondary" waiting={busy === "add"}>Add it</Button><p role="status" className="text-md text-text-secondary">{done}</p></div>
          </form>
          {view.code.length > 0 && (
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
          ) : null}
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

/** For Chat: where the code of a project is, when a question is about code that is not here yet. */
export function CodeFromChat({ open, into, onClose, onView, onAdded }: { open: boolean; into: { id: number; name: string } | null; onClose: () => void; onView: (v: BuildingView) => void; onAdded: (project: { id: number; name: string }) => void }) {
  const [view, setView] = useKeptPage<BuildingView>("building");
  const [lost, setLost] = useState<string | null>(null);
  useEffect(() => { if (open) { setLost(null); void api.building().then(setView).catch((e: unknown) => setLost(failWords(e, "It could not be opened. Try again."))); } }, [open]);
  if (view === null) return <Dialog open={open && lost !== null} title="That did not open" body={lost ?? ""} action="Close" onAction={onClose} onCancel={onClose} />;
  return <CodeSheet open={open} view={view} into={into} onClose={onClose} onView={(v) => { setView(v); onView(v); }} onAdded={(p) => { onAdded(p); onClose(); }} />;
}

/** For Chat: what was typed, as a change to build. It reads the state itself, when it is opened. */
export function BuildFromChat({ open, start, said, projectId, onClose }: { open: boolean; start: string; said: M.SaidBefore[]; projectId: number | null; onClose: () => void }) {
  const [view, setView] = useKeptPage<BuildingView>("building");
  const [lost, setLost] = useState<string | null>(null);
  useEffect(() => { if (open) { setLost(null); void api.building().then(setView).catch((e: unknown) => setLost(failWords(e, "It could not be opened. Try again."))); } }, [open]);
  if (view === null) return <Dialog open={open && lost !== null} title="That did not open" body={lost ?? ""} action="Close" onAction={onClose} onCancel={onClose} />;
  return open && <NewChangeSheet open view={view} start={start} said={said} projectId={projectId} onClose={onClose} onView={setView} onMade={(id) => { onClose(); openAddress(`/build/${id}`); }} />;
}
