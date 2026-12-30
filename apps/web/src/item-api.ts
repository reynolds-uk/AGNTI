// Reads one item whole from the Record machine: GET /api/records/<id>.
import { ApiError } from "./api.ts";
import type { Kind } from "./api.ts";
import { recordChanged } from "./record-changed.ts";
import { signedOut } from "./signed-out.ts";
import { parseItemHistoryReply } from "./item-history-model.ts";
import type {
  ItemData,
  ItemProjectData,
  ItemRefData,
  ItemSourceData,
  ReadItemData,
} from "./item-reader-model.ts";

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export type {
  ItemData,
  ItemProjectData,
  ItemRefData,
  ItemSourceData,
  ReadItemData,
} from "./item-reader-model.ts";
import { plainReason, statusReason } from "./went-wrong.ts";

const UNREADABLE = "The answer from AGNTI could not be read. Try again.";
const KINDS = new Set(["fact", "decision", "commitment", "note"]);
const ORIGINS = new Set(["said", "inferred", "checked"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === "string";
}

function isNullableText(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isSource(value: unknown): value is ItemSourceData {
  return isRecord(value)
    && isText(value.kind)
    && isText(value.title)
    && isNullableText(value.locator);
}

function isProject(value: unknown): value is ItemProjectData {
  return isRecord(value)
    && typeof value.id === "number"
    && Number.isSafeInteger(value.id)
    && value.id >= 1
    && isText(value.name)
    && value.name.trim().length > 0
    && (value.life === undefined || value.life === "work" || value.life === "personal");
}

function isRef(value: unknown): value is ItemRefData {
  return isRecord(value)
    && typeof value.id === "number"
    && Number.isSafeInteger(value.id)
    && value.id >= 1
    && isText(value.kind)
    && KINDS.has(value.kind)
    && isText(value.text)
    && value.text.trim().length > 0
    && (value.importedAt === undefined || isText(value.importedAt));
}

function isItem(value: unknown): value is ItemData {
  return isRecord(value)
    && typeof value.id === "number"
    && Number.isSafeInteger(value.id)
    && value.id >= 1
    && isText(value.kind)
    && KINDS.has(value.kind)
    && isText(value.text)
    && value.text.trim().length > 0
    && isText(value.origin)
    && ORIGINS.has(value.origin)
    && isNullableText(value.passage)
    && isText(value.importedAt)
    && Number.isFinite(Date.parse(value.importedAt))
    && isSource(value.source);
}

export function isReadItemReply(value: unknown): value is ReadItemData {
  if (!isRecord(value) || !isItem(value.item)) return false;
  if (value.project != null && !isProject(value.project)) return false;
  if (value.supersedes != null && !isRef(value.supersedes)) return false;
  if (value.supersededBy != null && !isRef(value.supersededBy)) return false;
  if (value.source != null && !isSource(value.source)) return false;
  if (value.title != null && !isText(value.title)) return false;
  if (value.item.project != null && !isProject(value.item.project)) return false;
  if (value.item.supersedes != null && !isRef(value.item.supersedes)) return false;
  if (value.item.replacedBy != null && !isRef(value.item.replacedBy)) return false;
  return true;
}

async function serverError(res: Response): Promise<string> {
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (isRecord(data) && isText(data.error) && data.error.trim().length > 0) {
    return plainReason(data.error);
  }
  return statusReason(res.status);
}

/** GET /api/records/<id> and return the whole item, with its project and replacements. */
export async function getItem(
  id: number,
  fetchFn: FetchLike = fetch,
): Promise<ReadItemData> {
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1) {
    throw new Error("Item number must be a whole number.");
  }
  const res = await fetchFn(`/api/records/${encodeURIComponent(String(id))}`, {
    method: "GET",
    credentials: "same-origin",
  });
  if (res.status === 401) {
    signedOut();
    throw new ApiError(await serverError(res), 401);
  }
  if (!res.ok) {
    throw new ApiError(await serverError(res), res.status);
  }
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new Error(UNREADABLE);
  }
  if (!isReadItemReply(data)) throw new Error(UNREADABLE);
  return data;
}

/** GET /api/records/<id>/history and return every version oldest first, or null when the reply shape is not expected. */
export async function getItemHistory(
  id: number,
  fetchFn: FetchLike = fetch,
): Promise<ItemData[] | null> {
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1) {
    throw new Error("Item number must be a whole number.");
  }
  const res = await fetchFn(`/api/records/${encodeURIComponent(String(id))}/history`, {
    method: "GET",
    credentials: "same-origin",
  });
  if (res.status === 401) {
    signedOut();
    throw new ApiError(await serverError(res), 401);
  }
  if (!res.ok) {
    throw new ApiError(await serverError(res), res.status);
  }
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    return null;
  }
  return parseItemHistoryReply(data);
}

export const getRecordHistory = getItemHistory;
export const fetchItemHistory = getItemHistory;

export interface CheckItemResult {
  item: ItemData;
}

function isCheckItemReply(value: unknown): value is CheckItemResult {
  return isRecord(value)
    && isItem(value.item)
    && typeof value.item.lastChecked === "string"
    && Number.isFinite(Date.parse(value.item.lastChecked));
}

/** POST /api/records/<id>/checked and return the item with its new last checked day. */
export async function markItemChecked(
  id: number,
  fetchFn: FetchLike = fetch,
): Promise<CheckItemResult> {
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1) {
    throw new Error("Item number must be a whole number.");
  }
  const res = await fetchFn(`/api/records/${encodeURIComponent(String(id))}/checked`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "X-AGNTI": "1", "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  if (res.status === 401) {
    signedOut();
    throw new ApiError(await serverError(res), 401);
  }
  if (!res.ok) {
    throw new ApiError(await serverError(res), res.status);
  }
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new Error(UNREADABLE);
  }
  if (!isCheckItemReply(data)) throw new Error(UNREADABLE);
  return data;
}

export interface ReplaceItemResult {
  item: ItemData;
  replaced: number;
}

function isReplaceReply(value: unknown): value is ReplaceItemResult {
  return isRecord(value)
    && isItem(value.item)
    && typeof value.replaced === "number"
    && Number.isSafeInteger(value.replaced)
    && value.replaced >= 1;
}

/** POST /api/records/<id>/replace with corrected words, kind and project when moved; the old item is kept. */
export async function replaceItem(
  id: number,
  body: { text: string; kind?: Kind; projectId?: number },
  fetchFn: FetchLike = fetch,
): Promise<ReplaceItemResult> {
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1) {
    throw new Error("Item number must be a whole number.");
  }
  const payload: { text: string; kind?: Kind; projectId?: number } = {
    text: typeof body?.text === "string" ? body.text : "",
  };
  if (body?.kind !== undefined) payload.kind = body.kind;
  if (typeof body?.projectId === "number" && Number.isSafeInteger(body.projectId) && body.projectId > 0) {
    payload.projectId = body.projectId;
  }
  const res = await fetchFn(`/api/records/${encodeURIComponent(String(id))}/replace`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "X-AGNTI": "1", "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (res.status === 401) {
    signedOut();
    throw new ApiError(await serverError(res), 401);
  }
  if (!res.ok) {
    throw new ApiError(await serverError(res), res.status);
  }
  recordChanged();
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new Error(UNREADABLE);
  }
  if (!isReplaceReply(data)) throw new Error(UNREADABLE);
  return data;
}

export const getRecord = getItem;
export const fetchItem = getItem;
export const readRecord = getItem;
