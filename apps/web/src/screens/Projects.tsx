// The things the owner works on; the record keeps each one apart (DS1 B6, B10, B20).
// Design: projects are grouped under Work and Personal, each heading with its true count.
// Design: project rows wrap a long name to two lines and say how many items they hold and when they last changed.
// Design: pack rows wrap a long name to two lines and say their counts and when they were last loaded.
// Design: empty states are one quiet row in the list, not a large card with its own button.
// Design: item dates say what they are ("Added the 15th") and the Items heading counts the rows under it.
// Design: offline is one quiet row rather than a repeated card for projects and packs.
// Design: list rows carry no leading folder icon; the group heading already says what the list is.
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ChevronRight, FileUp, Plus } from "lucide-react";
import { api } from "../api.ts";
import { ProjectRow, StandHead, AcrossHead, useAcross } from "../across.tsx";
import { inOrder, nothingKept } from "../across-model.ts";
import { putInRows } from "../first-day-model.ts";
import { useSample } from "../sample.tsx";
import { StartRows } from "../start-rows.tsx";
import type { StartGo } from "../start-rows.tsx";
import { BRING_IN_TITLE } from "../start-words.ts";
import { signedOut } from "../signed-out.ts";
import { Page, Button, ErrorState, Field, ListGroup, ListRow, SectionHeader, Segmented, SkeletonRows, Tag, useDesk, useOnline } from "../ui.tsx";
import { Sheet, Dialog } from "../overlays.tsx";
import { skeletonCount } from "../skeleton-count.ts";
import { useShownLoading } from "../use-shown-loading.ts";
import { getPacks } from "../packs-api.ts";
import { PACKS_RETRY_LABEL, packSheet, packsAnnouncement, packsSurface } from "../packs-model.ts";
import type { PackSummary } from "../packs-model.ts";
import { keepLastGood, readLastGood } from "../last-good.ts";
import { isOfflineFailure, staleWords } from "../last-good-model.ts";
import type { LastGoodEntry } from "../last-good-model.ts";
import {
  PROJECTS_ADDED,
  PROJECTS_ADD_NAME_WHY,
  PROJECTS_EMPTY_ACTION,
  PROJECTS_ADD_OFFLINE_BODY,
  PROJECTS_OFFLINE_WHY,
  PROJECTS_RETRY_LABEL,
  PROJECT_DETAIL_RETRY_LABEL,
  projectDetailAnnouncement,
  projectDetailSurface,
  projectsAnnouncement,
  projectsSurface,
} from "../projects-model.ts";
import type { ProjectItem, ProjectSummary } from "../projects-model.ts";
import { plainReason, statusReason } from "../went-wrong.ts";

let last: number | null = null;

const LIFE = [
  { value: "work" as const, label: "Work" },
  { value: "personal" as const, label: "Personal" },
];

interface ProjectsKept {
  projects: ProjectSummary[];
  packs: PackSummary[] | null;
}

function looksLikeProject(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return typeof record.id === "number" && typeof record.name === "string"
    && (record.life === "work" || record.life === "personal");
}

function looksLikePack(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return typeof record.name === "string" && typeof record.files === "number"
    && typeof record.items === "number" && typeof record.lastImported === "string";
}

function keptProjects(value: unknown): ProjectsKept | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (!Array.isArray(record.projects) || !record.projects.every(looksLikeProject)) return null;
  const packs = record.packs;
  if (packs !== null && packs !== undefined
    && (!Array.isArray(packs) || !packs.every(looksLikePack))) {
    return null;
  }
  return {
    projects: record.projects as ProjectSummary[],
    packs: Array.isArray(packs) ? packs as PackSummary[] : null,
  };
}

async function fetchProject(id: number): Promise<{ project: ProjectSummary; items: ProjectItem[] }> {
  const res = await fetch(`/api/projects/${encodeURIComponent(String(id))}/items`, {
    credentials: "same-origin",
  });
  let data: unknown = null;
  try { data = await res.json(); } catch { data = null; }
  if (res.status === 401) signedOut();
  if (!res.ok) {
    const reason = data && typeof data === "object" && "error" in data
      && typeof (data as { error?: unknown }).error === "string"
      && (data as { error: string }).error.length > 0
      ? plainReason((data as { error: string }).error)
      : statusReason(res.status);
    throw new Error(reason);
  }
  if (!data || typeof data !== "object" || !("project" in data) || !("items" in data)
    || !Array.isArray((data as { items: unknown }).items)) {
    throw new Error("The answer from AGNTI could not be read. Try again.");
  }
  return data as { project: ProjectSummary; items: ProjectItem[] };
}

