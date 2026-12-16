// An approval request: a spend that needs the owner's yes.
// Pure: no imports, so it can run anywhere.

export interface ApprovalRequest {
  id: string;
  jobId: string;
  kind: "spend";
  amountMinor: number;
  currency: "GBP";
  reason: string;
  createdAt: string;
  expiresAt: string;
}

export type ApprovalState = "waiting" | "approved" | "declined" | "expired";

const ID = /^[a-z0-9-]{3,64}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const KEYS = ["id", "jobId", "kind", "amountMinor", "currency", "reason", "createdAt", "expiresAt"];

function isIso(value: unknown): value is string {
  return typeof value === "string" && ISO.test(value) && !Number.isNaN(Date.parse(value));
}

export function checkApproval(
  x: unknown,
): { ok: true; request: ApprovalRequest } | { ok: false; errors: string[] } {
  if (typeof x !== "object" || x === null || Array.isArray(x)) {
    return { ok: false, errors: ["request must be an object"] };
  }

  const r = x as Record<string, unknown>;
  const errors: string[] = [];

  if (typeof r.id !== "string" || !ID.test(r.id)) {
    errors.push("id must be 3 to 64 lower-case letters, digits or dashes");
  }
  if (typeof r.jobId !== "string" || !ID.test(r.jobId)) {
    errors.push("jobId must be 3 to 64 lower-case letters, digits or dashes");
  }
  if (r.kind !== "spend") {
    errors.push('kind must be "spend"');
  }
  if (
    typeof r.amountMinor !== "number" ||
    !Number.isInteger(r.amountMinor) ||
    r.amountMinor < 1 ||
    r.amountMinor > 100000
  ) {
    errors.push("amountMinor must be a whole number from 1 to 100000");
  }
  if (r.currency !== "GBP") {
    errors.push('currency must be "GBP"');
  }
  if (
    typeof r.reason !== "string" ||
    r.reason.length < 1 ||
    r.reason.length > 300 ||
    /[\r\n\u2028\u2029]/.test(r.reason)
  ) {
    errors.push("reason must be 1 to 300 characters on one line");
  }

  const createdOk = isIso(r.createdAt);
  const expiresOk = isIso(r.expiresAt);
  if (!createdOk) {
    errors.push("createdAt must be an ISO time");
  }
  if (!expiresOk) {
    errors.push("expiresAt must be an ISO time");
  }
  if (createdOk && expiresOk && Date.parse(r.expiresAt as string) <= Date.parse(r.createdAt as string)) {
    errors.push("expiresAt must be after createdAt");
  }

  for (const key of Object.keys(r)) {
    if (!KEYS.includes(key)) {
      errors.push(`unexpected key: ${key}`);
    }
  }

  return errors.length === 0
    ? { ok: true, request: x as ApprovalRequest }
    : { ok: false, errors };
}

export function decide(
  state: ApprovalState,
  answer: "approve" | "decline",
  nowIso: string,
  request: ApprovalRequest,
): ApprovalState {
  if (state !== "waiting") {
    return state;
  }
  if (Date.parse(nowIso) >= Date.parse(request.expiresAt)) {
    return "expired";
  }
  return answer === "approve" ? "approved" : "declined";
}
