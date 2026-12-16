// What agents are doing, and what waits on the owner's yes (DS1 B18, B19).
// The server does not send jobs yet (orders P3 and P5); screens show these with made-up data only in tests.
import { useEffect, useState } from "react";
import { Card, Button, StatusPill, cx } from "./ui.tsx";
import type { Status } from "./ui.tsx";
import { clock, duration, money } from "./dates.ts";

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

export function BudgetBar({ spent, budget, model }: { spent: number; budget: number; model?: string }) {
  const share = budget > 0 ? Math.min(1, spent / budget) : 1;
  const fill = share >= 1 ? "bg-danger" : share > 0.8 ? "bg-attention" : "bg-text";
  return (
    <div>
      <div className="h-1 overflow-hidden rounded-pill bg-surface-selected" role="meter" aria-label="Spend"
        aria-valuemin={0} aria-valuemax={budget} aria-valuenow={spent} aria-valuetext={`${money(spent)} of ${money(budget)}`}>
        <div className={cx("h-full rounded-pill", fill)} style={{ width: `${share * 100}%` }} />
      </div>
      <div className="mt-1 flex items-center justify-between gap-2">
        <span className="text-sm font-mono tabular text-text-secondary">{money(spent)} of {money(budget)}</span>
        {model && <span className="text-xs truncate text-text-tertiary">{model}</span>}
      </div>
    </div>
  );
}

export function JobCard({ job, onOpen, onStop, onRedirect, current, compact }: {
  job: Job; onOpen?: () => void; onStop?: () => void; onRedirect?: () => void; current?: boolean; compact?: boolean;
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
          <span className="text-xs truncate text-text-tertiary">{job.lane}</span>
          <span className="text-sm ml-auto font-mono tabular text-text-secondary">{duration(elapsed)}</span>
        </div>
        {onOpen ? (
          <button type="button" onClick={onOpen}
            className="mt-2 line-clamp-2 text-left text-md font-medium text-text after:absolute after:inset-0 after:content-['']">
            {job.title}
          </button>
        ) : (
          <p className="mt-2 line-clamp-2 text-md font-medium text-text">{job.title}</p>
        )}
        {!done && !compact && <div className="mt-3"><BudgetBar spent={job.spent} budget={job.budget} model={job.model} /></div>}
        {job.status === "running" && job.lastStep && !compact && (
          <p className="text-sm mt-2 truncate text-text-secondary">{job.lastStep}</p>
        )}
        {done && (
          <div className="mt-2 flex items-start gap-3">
            {job.verdict && <p className="text-sm min-w-0 flex-1 text-text-secondary">{job.verdict}</p>}
            <span className="text-sm ml-auto font-mono tabular text-text-secondary">{money(job.spent)}</span>
          </div>
        )}
      </Card>
      {/* Actions sit outside the pressable card, so a button is never inside a button. */}
      {actions && (
        <div className="relative z-10 grid grid-cols-2 gap-2 rounded-b-card border border-t-0 border-border bg-surface px-4 pb-4 pt-3 lg:flex lg:justify-end lg:px-5">
          {onRedirect && <Button look="secondary" onClick={onRedirect} disabled={job.status === "stopping"}>Redirect</Button>}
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

export function ApprovalCard({ a, onApprove, onRefuse, busy }: {
  a: Approval; onApprove: () => void; onRefuse: () => void; busy?: "approve" | "refuse";
}) {
  const [more, setMore] = useState(false);
  return (
    <section aria-label={a.question} className="approval relative overflow-hidden rounded-card border bg-surface p-4 lg:p-5">
      <span aria-hidden className="absolute inset-x-0 top-0 h-1 bg-attention-bg" />
      <div className="flex items-center gap-2">
        <StatusPill status="needs-you" />
        <span className="text-sm truncate text-text-secondary">{a.job}</span>
        <span className="text-sm ml-auto font-mono tabular text-text-tertiary">{clock(a.askedAt)}</span>
      </div>
      <p className="mt-3 text-md font-medium text-text">{a.question}</p>
      <p className={cx("text-sm mt-1 text-text-secondary", !more && "line-clamp-3")}>{a.why}</p>
      {a.why.length > 160 && (
        <button type="button" onClick={() => setMore(!more)} className="text-sm -mx-2 min-h-tap px-2 text-accent">
          {more ? "Less" : "More"}
        </button>
      )}
      <dl className="text-sm mt-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
        <dt className="text-text-secondary">Spent so far</dt><dd className="text-right font-mono tabular text-text">{money(a.spent)}</dd>
        <dt className="text-text-secondary">Asks for</dt><dd className="text-right font-mono tabular text-text">{money(a.asks)}</dd>
        <dt className="text-text-secondary">New limit</dt><dd className="text-right font-mono tabular text-text">{money(a.limit + a.asks)}</dd>
      </dl>
      <div className="mt-4 flex flex-col gap-2 lg:flex-row-reverse lg:justify-start lg:[&>button]:w-auto">
        <Button onClick={onApprove} waiting={busy === "approve"} disabled={busy === "refuse"} wide>Approve {money(a.asks)}</Button>
        <Button look="secondary" onClick={onRefuse} waiting={busy === "refuse"} disabled={busy === "approve"} wide>Refuse</Button>
      </div>
    </section>
  );
}