export function Projects({ adding, onAdding, onOpenProject, onStart, onAskAll, refreshKey = 0 }: {
  adding: boolean;
  onAdding: (open: boolean) => void;
  /** When given, choosing a project opens its own page at /projects/<id>. */
  onOpenProject?: (id: number) => void;
  /** Opens the shell's own sheet, here the one that brings in notes. */
  onStart?: (go: StartGo) => void;
  /** Opens Chat on the whole record. */
  onAskAll?: () => void;
  /** Changes when notes were kept or brought in, so the counts are read again. */
  refreshKey?: number;
}) {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [packs, setPacks] = useState<PackSummary[] | null>(null);
  const [packsError, setPacksError] = useState<string | null>(null);
  const [chosenPack, setChosenPack] = useState<PackSummary | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [life, setLife] = useState<ProjectSummary["life"]>("work");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detailProject, setDetailProject] = useState<ProjectSummary | null>(null);
  const [detailItems, setDetailItems] = useState<ProjectItem[] | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const detailRequest = useRef(0);
  const [lastGood, setLastGood] = useState<LastGoodEntry | null>(() => readLastGood("projects"));
  const [projectsFailure, setProjectsFailure] = useState(false);
  const [packsFailure, setPacksFailure] = useState(false);
  const projectsRef = useRef<ProjectSummary[] | null>(null);
  const packsRef = useRef<PackSummary[] | null>(null);
  const sample = useSample();
  // Where each one stands is asked for after the list, which never waits for it.
  const desk = useDesk();
  const across = useAcross(refreshKey);
  const online = useOnline();
  const canAct = online && !projectsFailure && !packsFailure;
  const packsLoading = packs === null && packsError === null;
  const loading = projectsLoading || packsLoading || detailLoading;
  const shownLoading = useShownLoading(loading);
  const held = useRef({ projects: false, packs: false, detail: false });
  if (projectsLoading) held.current.projects = true;
  if (packsLoading) held.current.packs = true;
  if (detailLoading) held.current.detail = true;
  if (!projectsLoading && !packsLoading && !detailLoading && !shownLoading) {
    held.current = { projects: false, packs: false, detail: false };
  }
  const showProjectsLoading = projectsLoading || (shownLoading && held.current.projects);
  const showPacksLoading = packsLoading || (shownLoading && held.current.packs);
  const showDetailLoading = detailLoading || (shownLoading && held.current.detail);

  const closeSheet = () => {
    if (name.trim()) { setDiscardOpen(true); return; }
    onAdding(false); setSaveError(null);
  };

  const load = () => {
    if (projectsRef.current === null) setProjectsLoading(true);
    setLoadError(null);
    return api.projects()
      .then((r) => {
        const list = r.projects as unknown as ProjectSummary[];
        last = list.length;
        projectsRef.current = list;
        setProjects(list);
        setProjectsFailure(false);
        const kept = keepLastGood("projects", { projects: list, packs: packsRef.current });
        if (kept) setLastGood(kept);
      })
      .catch((e) => {
        setProjectsFailure(isOfflineFailure(e));
        setLoadError((e as Error).message);
      })
      .finally(() => setProjectsLoading(false));
  };
  useEffect(() => { void load(); }, [online, refreshKey]);

  const loadPacks = useCallback(() => {
    setPacksError(null);
    return getPacks()
      .then((list) => {
        packsRef.current = list;
        setPacks(list);
        setPacksFailure(false);
        if (projectsRef.current !== null) {
          const kept = keepLastGood("projects", { projects: projectsRef.current, packs: list });
          if (kept) setLastGood(kept);
        }
      })
      .catch((cause) => {
        setPacksFailure(isOfflineFailure(cause));
        setPacksError(cause instanceof Error ? cause.message : "The packs could not be loaded.");
      });
  }, []);
  useEffect(() => { void loadPacks(); }, [loadPacks, online, refreshKey]);

  useEffect(() => {
    if (!online || (!projectsFailure && !packsFailure)) return;
    const timer = window.setInterval(() => {
      if (projectsFailure) void load();
      if (packsFailure) void loadPacks();
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [online, projectsFailure, packsFailure, loadPacks]);

  const closeProject = () => {
    detailRequest.current++;
    setSelectedId(null);
    setDetailProject(null);
    setDetailItems(null);
    setDetailError(null);
    setDetailLoading(false);
  };

  const loadDetail = (id: number) => {
    const ticket = ++detailRequest.current;
    setDetailError(null);
    setDetailLoading(true);
    return fetchProject(id)
      .then((reply) => {
        if (ticket !== detailRequest.current) return;
        setDetailProject(reply.project);
        setDetailItems(reply.items);
      })
      .catch((error) => {
        if (ticket !== detailRequest.current) return;
        setDetailError(error instanceof Error ? error.message : "The project's items could not be loaded.");
      })
      .finally(() => {
        if (ticket !== detailRequest.current) return;
        setDetailLoading(false);
      });
  };

  const openProject = (id: number) => {
    if (onOpenProject) {
      closeProject();
      onOpenProject(id);
      return;
    }
    const list = projects ?? (lastGood === null ? null : keptProjects(lastGood.data)?.projects ?? null);
    setChosenPack(null);
    setSelectedId(id);
    setDetailProject(list?.find((project) => project.id === id) ?? null);
    setDetailItems(null);
    setDetailError(null);
    void loadDetail(id);
  };

  const openPack = (pack: PackSummary) => {
    closeProject();
    setChosenPack(pack);
  };

  useEffect(() => {
    if (!adding) return;
    setChosenPack(null);
    setNotice("");
    detailRequest.current++;
    setSelectedId(null);
    setDetailProject(null);
    setDetailItems(null);
    setDetailError(null);
    setDetailLoading(false);
  }, [adding]);

  const add = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!canAct) return;
    if (!name.trim() || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await api.addProject(name.trim(), life);
      setName("");
      setNotice(PROJECTS_ADDED);
      across.look();
      onAdding(false);
      await load();
    } catch (err) { setSaveError((err as Error).message); }
    finally { setSaving(false); }
  };

  const now = new Date();
  const cachedProjects = lastGood === null ? null : keptProjects(lastGood.data);
  const projectsOffline = !online || projectsFailure;
  const packsOffline = !online || packsFailure;
  const projectsStale = projectsOffline && cachedProjects !== null;
  const cachedPacks = cachedProjects?.packs ?? null;
  const packsStale = packsOffline && cachedPacks !== null;
  const staleEntry = projectsStale || packsStale ? lastGood : null;
  const staleLineText = staleEntry === null ? null : staleWords(staleEntry.savedAt);
  const shownProjects = projectsStale && cachedProjects !== null ? cachedProjects.projects : projects;
  const shownPacks = packsStale && cachedPacks !== null ? cachedPacks : packs;
  const projectsState = projectsSurface({
    online: projectsStale ? true : online,
    loading: projectsStale ? false : showProjectsLoading,
    error: projectsStale ? null : loadError,
    projects: shownProjects,
    now,
  });
  const packsState = packsSurface({
    online: packsStale ? true : online,
    loading: packsStale ? false : showPacksLoading,
    error: packsStale ? null : packsError,
    packs: shownPacks,
    now,
  });
  const sheet = chosenPack === null ? null : packSheet(chosenPack, now);
  const selectedProject = detailProject
    ?? (selectedId !== null ? projects?.find((project) => project.id === selectedId) ?? null : null);
  const detailState = projectDetailSurface({
    online,
    loading: showDetailLoading,
    error: detailError,
    project: selectedProject,
    items: detailItems,
    now,
  });
  const packsCount = packsState.kind === "one" || packsState.kind === "many"
    ? packsState.packs.length
    : packsState.kind === "empty"
      ? 0
      : undefined;

  return (
    <Page title="Projects" wide="full" actions={desk && projectsState.kind !== "empty" ? (
      <Button look="secondary" icon={Plus} onClick={() => onAdding(true)} disabled={!canAct} why={canAct ? undefined : PROJECTS_OFFLINE_WHY}>{PROJECTS_EMPTY_ACTION}</Button>
    ) : undefined}>
      {staleLineText !== null && (
        <p role="status" className="mb-4 text-md lg:text-sm text-text-secondary">{staleLineText}</p>
      )}
      <div className="lg:flex lg:items-start lg:gap-6">
      <div className="min-w-0 flex-1">
      <p role="status" className="sr-only">{projectsAnnouncement(projectsState)}</p>
      <p role="status" className="sr-only">{notice}</p>
      {projectsState.kind === "offline" && (
        <ListGroup label="Projects">
          <ListRow title={projectsState.title} line={projectsState.body}
            trailing={<Button look="secondary" disabled why={projectsState.why}>{PROJECTS_RETRY_LABEL}</Button>} />
        </ListGroup>
      )}
      {projectsState.kind === "loading" && shownLoading && <SkeletonRows rows={skeletonCount(last)} label={projectsState.label} />}
      {projectsState.kind === "error" && (
        <ErrorState title={projectsState.title} reason={projectsState.reason} onRetry={() => void load()} />
      )}
      {projectsState.kind === "empty" && (
        <div className="max-w-reading">
          <h2 className="text-lg">{projectsState.title}</h2>
          <p className="mb-4 mt-1 break-words text-md text-text-secondary">{projectsState.body}</p>
          <StartRows label={projectsState.title} rows={putInRows().filter((row) => row.key !== "first-note")} sample={sample}
            onGo={(go) => { if (go === "bring-in") onStart?.(go); }} />
          <div className="mt-4">
            <Button look="secondary" icon={Plus} onClick={() => onAdding(true)} disabled={!canAct}
              why={canAct ? undefined : PROJECTS_OFFLINE_WHY}>{PROJECTS_EMPTY_ACTION}</Button>
          </div>
        </div>
      )}
      {(projectsState.kind === "one" || projectsState.kind === "many") && (
        <div className="flex flex-col gap-8">
          {!projectsStale && <AcrossHead across={across} onAskAll={onAskAll} onBringIn={() => onStart?.("bring-in")} why={canAct ? undefined : PROJECTS_OFFLINE_WHY} />}
          {projectsState.groups.map((group) => (
            <section key={group.key} aria-label={group.title}>
              <div className="stands -mx-4"><StandHead title={group.title} count={group.count} />
              <div className="px-4"><ListGroup label={group.title}>
                {inOrder(group.lines, projectsStale ? new Map() : across.view?.stands ?? new Map()).map((line) => (
                  <ProjectRow key={line.key} line={line} stand={projectsStale ? undefined : across.view?.stands.get(line.id)}
                    onOpen={() => openProject(line.id)} selected={selectedId === line.id} />
                ))}
              </ListGroup></div></div>
            </section>
          ))}
          {(across.view === null || projectsStale || !nothingKept(across.view)) && <div>
            <Button look="secondary" icon={FileUp} onClick={() => onStart?.("bring-in")} disabled={!canAct}
              why={canAct ? undefined : PROJECTS_OFFLINE_WHY}>{BRING_IN_TITLE}</Button>
          </div>}
        </div>
      )}
      {/* Packs come from a command, so an empty list of them has nothing to say here. */}
      {projectsState.kind !== "offline" && projectsState.kind !== "error" && packsState.kind !== "empty" && (
        <section className="mt-8" aria-label="Packs">
          <SectionHeader title="Packs" count={packsCount} />
          <p role="status" className="sr-only">{packsAnnouncement(packsState)}</p>
          {packsState.kind === "offline" && (
            <ListGroup label="Packs">
              <ListRow title={packsState.title} line={packsState.body}
                trailing={<Button look="secondary" disabled why={packsState.why}>{PACKS_RETRY_LABEL}</Button>} />
            </ListGroup>
          )}
          {packsState.kind === "loading" && shownLoading && <SkeletonRows rows={2} label={packsState.label} />}
          {packsState.kind === "error" && (
            <ErrorState title={packsState.title} reason={packsState.reason} onRetry={() => void loadPacks()} />
          )}
          {(packsState.kind === "one" || packsState.kind === "many") && (
            <ListGroup label="Packs">
              {packsState.lines.map((line, index) => {
                const pack = packsState.packs[index];
                if (!pack) return null;
                return (
                  <ListRow key={`${line.key}:${index}`}
                    title={<span className="line-clamp-2 whitespace-normal break-words">{line.title}</span>}
                    line={line.line}
                    onClick={() => openPack(pack)}
                    selected={chosenPack === pack}
                    trailing={<ChevronRight aria-hidden className="size-4 text-text-tertiary" strokeWidth={1.75} />} />
                );
              })}
            </ListGroup>
          )}
        </section>
      )}
      </div>
      <Sheet open={chosenPack !== null} title={sheet?.title ?? "Pack"} onClose={() => setChosenPack(null)}>
        {sheet && (
          <div className="flex flex-col gap-2 pt-1">
            <p className="text-md text-text">{sheet.notes} in {sheet.files}</p>
            <p className="text-md text-text-secondary">Last loaded {sheet.loaded}</p>
            <p className="mt-2 text-md text-text-secondary">{sheet.use}</p>
          </div>
        )}
        {chosenPack !== null && <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />}
      </Sheet>
      <Sheet open={selectedId !== null} title={selectedProject?.name ?? "Project"} onClose={closeProject}>
        {selectedId !== null && (
          <div className="flex flex-col gap-3 pt-1">
            <p role="status" className="sr-only">{projectDetailAnnouncement(detailState)}</p>
            {detailState.kind === "offline" && (
              <ListGroup label="Project">
                <ListRow title={detailState.title} line={detailState.body}
                  trailing={<Button look="secondary" disabled why={detailState.why}>{PROJECT_DETAIL_RETRY_LABEL}</Button>} />
              </ListGroup>
            )}
            {detailState.kind === "loading" && shownLoading && <SkeletonRows rows={2} label={detailState.label} />}
            {detailState.kind === "error" && (
              <ErrorState title={detailState.title} reason={detailState.reason}
                onRetry={() => { if (selectedId !== null) void loadDetail(selectedId); }} />
            )}
            {detailState.kind === "empty" && (
              <div>
                <SectionHeader title="Items" count={0} />
                <ListGroup label="Items">
                  <ListRow title={detailState.title} line={detailState.body} />
                </ListGroup>
              </div>
            )}
            {(detailState.kind === "one" || detailState.kind === "many") && (
              <div>
                <p className="text-md text-text-secondary">{detailState.countsLine}</p>
                <div className="mt-4">
                  <SectionHeader title="Items" count={detailState.items.length} />
                  <ul className="flex flex-col" aria-label="Items">
                    {detailState.items.map((item) => (
                      <li key={item.id} aria-label={item.label}
                        className="min-w-0 border-t border-border py-4 first:border-t-0 first:pt-1">
                        <div className="mb-1 flex flex-wrap items-center gap-2">
                          <Tag>{item.kindWords}</Tag>
                          {item.dateLine !== "" && (
                            <span className="text-xs text-text-tertiary">{item.dateLine}</span>
                          )}
                        </div>
                        <p className="break-words text-md">{item.text}</p>
                        <p className="mt-2 break-words text-md text-text-secondary">{item.sourceTitle}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </div>
        )}
        {selectedId !== null && <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />}
      </Sheet>
      <Sheet open={adding} title="Add a project" onClose={closeSheet}
        footer={<Button type="submit" onClick={() => void add()} waiting={saving}
          disabled={!canAct || !name.trim()}
          why={!canAct ? PROJECTS_OFFLINE_WHY : !name.trim() ? PROJECTS_ADD_NAME_WHY : undefined} wide>Add project</Button>}>
        <form onSubmit={add} className="flex flex-col gap-4 pt-1">
          {!canAct && <p role="status" className="text-md text-text-secondary">{PROJECTS_ADD_OFFLINE_BODY}</p>}
          {saveError && <p role="alert" className="sr-only">{saveError}</p>}
          <Field label="Name" placeholder="Kitchen" value={name} disabled={saving}
            onChange={(e) => setName(e.target.value)} error={saveError}
            enterKeyHint="done" autoFocus />
          <div>
            <p className="text-sm mb-2 font-medium">Part of your life</p>
            <Segmented label="Part of your life" value={life}
              onChange={(value) => { if (!saving) setLife(value); }} options={LIFE} />
          </div>
        </form>
      </Sheet>
      <Dialog open={discardOpen} title="Discard this project?" body="The name you typed will not be kept." action="Discard" danger
        onAction={() => { setDiscardOpen(false); setName(""); setSaveError(null); onAdding(false); }}
        onCancel={() => setDiscardOpen(false)} cancel="Keep editing" />
      </div>
    </Page>
  );
}
