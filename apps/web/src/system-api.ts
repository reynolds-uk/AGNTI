// Reads the server's system status and settings.
import { signedOut } from "./signed-out.ts";
import { isSystemReply } from "./system-model.ts";
import type { SystemReply } from "./system-model.ts";

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;
export type { Setting, SystemReply, SystemStatus } from "./system-model.ts";

const UNREADABLE = "The reply could not be read.";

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
    return data.error;
  }
  return `The Record machine answered with status ${res.status}.`;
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
      factory: { configured: status.factory.configured },
      startedAt: status.startedAt,
    },
    settings,
  };
}
