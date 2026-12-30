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
  // "0.1.0-3d1e238" is version 0.1 and what it was built from. The last number is said only when it is not nothing.
  const [, version, patch, build] = /^(\d+\.\d+)\.(\d+)(?:-([0-9a-f]{7,40}))?$/.exec(reply.release ?? "") ?? [];
  const name = version === undefined ? reply.release ?? "not set" : `${version}${patch === "0" ? "" : `.${patch}`}${build === undefined ? "" : ` (${build})`}`;
  return `Version ${name}, record schema ${reply.schema}`;
}
