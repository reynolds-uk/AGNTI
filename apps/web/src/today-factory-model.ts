// One quiet row on Today when the factory needs the owner or has run out of work.
import type { FactoryReply } from "./factory-model.ts";
import {
  FACTORY_OUT_OF_WORK_WORDS,
  idleSinceDetail,
  needsFromReply,
  needsYouTodayWords,
  parseIdleSince,
} from "./factory-needs-model.ts";
import { FACTORY_PATH } from "./route-model.ts";

export const TODAY_FACTORY_GROUP = "Factory";

export interface TodayFactoryRow {
  key: "factory";
  title: string;
  detail?: string;
  address: string;
}

/** The row Today shows for a factory reply, or nothing when there is nothing to say. */
export function todayFactoryRow(reply: FactoryReply | null): TodayFactoryRow | null {
  const view = needsFromReply(reply);
  if (view === null) return null;
  if (view.rows.length > 0) {
    return {
      key: "factory",
      title: needsYouTodayWords(view.rows.length),
      address: FACTORY_PATH,
    };
  }
  if (reply === null || reply.on !== true || !("status" in reply)) return null;
  const idleSince = parseIdleSince(reply.status.idleSince);
  if (idleSince === null) return null;
  return {
    key: "factory",
    title: FACTORY_OUT_OF_WORK_WORDS,
    detail: idleSinceDetail(idleSince),
    address: FACTORY_PATH,
  };
}

export const factoryTodayRow = todayFactoryRow;
