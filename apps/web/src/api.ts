// Talks to apps/server. Every change carries the app's own header, so the server knows it came from here.

import { onSignedOut, signedOut } from "./signed-out.ts";
import { chatStore } from "./chat-store.ts";
import type { Filter, JobRow } from "./work-model.ts";

// The conversation stays on this device, but never past a sign-out.
onSignedOut(() => { chatStore.clear(); });

export type Kind = "fact" | "decision" | "commitment" | "note";

// The server also sends projectId, eventDate, validFrom, validUntil, lastChecked,
// supersededBy and confidential on an item, and id, contentHash, sourceDate and
// importedAt on its source; this app's screens do not read those.
export interface Item {
  id: number;
  kind: Kind;
  text: string;
  origin: "said" | "inferred" | "checked";
  passage: string | null;
  importedAt: string;
  retractedAt: string | null;
  source: { title: string; locator: string | null; kind: string };
}

export interface Hit { item: Item; match: "exact" | "words" }
// The server also sends counts and total for a project; the screen ignores them.
export interface Project { id: number; name: string; life: "work" | "personal" }

export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: body === undefined ? { "X-AGNTI": "1" } : { "X-AGNTI": "1", "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    if (res.status === 401 && !(method === "POST" && path === "/api/session")) signedOut();
    throw new ApiError(data.error ?? `error ${res.status}`, res.status);
  }
  return data as T;
}

export const api = {
  session: () => call<{ signedIn: boolean }>("GET", "/api/session"),
  signIn: (code: string) => call<{ signedIn: boolean }>("POST", "/api/session", { code }),
  signOut: async () => {
    try {
      return await call<{ signedIn: boolean }>("DELETE", "/api/session");
    } finally {
      chatStore.clear();
    }
  },
  save: (text: string, kind: Kind) => call<{ item: Item; undoUntil: string }>("POST", "/api/records", { text, kind }),
  undo: (id: number) => call<{ undone: boolean }>("POST", `/api/records/${id}/undo`),
  search: (q: string) => call<{ hits: Hit[] }>("GET", `/api/search?q=${encodeURIComponent(q)}`),
  // GET /api/jobs also sends projectId and ask on each job; the Work screen does not read them.
  jobs: (filter: Filter) => call<{ jobs: JobRow[] }>("GET", `/api/jobs?filter=${encodeURIComponent(filter)}`),
  // GET /api/jobs/:id answers with the job, its approvals and its steps; api.job only reads job.
  job: (id: string) => call<{ job: JobRow }>("GET", `/api/jobs/${encodeURIComponent(id)}`),
  projects: () => call<{ projects: Project[] }>("GET", "/api/projects"),
  addProject: (name: string, life: Project["life"] = "work") => call<{ id: number }>("POST", "/api/projects", { name, life }),
};
