// Plain questions an empty Chat can offer from the record. No model is used.
import type { DatabaseSync } from "node:sqlite";
import { dueDate } from "../../../../packages/shared/src/due.ts";
import type { RecordStore } from "../record/record.ts";
import { activePromiseActions } from "../record/promise-actions.ts";

export interface ChatSuggestion {
  /** The question put in the composer and sent. */
  text: string;
  /** The record subject the question is about. */
  about: string;
}

export const CHAT_SUGGESTIONS_LIMIT = 4;
export const CHAT_SUGGESTION_TITLE_MAX = 60;

const graphemes = new Intl.Segmenter("en", { granularity: "grapheme" });

type Row = Record<string, unknown>;

function databaseOf(input: DatabaseSync | RecordStore): DatabaseSync {
  if (input && typeof input === "object" && "db" in input) {
    const db = (input as { db?: unknown }).db;
    if (db && typeof db === "object" && typeof (db as DatabaseSync).prepare === "function") {
      return db as DatabaseSync;
    }
  }
  return input as DatabaseSync;
}

function plainText(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

/** A title on one line, cut at a grapheme boundary with a clean end at most 60 characters long. */
export function suggestionTitle(value: unknown, max = CHAT_SUGGESTION_TITLE_MAX): string {
  const text = plainText(value);
  if (text === "") return "";
  const limit = Number.isSafeInteger(max) && max >= 2 ? max : CHAT_SUGGESTION_TITLE_MAX;
  const chars = [...graphemes.segment(text)].map((part) => part.segment);
  if (chars.length <= limit) return text;
  let cut = chars.slice(0, limit - 1).join("").trimEnd();
  const space = cut.lastIndexOf(" ");
  if (space >= Math.floor((limit - 1) * 0.6)) cut = cut.slice(0, space).trimEnd();
  return `${cut}…`;
}

/**
 * T84-01: an item's own words inside a question, set apart in quotation marks so the question
 * reads as a sentence ("Why did we decide "Use a quartz worktop"?"). The words' own last full
 * stop is left off. A run of quotation marks inside them becomes one single mark; a mark at the
 * very start or end is dropped.
 */
export function quotedWords(title: string): string {
  const plain = plainText(title);
  if (plain === "") return "";
  const trimmed = plain.endsWith("…") ? plain : plain.replace(/[.!?;:,]+$/u, "").trimEnd();
  if (trimmed === "") return "";
  let words = trimmed.replace(/["'“”‘’]+/gu, "'");
  while (words.length > 1 && words.startsWith("'") && words.endsWith("'")) {
    words = words.slice(1, -1).trim();
  }
  if (words.startsWith("'") && !words.slice(1).includes("'")) words = words.slice(1).trim();
  if (words.endsWith("'") && !words.slice(0, -1).includes("'")) words = words.slice(0, -1).trim();
  if (words === "" || words === "'") return "";
  return `"${words}"`;
}

/** The project to narrow to, or null for the whole record. Anything but a project number is null. */
function projectOf(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;
}

function timeMs(value: unknown): number {
  return typeof value === "string" ? Date.parse(value) : Number.NaN;
}

function pickPromise(
  db: DatabaseSync,
  now: Date,
  projectId: number | null = null,
): { id: number; text: string; due: string | null; savedMs: number } | null {
  const rows = db.prepare(`
    SELECT id, text, imported_at FROM records
    WHERE kind = 'commitment'
      AND superseded_by IS NULL
      AND retracted_at IS NULL
      AND confidential = 0
      AND (? IS NULL OR project_id = ?)
  `).all(projectId, projectId) as Row[];
  const actions = activePromiseActions(db);
  const promises: { id: number; text: string; due: string | null; savedMs: number }[] = [];
  for (const row of rows) {
    const id = Number(row.id);
    if (actions.get(id)?.done) continue;
    const text = plainText(row.text);
    if (text === "") continue;
    const savedMs = timeMs(row.imported_at);
    const finiteSaved = Number.isFinite(savedMs) ? savedMs : Number.NEGATIVE_INFINITY;
    const base = new Date(Number.isFinite(savedMs) ? savedMs : now.getTime());
    promises.push({
      id,
      text,
      due: actions.get(id)?.due ?? dueDate(text, base),
      savedMs: finiteSaved,
    });
  }
  promises.sort((a, b) => {
    if (a.due !== null && b.due !== null) return a.due.localeCompare(b.due);
    if (a.due !== null) return -1;
    if (b.due !== null) return 1;
    return b.savedMs - a.savedMs || b.id - a.id;
  });
  return promises[0] ?? null;
}

function recentProject(
  db: DatabaseSync,
  projectId: number | null = null,
): { id: number; name: string; changedMs: number } | null {
  const rows = db.prepare(`
    SELECT p.id AS id, p.name AS name, p.created_at AS created_at,
           (
             SELECT MAX(r.imported_at) FROM records r
             WHERE r.project_id = p.id
               AND r.superseded_by IS NULL
               AND r.retracted_at IS NULL
               AND r.confidential = 0
           ) AS changed_at,
           EXISTS (
             SELECT 1 FROM records r WHERE r.project_id = p.id AND r.confidential = 1
           ) AS has_hidden,
           EXISTS (
             SELECT 1 FROM records r WHERE r.project_id = p.id
           ) AS has_any
    FROM projects p
    WHERE (? IS NULL OR p.id = ?)
  `).all(projectId, projectId) as Row[];
  const projects: { id: number; name: string; changedMs: number }[] = [];
  for (const row of rows) {
    const id = Number(row.id);
    const name = plainText(row.name);
    if (!Number.isSafeInteger(id) || name === "") continue;
    let changed: unknown = row.changed_at;
    if (typeof changed !== "string") {
      // A project holding only confidential items is left out.
      if (Number(row.has_hidden) === 1) continue;
      // A project with older superseded or taken-back items is not counted as changed.
      if (Number(row.has_any) === 1) continue;
      changed = row.created_at;
    }
    const changedMs = timeMs(changed);
    projects.push({ id, name, changedMs: Number.isFinite(changedMs) ? changedMs : Number.NEGATIVE_INFINITY });
  }
  projects.sort((a, b) => {
    if (a.changedMs !== b.changedMs) return b.changedMs - a.changedMs;
    return b.id - a.id;
  });
  return projects[0] ?? null;
}

function newestDecision(db: DatabaseSync, projectId: number | null = null): { id: number; text: string } | null {
  const row = db.prepare(`
    SELECT id, text FROM records
    WHERE kind = 'decision'
      AND superseded_by IS NULL
      AND retracted_at IS NULL
      AND confidential = 0
      AND (? IS NULL OR project_id = ?)
    ORDER BY imported_at DESC, id DESC
    LIMIT 1
  `).get(projectId, projectId) as Row | undefined;
  if (!row) return null;
  const text = plainText(row.text);
  return text === "" ? null : { id: Number(row.id), text };
}

function newestSource(db: DatabaseSync, projectId: number | null = null): { id: number; title: string } | null {
  // A source whose only items are confidential is left out, and so are its title and its contents.
  const row = db.prepare(`
    SELECT s.id AS id, s.title AS title
    FROM sources s
    WHERE NOT (
      EXISTS (
        SELECT 1 FROM records r
        WHERE r.source_id = s.id AND r.confidential = 1
      )
      AND NOT EXISTS (
        SELECT 1 FROM records r
        WHERE r.source_id = s.id AND r.confidential = 0
      )
    )
      AND (
        ? IS NULL
        OR EXISTS (
          -- Inside a project: only a source that has a current, open item in that project.
          SELECT 1 FROM records r
          WHERE r.source_id = s.id AND r.project_id = ?
            AND r.confidential = 0
            AND r.superseded_by IS NULL
            AND r.retracted_at IS NULL
        )
      )
    ORDER BY s.imported_at DESC, s.id DESC
    LIMIT 1
  `).get(projectId, projectId) as Row | undefined;
  if (!row) return null;
  const title = plainText(row.title);
  return title === "" ? null : { id: Number(row.id), title };
}

/**
 * At most four questions from the current, non-confidential record, in a fixed order.
 * T84-01: with `projectId`, every question comes from that project alone (a question offered
 * while asking inside a project should be about it). It can only narrow: the rules that keep
 * confidential items, projects and sources out are the same.
 */
export function chatSuggestions(
  input: DatabaseSync | RecordStore,
  now: Date = new Date(),
  projectId?: number,
): ChatSuggestion[] {
  const db = databaseOf(input);
  const anchor = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  const only = projectOf(projectId);
  const out: ChatSuggestion[] = [];

  const promise = pickPromise(db, anchor, only);
  if (promise) {
    const title = suggestionTitle(promise.text);
    const words = quotedWords(title);
    if (words !== "") out.push({ text: `What is still to do on ${words}?`, about: title });
  }

  const project = recentProject(db, only);
  if (project) {
    const title = suggestionTitle(project.name);
    if (title !== "") {
      const shown = title.replace(/[.!?]+$/u, "").trimEnd();
      if (shown !== "") out.push({ text: `Where did we get to on ${shown}?`, about: title });
    }
  }

  const decision = newestDecision(db, only);
  if (decision) {
    const title = suggestionTitle(decision.text);
    const words = quotedWords(title);
    if (words !== "") out.push({ text: `Why did we decide ${words}?`, about: title });
  }

  const source = newestSource(db, only);
  if (source) {
    // A file is asked about by its name, without the letters its kind ends in. What was typed here, or came from another AI, has no name of its own.
    const name = source.title.replace(/\.(md|markdown|txt)$/i, "");
    const title = /^Said in AGNTI$|, from another AI$/.test(name) ? "" : suggestionTitle(name);
    if (title !== "") out.push({ text: `Summarise ${title}`, about: title });
  }

  return out.slice(0, CHAT_SUGGESTIONS_LIMIT);
}

/** Another name for the same plain rule builder. */
export const suggestionsFromRecord = chatSuggestions;
export const buildChatSuggestions = chatSuggestions;
