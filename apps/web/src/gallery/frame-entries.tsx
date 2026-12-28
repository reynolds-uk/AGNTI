// The app frame in every state, drawn from the real frame components with made-up data.
import { useEffect } from "react";
import type { ReactNode } from "react";
import { FramePreview } from "../App.tsx";
import { accountSheetRows, frameCounts, frameMap } from "../frame-model.ts";
import type { FrameTabCounts } from "../frame-model.ts";
import { states } from "./frame-data.ts";

type FrameState = (typeof states)[number];

function countsFor(state: FrameState): FrameTabCounts {
  const reply = state.replies["GET /api/today"];
  if (!reply || "fail" in reply || "wait" in reply || reply.status >= 400) return {};
  return frameCounts(reply.body, new Date());
}

function isOnline(state: FrameState): boolean {
  return !Object.values(state.replies).some((reply) => "fail" in reply);
}

/** The frame map above the previews: where every destination lives on a phone and a desk. */
function FrameMapSummary() {
  const phone = frameMap("phone");
  const desk = frameMap("desk");
  const account = accountSheetRows({ desk: true, install: true });
  return (
    <section aria-label="Frame map" className="mb-4 rounded-card border border-border bg-surface p-4">
      <h2 className="mb-2 text-sm font-medium text-text-secondary">Frame map</h2>
      <div className="flex flex-col gap-1 text-md text-text">
        <p><span className="font-medium">Phone</span>: {phone.controls.map((item) => item.label).join(", ")}</p>
        <p><span className="font-medium">Desk</span>: {desk.controls.map((item) => item.label).join(", ")}</p>
        <p><span className="font-medium">Account</span>: {account.map((row) => row.title).join(", ")}</p>
      </div>
    </section>
  );
}

/** Keep the browser's online flag in step with the state being shown. */
function SyncOnline({ online }: { online: boolean }) {
  useEffect(() => {
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  }, [online]);
  return null;
}

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => (
    <>
      <FrameMapSummary />
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-2">
          <p className="text-sm font-medium text-text-secondary">Phone</p>
          <FramePreview layout="phone" counts={countsFor(state)} tab="work" updated="Updated just now" />
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <p className="text-sm font-medium text-text-secondary">Desk</p>
          <FramePreview layout="desk" counts={countsFor(state)} tab="work" updated="Updated just now" />
        </div>
      </div>
      <SyncOnline online={isOnline(state)} />
    </>
  ),
}));
