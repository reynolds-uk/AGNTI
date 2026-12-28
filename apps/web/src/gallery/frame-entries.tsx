// The app frame in every state, drawn from the real frame components with made-up data.
import { useEffect } from "react";
import type { ReactNode } from "react";
import { CloudOff } from "lucide-react";
import { FramePreview } from "../frame-preview.tsx";
import { SignIn } from "../screens/SignIn.tsx";
import { ShellLoading } from "../lazy.tsx";
import { ErrorState } from "../ui.tsx";
import {
  FRAME_LOADING_LABEL,
  accountSheetRows,
  frameCounts,
  frameMap,
} from "../frame-model.ts";
import type { FrameTabCounts } from "../frame-model.ts";
import { BACK_WORDS, OFFLINE_WORDS } from "../online-model.ts";
import { FRAME_FACTORY_SAMPLE, states } from "./frame-data.ts";

type FrameState = (typeof states)[number];

const FRAME_NOW = new Date("2026-12-20T12:00:00.000Z");

function countsFor(state: FrameState): FrameTabCounts {
  const reply = state.replies["GET /api/today"];
  if (!reply || "fail" in reply || "wait" in reply || reply.status >= 400) return {};
  return frameCounts(reply.body, FRAME_NOW);
}

function isOnline(state: FrameState): boolean {
  return !Object.values(state.replies).some((reply) => "fail" in reply);
}

function sessionKind(state: FrameState): "loading" | "signed-out" | "signed-in" {
  const reply = state.replies["GET /api/session"];
  if (!reply) return "signed-in";
  if ("wait" in reply) return "loading";
  if ("fail" in reply || reply.status >= 400) return "signed-out";
  const body = reply.body as { signedIn?: unknown } | null;
  return body?.signedIn === false ? "signed-out" : "signed-in";
}

function errorReason(state: FrameState): string {
  const reply = state.replies["GET /api/today"];
  if (reply && "status" in reply && reply.status >= 400) {
    const body = reply.body as { error?: unknown } | null;
    if (body && typeof body.error === "string" && body.error.length > 0) return body.error;
  }
  return "The count could not be read.";
}

function FrameContent({ state }: { state: FrameState }): ReactNode {
  if (state.state === "Error") {
    return (
      <div className="px-gutter py-6">
        <ErrorState title="The count could not be read" reason={errorReason(state)} onRetry={() => undefined} />
      </div>
    );
  }
  if (state.state === "Offline") {
    return (
      <>
        <div role="status" aria-live="polite">
          <p className="flex items-center gap-2 border-b border-border bg-surface-selected px-gutter py-2 text-md text-text-secondary lg:text-sm">
            <CloudOff aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
            <span className="min-w-0 break-words">{OFFLINE_WORDS}</span>
          </p>
        </div>
        <main id="main-content" tabIndex={-1} className="px-gutter pb-24 pt-6 lg:pb-10 lg:pt-10">
          <p className="text-md text-text-secondary">The app frame around every screen.</p>
        </main>
      </>
    );
  }
  if (state.state === "Back online") {
    return (
      <>
        <div role="status" aria-live="polite">
          <p className="flex items-center gap-2 border-b border-border bg-ok-bg px-gutter py-2 text-md text-ok lg:text-sm">
            <span className="min-w-0 break-words">{BACK_WORDS}</span>
          </p>
        </div>
        <main id="main-content" tabIndex={-1} className="px-gutter pb-24 pt-6 lg:pb-10 lg:pt-10">
          <p className="text-md text-text-secondary">The app frame around every screen.</p>
        </main>
      </>
    );
  }
  return undefined;
}

/** The frame map above the previews: where every destination lives on a phone and a desk. */
function FrameMapSummary() {
  const phone = frameMap("phone");
  const desk = frameMap("desk");
  const withFactory = frameMap("desk", { factory: FRAME_FACTORY_SAMPLE });
  const account = accountSheetRows({ desk: true, install: true });
  const label = (item: { label: string; badge?: string | null }) =>
    item.badge ? `${item.label} ${item.badge}` : item.label;
  return (
    <section aria-label="Frame map" className="mb-4 rounded-card border border-border bg-surface p-4">
      <h2 className="mb-2 text-sm font-medium text-text-secondary">Frame map</h2>
      <div className="flex flex-col gap-1 text-md text-text">
        <p><span className="font-medium">Phone</span>: {phone.controls.map(label).join(", ")}</p>
        <p><span className="font-medium">Desk</span>: {desk.controls.map(label).join(", ")}</p>
        <p><span className="font-medium">Desk, factory set up</span>: {withFactory.controls.map(label).join(", ")}</p>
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

function Previews({ state }: { state: FrameState }) {
  const session = sessionKind(state);
  if (session === "loading") {
    return (
      <div className="rounded-card border border-border bg-surface p-4">
        <ShellLoading label={FRAME_LOADING_LABEL} />
      </div>
    );
  }
  if (session === "signed-out") {
    return (
      <div className="rounded-card border border-border bg-surface p-4">
        <SignIn onDone={() => undefined} />
      </div>
    );
  }
  const content = FrameContent({ state });
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-2">
        <p className="text-sm font-medium text-text-secondary">Phone</p>
        <FramePreview layout="phone" counts={countsFor(state)} tab="work" updated="Updated just now">
          {content}
        </FramePreview>
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <p className="text-sm font-medium text-text-secondary">Desk</p>
        <FramePreview layout="desk" counts={countsFor(state)} tab="work" updated="Updated just now">
          {content}
        </FramePreview>
      </div>
    </div>
  );
}

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => (
    <>
      <FrameMapSummary />
      <Previews state={state} />
      <SyncOnline online={isOnline(state)} />
    </>
  ),
}));
