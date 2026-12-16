// The things the owner works on; the record keeps each one apart (DS1 B6, B10, B20).
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { ChevronRight, FolderOpen, Plus } from "lucide-react";
import { api } from "../api.ts";
import type { Project } from "../api.ts";
import { Page, Empty, ErrorState, Button, Field, ListGroup, ListRow, Segmented, SkeletonRows, useShowSkeleton, useOnline } from "../ui.tsx";
import { Sheet, Dialog } from "../overlays.tsx";
import { skeletonCount } from "../skeleton-count.ts";

let last: number | null = null;

const LIFE = [
  { value: "work" as const, label: "Work" },
  { value: "personal" as const, label: "Personal" },
];

export function Projects({ adding, onAdding }: { adding: boolean; onAdding: (open: boolean) => void }) {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [life, setLife] = useState<Project["life"]>("work");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [chosen, setChosen] = useState<number | null>(null);
  const skeleton = useShowSkeleton(projects === null && !loadError);
  const online = useOnline();

  const closeSheet = () => {
    if (name.trim()) { setDiscardOpen(true); return; }
    onAdding(false); setSaveError(null);
  };

  const load = () => {
    setLoadError(null);
    return api.projects().then((r) => { last = r.projects.length; setProjects(r.projects); }).catch((e) => setLoadError((e as Error).message));
  };
  useEffect(() => { void load(); }, []);

  const add = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!online) return;
    if (!name.trim() || saving) return;
    setSaving(true);
    setSaveError(null);
    try { await api.addProject(name.trim(), life); setName(""); onAdding(false); await load(); }
    catch (err) { setSaveError((err as Error).message); }
    finally { setSaving(false); }
  };

  return (
    <Page title="Projects" wide>
      <div className="lg:flex lg:items-start lg:gap-6">
      <div className="min-w-0 flex-1">
      {skeleton && <SkeletonRows rows={skeletonCount(last)} />}
      {loadError && <ErrorState title="Couldn't load your projects" reason={loadError} onRetry={() => void load()} />}
      {projects?.length === 0 && (
        <Empty icon={FolderOpen} title="No projects yet"
          action={<Button look="secondary" icon={Plus} onClick={() => onAdding(true)} disabled={!online} why={!online ? "You're offline" : undefined}>Add a project</Button>}>
          Add the things you are working on. The record keeps each one apart.
        </Empty>
      )}
      {projects && projects.length > 0 && (
        <ListGroup label="Projects">
          {projects.map((p) => (
            <ListRow key={p.id} title={p.name} line={p.life === "personal" ? "Personal" : "Work"}
              onClick={() => setChosen(p.id)}
              selected={chosen === p.id}
              leading={<FolderOpen aria-hidden className="size-5" strokeWidth={1.75} />}
              trailing={<ChevronRight aria-hidden className="size-4 text-text-tertiary" strokeWidth={1.75} />} />
          ))}
        </ListGroup>
      )}
      </div>
      <Sheet open={adding} title="Add a project" onClose={closeSheet}
        footer={<Button type="submit" onClick={() => void add()} waiting={saving} disabled={!online || !name.trim()} why={!online ? "You're offline" : undefined} wide>Add project</Button>}>
        <form onSubmit={add} className="flex flex-col gap-4 pt-1">
          <Field label="Name" placeholder="Kitchen" value={name} onChange={(e) => setName(e.target.value)} error={saveError}
            enterKeyHint="done" autoFocus />
          <div>
            <p className="text-sm mb-2 font-medium">Part of your life</p>
            <Segmented label="Part of your life" value={life} onChange={setLife} options={LIFE} />
          </div>
        </form>
      </Sheet>
      <Dialog open={discardOpen} title="Discard this project?" body="The name you typed will not be kept." action="Discard" danger onAction={() => { setDiscardOpen(false); setName(""); onAdding(false); }} onCancel={() => setDiscardOpen(false)} cancel="Keep editing" />
      </div>
    </Page>
  );
}
