// What agents are doing, and what waits on the owner's yes (DS1 B18, B19).
// The server does not send jobs yet (orders P3 and P5); screens show these with made-up data only in tests.
import { useEffect, useState } from "react";
import { Card, Button, StatusPill, cx } from "./ui.tsx";
import type { Status } from "./ui.tsx";
import { money } from "./dates.ts";
import { approvalQuestion, approvalReason } from "./approval-model.ts";
import type { ApprovalTone, ApprovalTopRow } from "./approval-model.ts";
import { jobTimeWords } from "./work-model.ts";

export interface Job {
  id: string;
  title: string;
  lane: string;
  status: Extract<Status, "running" | "queued" | "passed" | "failed" | "stopped" | "stopping" | "needs-you">;
  startedAt: Date;
  endedAt?: Date;
  /** Whole pence. */
  spent: number;
  budget: number;
  model: string;
  lastStep?: string;
  verdict?: string;
}

/** Re-renders once a second while on. */
function useTick(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [on]);
  return now;
}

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

export function JobCard({ job, waitingLine, onOpen, onStop, onRedirect, current, compact }: {
  job: Job;
  /** Why a queued job is not starting, when there is more to say than Queued. */
  waitingLine?: string | null; onOpen?: () => void; onStop?: () => void; onRedirect?: () => void; current?: boolean; compact?: boolean;
}) {
  const live = job.status === "running" || job.status === "stopping";
  const now = useTick(live);
  const done = job.status === "passed" || job.status === "failed" || job.status === "stopped";
  const elapsed = (job.endedAt?.getTime() ?? now) - job.startedAt.getTime();
  const actions = live && !compact && Boolean(onStop || onRedirect);
  return (
    <article className="relative">
      <Card current={current} label={job.title}
        className={cx("relative", current && "border-border-strong",
          onOpen && "transition-colors duration-fast ease-out has-[button:hover]:border-border-strong has-[button:active]:bg-surface-hover",
          actions && "rounded-b-none")}>
        <div className="flex items-center gap-2">
          <StatusPill status={job.status} />
          <span className="min-w-0 truncate text-xs text-text-tertiary">{job.lane}</span>
          {!done && (
            <span className="text-sm ml-auto shrink-0 font-mono tabular whitespace-nowrap text-text-secondary">
              {jobTimeWords(job.status, elapsed)}
            </span>
          )}
        </div>
        {onOpen ? (
          <button type="button" onClick={onOpen}
            className="mt-2 min-h-tap block w-full min-w-0 line-clamp-2 break-words text-left text-md font-medium text-text after:absolute after:inset-0 after:content-['']">
            {job.title}
          </button>
        ) : (
          <p className="mt-2 line-clamp-2 break-words text-md font-medium text-text">{job.title}</p>
        )}
        {!done && !compact && <div className="mt-3"><BudgetBar spent={job.spent} budget={job.budget} model={job.model} /></div>}
        {job.status === "queued" && waitingLine && !compact && (
          <p className="mt-2 break-words text-md text-text-secondary">{waitingLine}</p>
        )}
        {job.status === "running" && job.lastStep && !compact && (
          <p className="text-md mt-2 truncate text-text-secondary">{job.lastStep}</p>
        )}
        {done && (
          <div className="mt-2 flex items-start gap-3">
            {job.verdict && <p className="text-md min-w-0 flex-1 break-words text-text-secondary">{job.verdict}</p>}
            <span className="text-md ml-auto shrink-0 font-mono tabular text-text-secondary">{money(job.spent)}</span>
          </div>
        )}
      </Card>
      {/* Actions sit outside the pressable card, so a button is never inside a button. */}
      {actions && (
        <div className="relative z-10 grid grid-cols-2 gap-2 rounded-b-card border border-t-0 border-border bg-surface px-4 pb-4 pt-3 lg:flex lg:justify-end lg:px-5">
          {onRedirect && <Button look="secondary" onClick={onRedirect} disabled={job.status === "stopping"}
            why={job.status === "stopping" ? "The job is stopping" : undefined}>Redirect</Button>}
          {onStop && <Button look="danger-quiet" onClick={onStop} waiting={job.status === "stopping"}>Stop job</Button>}
        </div>
      )}
    </article>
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
    <section aria-label={a.question} className="approval relative overflow-hidden rounded-card border bg-surface p-4 lg:p-5">
      <span aria-hidden className="absolute inset-x-0 top-0 h-1 bg-attention-bg" />
      <div className="flex items-center gap-2">
        <StatusPill status="needs-you" />
        <span className="text-sm ml-auto shrink-0 font-mono tabular text-text-tertiary">{top.asked}</span>
      </div>
      <p className="mt-3 break-words text-md font-medium text-text">{a.question}</p>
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
