// What agents are doing, and what waits on the owner's yes (DS1 B18, B19).
import { useState } from "react";
import { Button, cx } from "./ui.tsx";
import { money } from "./dates.ts";
import { approvalQuestion, approvalReason } from "./approval-model.ts";
import type { ApprovalTone, ApprovalTopRow } from "./approval-model.ts";

const BUDGET_WIDTHS = [
  "w-0", "w-1/12", "w-2/12", "w-3/12", "w-4/12", "w-5/12", "w-6/12",
  "w-7/12", "w-8/12", "w-9/12", "w-10/12", "w-11/12", "w-full",
];

function budgetWidth(share: number): string {
  const step = Number.isFinite(share) ? Math.round(Math.min(1, Math.max(0, share)) * 12) : 0;
  return BUDGET_WIDTHS[step];
}

/** Said of a job that may not spend, in place of £0.00 of £0.00. */
const COSTS_NOTHING = "Costs nothing";

export function BudgetBar({ spent, budget, model }: { spent: number; budget: number; model?: string }) {
  // A job that may spend nothing and spent nothing has an empty bar, not a full red one.
  const share = budget > 0 ? Math.min(1, spent / budget) : spent > 0 ? 1 : 0;
  const fill = share >= 1 ? "bg-danger" : share > 0.8 ? "bg-attention" : "bg-text";
  // Nothing to spend and nothing spent: a bar and "£0.00 of £0.00" would measure nothing.
  if (budget === 0 && spent === 0) {
    return (
      <div className="flex items-center justify-between gap-2">
        <span className="text-md text-text-secondary">{COSTS_NOTHING}</span>
        {model && <span className="min-w-0 truncate text-xs text-text-tertiary">{model}</span>}
      </div>
    );
  }
  return (
    <div>
      <div className="h-1 overflow-hidden rounded-pill bg-surface-selected" role="meter" aria-label="Spend"
        aria-valuemin={0} aria-valuemax={budget} aria-valuenow={spent} aria-valuetext={`${money(spent)} of ${money(budget)}`}>
        <div className={cx("h-full rounded-pill", fill, budgetWidth(share))} />
      </div>
      <div className="mt-1 flex items-center justify-between gap-2">
        <span className="text-md font-mono tabular text-text-secondary">{money(spent)} of {money(budget)}</span>
        {model && <span className="min-w-0 truncate text-xs text-text-tertiary">{model}</span>}
      </div>
    </div>
  );
}

export interface Approval {
  id: string;
  job: string;
  askedAt: Date;
  question: string;
  why: string;
  /** Whole pence. */
  spent: number;
  asks: number;
  limit: number;
}

/** One approval row as the screen draws it: the same words and amounts from Work and a job's detail. */
export function approvalFor(a: {
  id: string;
  jobTitle: string;
  amountPence: number;
  reason: string;
  createdAt: string;
}, spentPence: number): Approval {
  const asked = new Date(a.createdAt);
  return {
    id: a.id,
    job: a.jobTitle,
    askedAt: Number.isNaN(asked.getTime()) ? new Date(0) : asked,
    question: approvalQuestion(a.jobTitle, a.amountPence),
    why: approvalReason(a.jobTitle, a.amountPence, a.reason),
    spent: spentPence,
    asks: a.amountPence,
    // Nothing is approved yet: one approval covers the whole budget, so the new limit is the amount asked.
    limit: 0,
  };
}

const APPROVAL_BUSY_WHY = "Wait for this answer to finish";

export function ApprovalCard({ a, top, deadline, tone, onApprove, onRefuse, onOpen, busy, disabled, why }: {
  a: Approval; top: ApprovalTopRow; deadline: string; tone: ApprovalTone;
  onApprove: () => void; onRefuse: () => void; onOpen?: () => void; busy?: "approve" | "refuse";
  disabled?: boolean; why?: string;
}) {
  const [more, setMore] = useState(false);
  const approveWhy = disabled ? why : busy === "refuse" ? APPROVAL_BUSY_WHY : undefined;
  const refuseWhy = disabled ? why : busy === "approve" ? APPROVAL_BUSY_WHY : undefined;
  return (
    <section aria-label={a.question} className="on-mark rounded-card bg-mark p-4 text-mark-text lg:p-5">
      <div className="flex items-center gap-2">
        <span className="text-sm font-semibold text-text">Needs you</span>
        <span className="text-sm ml-auto shrink-0 tabular text-text-secondary">{top.asked}</span>
      </div>
      <p className="mt-3 break-words text-lg text-text">{a.question}</p>
      {a.why.trim() !== "" && (
        <>
          <p className={cx("text-md mt-1 break-words text-text-secondary", !more && "line-clamp-3")}>{a.why}</p>
          {a.why.length > 160 && (
            <button type="button" onClick={() => setMore(!more)} aria-expanded={more}
              aria-label={more ? "Show less of the reason" : "Show more of the reason"}
              className="text-md -mx-2 inline-flex min-h-tap min-w-tap items-center justify-center px-2 text-accent transition-colors duration-fast ease-out hover:text-text active:text-text-secondary focus-visible:-outline-offset-2">
              {more ? "Less" : "More"}
            </button>
          )}
        </>
      )}
      <p className={cx("text-md mt-2 break-words", tone === "warning" ? "text-attention" : "text-text-secondary")}>{deadline}</p>
      <dl className="text-md mt-3 flex flex-col gap-y-1">
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-text-secondary">Spent so far</dt>
          <dd className="text-right font-mono tabular text-text">{money(a.spent)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-text-secondary">Asks for</dt>
          <dd className="text-right font-mono tabular text-text">{money(a.asks)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-text-secondary">New limit</dt>
          <dd className="text-right font-mono tabular text-text">{money(a.limit + a.asks)}</dd>
        </div>
      </dl>
      <div className="mt-4 grid grid-cols-1 gap-2 lg:flex lg:flex-row-reverse lg:justify-start">
        <Button onClick={onApprove} waiting={busy === "approve"} disabled={disabled === true || busy === "refuse"}
          why={approveWhy}>Approve {money(a.asks)}</Button>
        <Button look="secondary" onClick={onRefuse} waiting={busy === "refuse"} disabled={disabled === true || busy === "approve"}
          why={refuseWhy}>Refuse</Button>
        {onOpen !== undefined && <Button look="quiet" onClick={onOpen}>See the job</Button>}
      </div>
    </section>
  );
}
