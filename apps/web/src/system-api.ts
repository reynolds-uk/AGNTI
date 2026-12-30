// Reads the server's system status and settings.
import { signedOut } from "./signed-out.ts";
import { pathPart } from "./api.ts";
import { isSetting, isSystemReply } from "./system-model.ts";
import type { Setting, SystemReply } from "./system-model.ts";
import { parseSystemRequests } from "./system-requests-model.ts";
import type { SystemRequestsReply } from "./system-requests-model.ts";
import { parseMcpStatus } from "./system-apps-model.ts";
import type { McpStatus } from "./system-apps-model.ts";
import { plainReason, statusReason } from "./went-wrong.ts";

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;
export type { Setting, SystemReply, SystemStatus } from "./system-model.ts";
export type { McpStatus } from "./system-apps-model.ts";

const UNREADABLE = "The answer from AGNTI could not be read. Try again.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function serverError(res: Response): Promise<string> {
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (isRecord(data) && typeof data.error === "string" && data.error.length > 0) {
    return plainReason(data.error);
  }
  return statusReason(res.status);
}

/** GET /api/system/requests reads the server's last hour; any failure or odd reply gives null. */
export async function getSystemRequests(
  fetchFn: FetchLike = fetch,
): Promise<SystemRequestsReply | null> {
  let res: Response;
  try {
    res = await fetchFn("/api/system/requests", { method: "GET", credentials: "same-origin" });
  } catch {
    return null;
  }
  if (res.status === 401) {
    signedOut();
    return null;
  }
  if (!res.ok) return null;
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    return null;
  }
  return parseSystemRequests(data);
}

/** GET /api/mcp/status reads whether other AI apps may read the record. */
export async function getMcpStatus(
  fetchFn: FetchLike = fetch,
): Promise<McpStatus> {
  const res = await fetchFn("/api/mcp/status", { method: "GET", credentials: "same-origin" });
  if (res.status === 401) {
    signedOut();
    throw new Error(await serverError(res));
  }
  if (!res.ok) {
    throw new Error(await serverError(res));
  }
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new Error(UNREADABLE);
  }
  const status = parseMcpStatus(data);
  if (status === null) {
    throw new Error(UNREADABLE);
  }
  return status;
}

export async function getSystem(fetchFn: FetchLike = fetch): Promise<SystemReply> {
  const res = await fetchFn("/api/system", { method: "GET", credentials: "same-origin" });
  if (res.status === 401) {
    signedOut();
    throw new Error(await serverError(res));
  }
  if (!res.ok) {
    throw new Error(await serverError(res));
  }
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new Error(UNREADABLE);
  }
  if (!isSystemReply(data)) {
    throw new Error(UNREADABLE);
  }
  const status = data.status;
  const settings = data.settings.map((setting) => ({
    name: setting.name,
    ...(typeof setting.label === "string" ? { label: setting.label } : {}),
    group: setting.group,
    what: setting.what,
    type: setting.type,
    choices: setting.choices === null ? null : [...setting.choices],
    min: setting.min,
    max: setting.max,
    unit: setting.unit,
    default: setting.default,
    value: setting.value,
    isSet: setting.isSet,
    secret: setting.secret,
    livesIn: setting.livesIn,
    editable: setting.editable,
    needsRestart: setting.needsRestart,
  }));
  return {
    status: {
      version: status.version,
      schema: status.schema,
      record: status.record,
      recordReason: status.recordReason,
      chatModel: { name: status.chatModel.name, reachable: status.chatModel.reachable },
      workshop: {
        configured: status.workshop.configured,
        reachable: status.workshop.reachable,
        running: status.workshop.running,
      },
      notices: { configured: status.notices.configured, devices: status.notices.devices },
      lastBackup: status.lastBackup,
      ...(status.lastNightly === undefined ? {} : { lastNightly: status.lastNightly }),
      factory: { configured: status.factory.configured },
      workers: status.workers.map((worker) => ({
        name: worker.name,
        kinds: [...worker.kinds],
        reachable: worker.reachable,
        checkedAt: worker.checkedAt,
      })),
      startedAt: status.startedAt,
    },
    settings,
    parts: data.parts.map((part) => ({
      role: part.role,
      does: part.does,
      builtOn: part.builtOn,
      adds: part.adds,
      state: part.state,
    })),
  };
}

function cleanSetting(setting: Setting): Setting {
  return {
    name: setting.name,
    ...(typeof setting.label === "string" ? { label: setting.label } : {}),
    group: setting.group,
    what: setting.what,
    type: setting.type,
    choices: setting.choices === null ? null : [...setting.choices],
    min: setting.min,
    max: setting.max,
    unit: setting.unit,
    default: setting.default,
    value: setting.value,
    isSet: setting.isSet,
    secret: setting.secret,
    livesIn: setting.livesIn,
    editable: setting.editable,
    needsRestart: setting.needsRestart,
  };
}

async function readSettingReply(res: Response): Promise<Setting> {
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new Error(UNREADABLE);
  }
  if (!isSetting(data)) {
    throw new Error(UNREADABLE);
  }
  return cleanSetting(data);
}

async function sendSettingChange(
  name: string,
  method: "PUT" | "DELETE",
  value: string | null,
  fetchFn: FetchLike,
): Promise<Setting> {
  const path = `/api/system/settings/${pathPart(name)}`;
  const init: RequestInit = {
    method,
    credentials: "same-origin",
    headers: method === "PUT"
      ? { "X-AGNTI": "1", "Content-Type": "application/json" }
      : { "X-AGNTI": "1" },
  };
  if (method === "PUT") {
    init.body = JSON.stringify({ value: value ?? "" });
  }
  const res = await fetchFn(path, init);
  if (res.status === 401) {
    signedOut();
    throw new Error(await serverError(res));
  }
  if (!res.ok) {
    throw new Error(await serverError(res));
  }
  return readSettingReply(res);
}

/** PUT /api/system/settings/<name> changes one editable setting and returns it. */
export async function putSetting(
  name: string,
  value: string,
  fetchFn: FetchLike = fetch,
): Promise<Setting> {
  return sendSettingChange(name, "PUT", value, fetchFn);
}

/** DELETE /api/system/settings/<name> puts one setting back to its default and returns it. */
export async function deleteSetting(
  name: string,
  fetchFn: FetchLike = fetch,
): Promise<Setting> {
  return sendSettingChange(name, "DELETE", null, fetchFn);
}

export const updateSetting = putSetting;
export const saveSetting = putSetting;
export const setSetting = putSetting;
export const changeSetting = putSetting;
export const setSystemSetting = putSetting;
export const changeSystemSetting = putSetting;
export const updateSystemSetting = putSetting;
export const putSystemSetting = putSetting;
export const saveSystemSetting = putSetting;
export const resetSetting = deleteSetting;
export const resetSystemSetting = deleteSetting;
export const deleteSystemSetting = deleteSetting;
export const clearSetting = deleteSetting;
export const restoreSetting = deleteSetting;
