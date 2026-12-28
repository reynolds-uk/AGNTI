import { clock, money } from "./dates.ts";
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

function deadlineLine(expiresAt: string, now: Date): { note: string; tone: ApprovalTone } {
  const expires = new Date(expiresAt);
  const left = expires.getTime() - now.getTime();
  const at = clock(expires);
  if (Number.isFinite(left) && left >= 0 && left < HOUR_MS) {
    return { note: `Answer by ${at}, in ${durationWords(left)}`, tone: "warning" };
  }
  return { note: `Answer by ${at}`, tone: "quiet" };
}

export function approvalCard(r: ApprovalRequest, now: Date): ApprovalCard {
  const title = `Spend for ${r.jobTitle}`;
  const amount = money(r.amountMinor);
  const reason = r.reason;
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
  if (r.state === "expired" || expired) {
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
    approveLabel: `Approve ${amount}`,
    declineLabel: "Decline",
    note: deadline.note,
    tone: deadline.tone,
    top,
  };
}
