import { clock, money, shortDay } from "./dates.ts";
import { durationWords } from "./duration-words.ts";

export interface ApprovalRequest {
  jobTitle: string;
  amountMinor: number;
  reason: string;
  askedAt: string;
  expiresAt: string;
  state: "waiting" | "approved" | "declined" | "expired";
}

export type ApprovalTone = "quiet" | "warning";

export interface ApprovalTopRow {
  mark: "Needs you";
  asked: string;
}

export interface ApprovalCard {
  title: string;
  amount: string;
  reason: string;
  approveLabel: string | null;
  declineLabel: string | null;
  note: string;
  tone: ApprovalTone;
  top: ApprovalTopRow;
}

const HOUR_MS = 60 * 60 * 1000;

/** The question an approval card asks, shared by Work and a job's detail. */
export function approvalQuestion(jobTitle: string, amountMinor: number): string {
  return `Spend up to ${money(amountMinor)} on ${jobTitle}?`;
}

function comparisonWords(value: string): string {
  return value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

/** The card's reason line, empty when the reason only repeats the question or is blank. */
export function approvalReason(jobTitle: string, amountMinor: number, reason: string): string {
  const words = typeof reason === "string" ? reason : "";
  if (words.trim() === "") return "";
  const question = comparisonWords(approvalQuestion(jobTitle, amountMinor));
  return comparisonWords(words) === question ? "" : words;
}

function deadlineLine(expiresAt: string, now: Date): { note: string; tone: ApprovalTone } {
  const expires = new Date(expiresAt);
  const expiresMs = expires.getTime();
  const nowMs = now instanceof Date ? now.getTime() : NaN;
  if (!Number.isFinite(expiresMs) || !Number.isFinite(nowMs)) {
    return { note: "", tone: "quiet" };
  }
  const left = expiresMs - nowMs;
  if (left < 0) return { note: "The time to answer has passed", tone: "warning" };
  const at = clock(expires);
  const days = daysBetween(now, expires);
  const day = days === 0 ? "" : days === 1 ? " tomorrow" : ` on ${shortDay(expires, now)}`;
  const countdown = left < HOUR_MS ? `, in ${durationWords(left)}` : "";
  return {
    note: `Answer by ${at}${day}${countdown}`,
    tone: left < HOUR_MS ? "warning" : "quiet",
  };
}

export function approvalCard(r: ApprovalRequest, now: Date): ApprovalCard {
  const title = `Spend for ${r.jobTitle}`;
  const amount = money(r.amountMinor);
  const reason = approvalReason(r.jobTitle, r.amountMinor, r.reason);
  const top: ApprovalTopRow = {
    mark: "Needs you",
    asked: clock(new Date(r.askedAt)),
  };
  const expired = now.getTime() > Date.parse(r.expiresAt);

  if (r.state === "approved") {
    return { title, amount, reason, approveLabel: null, declineLabel: null, note: "Approved", tone: "quiet", top };
  }
  if (r.state === "declined") {
    return {
      title,
      amount,
      reason,
      approveLabel: null,
      declineLabel: null,
      note: "Declined. Nothing was spent.",
      tone: "quiet",
      top,
    };
  }
  if (r.state === "expired") {
    return {
      title,
      amount,
      reason,
      approveLabel: null,
      declineLabel: null,
      note: "Expired. Nothing was spent.",
      tone: "quiet",
      top,
    };
  }
  const deadline = deadlineLine(r.expiresAt, now);
  return {
    title,
    amount,
    reason,
    approveLabel: expired ? null : `Approve ${amount}`,
    declineLabel: expired ? null : "Decline",
    note: deadline.note,
    tone: deadline.tone,
    top,
  };
}

/** Whole days from one to the other, by the calendar and not by the clock. */
export function daysBetween(from: Date, to: Date): number {
  return Math.round((Date.UTC(to.getFullYear(), to.getMonth(), to.getDate()) - Date.UTC(from.getFullYear(), from.getMonth(), from.getDate())) / 86_400_000);
}
