import type { DatabaseSync } from "node:sqlite";
import { attention } from "../attention/today.ts";
import { briefFromRecord } from "../brief/from-record.ts";

type Response = { status: number; body: object };

function unreadable(): Response {
  return { status: 500, body: { error: "the record cannot be read" } };
}

export function todayBody(db: DatabaseSync, now: Date): Response {
  try {
    return { status: 200, body: attention(db, now.toISOString()) };
  } catch {
    return unreadable();
  }
}

export function briefBody(db: DatabaseSync, now: Date): Response {
  try {
    const brief = briefFromRecord(db, now);
    return {
      status: 200,
      body: { ...brief, madeAt: now.toISOString() },
    };
  } catch {
    return unreadable();
  }
}
