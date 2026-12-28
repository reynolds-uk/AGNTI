// Which release the Record machine is running, and its schema number.
export interface AboutReply {
  release: string | null;
  schema: number;
}

const RELEASE = /^[A-Za-z0-9._-]{1,40}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isAboutReply(value: unknown): value is AboutReply {
  if (!isRecord(value)) return false;
  const releaseOk =
    value.release === null || (typeof value.release === "string" && RELEASE.test(value.release));
  const schemaOk =
    typeof value.schema === "number" && Number.isSafeInteger(value.schema) && value.schema >= 0;
  return releaseOk && schemaOk;
}

export function aboutLine(reply: unknown): string | null {
  if (!isAboutReply(reply)) return null;
  return `Version ${reply.release ?? "not set"}, record schema ${reply.schema}`;
}
