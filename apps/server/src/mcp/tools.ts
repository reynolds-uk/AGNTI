// T88-01: what another AI app may read from the record, through the Model Context Protocol.
// Read-only. Every tool goes through the one rule in `offered`: a confidential item, an item
// taken back and an item replaced by a correction are never given, and only the projects of
// the kind the owner chose to offer are.

import { closedNotes } from "../chat/keep.ts";
import { writtenBy } from "../chat/whole-picture.ts";
import { dayKey } from "../../../../packages/shared/src/day.ts";
import type { Item, ProjectSummary, RecordStore } from "../record/record.ts";

export type McpOffers = "work" | "personal" | "all";

export interface McpTool {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: { readOnlyHint: true; openWorldHint: false };
}

/** The most items one answer holds, and the most characters of one item's words. */
export const MCP_MAX_ITEMS = 20;
export const MCP_MAX_TEXT = 2000;
const MAX_QUERY = 200;

const KIND_NAMES: Record<string, string> = { fact: "fact", decision: "decision", commitment: "promise", note: "note" };
const KIND_OF_NAME: Record<string, string> = { fact: "fact", decision: "decision", promise: "commitment", note: "note" };

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;

/** The tools, in the one order they are always listed in. */
export const MCP_TOOLS: McpTool[] = [
  {
    name: "search_record",
    title: "Search the record",
    description: "Finds items the owner has kept (notes, facts, decisions, promises) that match the words given. Read-only.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Words to look for.", minLength: 1, maxLength: MAX_QUERY },
        project: { type: "integer", description: "Only items in this project (its number from list_projects).", minimum: 1 },
        kind: { type: "string", enum: ["note", "fact", "decision", "promise"], description: "Only items of this kind." },
        limit: { type: "integer", minimum: 1, maximum: MCP_MAX_ITEMS, description: "How many items at most. Default 10." },
      },
      required: ["query"],
      additionalProperties: false,
    },
    annotations: READ_ONLY,
  },
  {
    name: "read_item",
    title: "Read one item",
    description: "Gives one kept item whole, by its number: its words, kind, project, the day it was kept and where it came from. Read-only.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "integer", minimum: 1, description: "The item's number." } },
      required: ["id"],
      additionalProperties: false,
    },
    annotations: READ_ONLY,
  },
  {
    name: "list_projects",
    title: "List the projects",
    description: "Lists the owner's projects that are on offer, each with its number, name, whether it is Work or Personal, and how many items it holds. Read-only.",
    inputSchema: { type: "object", additionalProperties: false },
    annotations: READ_ONLY,
  },
  {
    name: "recent_items",
    title: "Newest items",
    description: "Gives the newest kept items in the projects on offer, or in one of them. Read-only.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "integer", minimum: 1, description: "Only this project (its number from list_projects)." },
        limit: { type: "integer", minimum: 1, maximum: MCP_MAX_ITEMS, description: "How many items at most. Default 10." },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY,
  },
];

export interface ToolOutcome {
  kind: "result";
  text: string;
  structured: unknown;
  isError: boolean;
}

export type ToolRun = ToolOutcome | { kind: "unknown" };

interface OfferedItem {
  id: number;
  kind: string;
  text: string;
  project: string | null;
  projectId: number | null;
  savedOn: string;
  /** Whose words they are. Null for what stands in a file. */
  writtenBy: string | null;
}

/** Words fit to hand to another program: no control characters, and not without end. */
export function cleanWords(value: unknown, max = MCP_MAX_TEXT): string {
  const text = typeof value === "string" ? value : "";
  // eslint-disable-next-line no-control-regex
  const plain = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
  return plain.length > max ? `${plain.slice(0, max - 1)}…` : plain;
}

function offeredProjects(store: RecordStore, offers: McpOffers): Map<number, ProjectSummary> {
  const out = new Map<number, ProjectSummary>();
  for (const project of store.listProjectSummaries(500)) {
    if (offers !== "all" && project.life !== offers) continue;
    // The counts leave confidential items out, so a project of only such items has nothing to offer.
    if (project.total < 1) continue;
    out.set(project.id, project);
  }
  return out;
}

/** The one rule: may this item be given to another program? */
function offered(item: Item | null, projects: Map<number, ProjectSummary>, offers: McpOffers, closed: ReadonlySet<number>): item is Item {
  if (!item || closed.has(item.id)) return false;
  if (item.confidential) return false;
  if (item.retractedAt !== null) return false;
  if (item.supersededBy !== null) return false;
  if (item.projectId === null) return offers === "all";
  return projects.has(item.projectId);
}

function view(item: Item, projects: Map<number, ProjectSummary>): OfferedItem {
  return {
    id: item.id,
    kind: KIND_NAMES[item.kind] ?? "note",
    text: cleanWords(item.text),
    project: item.projectId === null ? null : cleanWords(projects.get(item.projectId)?.name ?? "", 200) || null,
    projectId: item.projectId,
    savedOn: dayKey(new Date(item.importedAt)),
    writtenBy: item.source.kind === "conversation" || item.source.kind === "job" ? cleanWords(writtenBy(item), 200) : null,
  };
}

function line(item: OfferedItem): string {
  const where = item.project ? ` · ${item.project}` : "";
  return `#${item.id} · ${item.kind}${where} · kept ${item.savedOn}${item.writtenBy === null ? "" : ` · ${item.writtenBy}`}\n${item.text}`;
}

function wholeNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 ? value : null;
}

function refuse(text: string): ToolOutcome {
  return { kind: "result", text, structured: { error: text }, isError: true };
}

