import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { api } from "../api.ts";
import type { Project } from "../api.ts";
import { Page, Empty, Button, fieldClass } from "../ui.tsx";

export function Projects() {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = () => api.projects().then((r) => setProjects(r.projects)).catch((e) => setError((e as Error).message));
  useEffect(() => { void load(); }, []);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    try { await api.addProject(name.trim()); setName(""); await load(); } catch (err) { setError((err as Error).message); }
  };

  return (
    <Page title="Projects">
      {projects?.length === 0 && (
        <div className="mb-6">
          <Empty title="No projects yet">Add the things you are working on. The record keeps each one apart.</Empty>
        </div>
      )}
      {projects && projects.length > 0 && (
        <ul className="mb-6 divide-y divide-border rounded-card border border-border bg-surface">
          {projects.map((p) => (
            <li key={p.id} className="flex min-h-tap items-center justify-between px-4 py-3">
              <span>{p.name}</span>
              <span className="text-meta text-text-tertiary">{p.life === "personal" ? "Personal" : "Work"}</span>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="flex gap-2">
        <input aria-label="New project name" placeholder="New project" className={fieldClass} value={name}
          onChange={(e) => setName(e.target.value)} />
        <Button type="submit" disabled={!name.trim()}>Add</Button>
      </form>
      {error && <p role="alert" className="text-meta mt-3 text-danger">{error}</p>}
    </Page>
  );
}
