import { clock, money } from "./dates.ts";

export interface ApprovalRequest {
  jobTitle: string;
  amountMinor: number;
  reason: string;
  expiresAt: string;
  state: "waiting" | "approved" | "declined" | "expired";
}

export interface ApprovalCard {
  title: string;
  amount: string;
  reason: string;
  approveLabel: string | null;
  declineLabel: string | null;
  note: string;
}

export function approvalCard(r: ApprovalRequest, now: Date): ApprovalCard {
  const title = `Spend for ${r.jobTitle}`;
  const amount = money(r.amountMinor);
  const reason = r.reason;
  const expired = now.getTime() > Date.parse(r.expiresAt);

  if (r.state === "approved") {
    return { title, amount, reason, approveLabel: null, declineLabel: null, note: "Approved" };
  }
  if (r.state === "declined") {
    return {
      title,
      amount,
      reason,
      approveLabel: null,
      declineLabel: null,
      note: "Declined. Nothing was spent.",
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
    };
  }
  return {
    title,
    amount,
    reason,
    approveLabel: `Approve ${amount}`,
    declineLabel: "Decline",
    note: `Answer by ${clock(new Date(r.expiresAt))}`,
  };
}