function limitOf(value: unknown): number | null {
  if (value === undefined) return 10;
  const n = wholeNumber(value);
  return n === null || n > MCP_MAX_ITEMS ? null : n;
}

function onlyKeys(args: Record<string, unknown>, allowed: string[]): string | null {
  for (const key of Object.keys(args)) if (!allowed.includes(key)) return key;
  return null;
}

function list(items: OfferedItem[], none: string): ToolOutcome {
  return {
    kind: "result",
    text: items.length === 0 ? none : items.map(line).join("\n\n"),
    structured: { items },
    isError: false,
  };
}

/** Runs one tool. Never throws for what a caller sent; never gives what `offered` refuses. */
export function runTool(store: RecordStore, offers: McpOffers, name: unknown, rawArgs: unknown): ToolRun {
  if (typeof name !== "string" || !MCP_TOOLS.some((tool) => tool.name === name)) return { kind: "unknown" };
  if (rawArgs !== undefined && (rawArgs === null || typeof rawArgs !== "object" || Array.isArray(rawArgs))) {
    return refuse("arguments must be an object");
  }
  const args = (rawArgs ?? {}) as Record<string, unknown>;
  const projects = offeredProjects(store, offers), closed = closedNotes(store);

  if (name === "list_projects") {
    const extra = onlyKeys(args, []);
    if (extra) return refuse(`list_projects takes nothing; remove "${cleanWords(extra, 40)}"`);
    const rows = [...projects.values()]
      .sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id)
      .map((p) => ({ id: p.id, name: cleanWords(p.name, 200), kind: p.life === "personal" ? "Personal" : "Work", items: p.total }));
    return {
      kind: "result",
      text: rows.length === 0
        ? "No projects are on offer."
        : rows.map((p) => `#${p.id} · ${p.name} · ${p.kind} · ${p.items} ${p.items === 1 ? "item" : "items"}`).join("\n"),
      structured: { projects: rows },
      isError: false,
    };
  }

  if (name === "read_item") {
    const extra = onlyKeys(args, ["id"]);
    if (extra) return refuse(`read_item takes only "id"; remove "${cleanWords(extra, 40)}"`);
    const id = wholeNumber(args.id);
    if (id === null) return refuse("id must be an item's number");
    const item = store.get(id);
    // The same words whether it does not exist, is confidential, or is not on offer.
    if (!offered(item, projects, offers, closed)) return refuse("no such item");
    const shown = view(item, projects);
    // The name of a conversation is what the owner asked first in it, which can be about anything, so it is never given.
    const source = shown.writtenBy === null ? cleanWords(item.source?.title ?? "", 200) : "";
    const about = item.eventDate ? `\nAbout the day: ${String(item.eventDate).slice(0, 10)}` : "";
    return {
      kind: "result",
      text: `${line(shown)}${source ? `\nFrom: ${source}` : ""}${about}`,
      structured: { item: { ...shown, source: source || shown.writtenBy, aboutDay: item.eventDate ? String(item.eventDate).slice(0, 10) : null } },
      isError: false,
    };
  }

  const project = args.project === undefined ? undefined : wholeNumber(args.project);
  if (project === null) return refuse("project must be a project's number");
  // A project that does not exist and one that is not on offer are told apart by nothing.
  if (project !== undefined && !projects.has(project)) return refuse("no such project");
  const limit = limitOf(args.limit);
  if (limit === null) return refuse(`limit must be a whole number from 1 to ${MCP_MAX_ITEMS}`);

  if (name === "recent_items") {
    const extra = onlyKeys(args, ["project", "limit"]);
    if (extra) return refuse(`recent_items takes "project" and "limit"; remove "${cleanWords(extra, 40)}"`);
    const from = project === undefined ? [...projects.keys()] : [project];
    const found: Item[] = [];
    for (const id of from) found.push(...store.listProjectItems(id, { limit }));
    const items = found
      .filter((item) => offered(item, projects, offers, closed))
      .sort((a, b) => String(b.importedAt).localeCompare(String(a.importedAt)) || b.id - a.id)
      .slice(0, limit)
      .map((item) => view(item, projects));
    return list(items, "Nothing has been kept there yet.");
  }

  // search_record
  const extra = onlyKeys(args, ["query", "project", "kind", "limit"]);
  if (extra) return refuse(`search_record takes "query", "project", "kind" and "limit"; remove "${cleanWords(extra, 40)}"`);
  const query = typeof args.query === "string" ? cleanWords(args.query, MAX_QUERY + 1).trim() : "";
  if (query === "") return refuse("query must be some words to look for");
  if (query.length > MAX_QUERY) return refuse(`query must be at most ${MAX_QUERY} characters`);
  let kind: string | undefined;
  if (args.kind !== undefined) {
    kind = typeof args.kind === "string" ? KIND_OF_NAME[args.kind] : undefined;
    if (kind === undefined) return refuse("kind must be one of note, fact, decision, promise");
  }
  // Only what is on offer is searched and ranked. Left out afterwards, a note that is not on offer would still decide which
  // others are found and in which order, and so tell that it is there.
  const hits = store.search(query, { projectId: project, projectIds: offers === "all" ? undefined : [...projects.keys()], limit: 200, alone: true });
  const items = hits
    .map((hit) => hit.item)
    .filter((item) => offered(item, projects, offers, closed))
    .filter((item) => kind === undefined || item.kind === kind)
    .slice(0, limit)
    .map((item) => view(item, projects));
  return list(items, "Nothing in the record matches those words.");
}
