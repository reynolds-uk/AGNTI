// T88-04: System's "Other AI apps" section: whether other apps may read the record, and how.
import { useCallback, useEffect, useState } from "react";
import { CloudOff } from "lucide-react";
import { getMcpStatus } from "./system-api.ts";
import type { McpStatus } from "./system-api.ts";
import { useCopyButton } from "./copy.ts";
import { staleWords } from "./last-good-model.ts";
import {
  SYSTEM_OFFLINE_BODY,
  SYSTEM_OFFLINE_TITLE,
  SYSTEM_OFFLINE_WHY,
  SYSTEM_REFRESH_LABEL,
} from "./system-model.ts";
import {
  SYSTEM_APPS_ADDRESS_TITLE,
  SYSTEM_APPS_CONFIG_LINE,
  SYSTEM_APPS_DOCS_HREF,
  SYSTEM_APPS_DOCS_LABEL,
  SYSTEM_APPS_ERROR_REASON,
  SYSTEM_APPS_ERROR_TITLE,
  SYSTEM_APPS_LEAD,
  SYSTEM_APPS_LOADING_LABEL,
  SYSTEM_APPS_OFFERS_TITLE,
  SYSTEM_APPS_READS_TITLE,
  SYSTEM_APPS_STATE_TITLE,
  mcpAddress,
  mcpStatusView,
} from "./system-apps-model.ts";
import type { SystemAppsView } from "./system-apps-model.ts";
import {
  Button,
  Empty,
  ErrorState,
  SectionHeader,
  SkeletonRows,
  useOnline,
} from "./ui.tsx";
import { useShownLoading } from "./use-shown-loading.ts";

export interface SystemAppsLoad {
  view: SystemAppsView | null;
  lastGood: SystemAppsView | null;
  lastGoodAt: number | null;
  loading: boolean;
  error: string | null;
  reload: () => void;
}

function loadReason(cause: unknown): string {
  return cause instanceof Error && cause.message ? cause.message : SYSTEM_APPS_ERROR_REASON;
}

/** Reads the other-apps status, keeps the last good reading, and can be read again. */
export function useSystemAppsStatus(refreshKey?: number | null): SystemAppsLoad {
  const [status, setStatus] = useState<McpStatus | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    void getMcpStatus()
      .then((next) => {
        if (!live) return;
        setStatus(next);
        setSavedAt(Date.now());
        setLoading(false);
      })
      .catch((cause) => {
        if (!live) return;
        setError(loadReason(cause));
        setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [refreshKey, attempt]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  const now = new Date();
  const view = status === null ? null : mcpStatusView(status, now);
  return {
    view,
    lastGood: view,
    lastGoodAt: savedAt,
    loading,
    error,
    reload,
  };
}

function AppsAddressCopy({ text }: { text: string }) {
  const { label, announcement, copy } = useCopyButton();
  return (
    <>
      <Button look="quiet" onClick={() => void copy(text)}>{label}</Button>
      <span role="status" className="sr-only">{announcement}</span>
    </>
  );
}

function AppsReading({ view, stale }: { view: SystemAppsView; stale?: string }) {
  const [origin] = useState(() => (
    typeof window !== "undefined" && typeof window.location?.origin === "string"
      ? window.location.origin
      : ""
  ));
  const address = mcpAddress(origin, view.path);
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {stale !== undefined && (
        <p className="break-words text-sm text-text-tertiary">{stale}</p>
      )}
      <p className="break-words text-md text-text-secondary">{SYSTEM_APPS_LEAD}</p>
      <ul className="overflow-hidden rounded-card border border-border bg-surface">
        <li className="border-t border-border px-4 py-3 first:border-t-0">
          <span className="block text-sm text-text-secondary">{SYSTEM_APPS_STATE_TITLE}</span>
          <span className="block break-words text-md text-text">{view.stateLine}</span>
        </li>
        <li className="border-t border-border px-4 py-3 first:border-t-0">
          <span className="block text-sm text-text-secondary">{SYSTEM_APPS_OFFERS_TITLE}</span>
          <span className="block break-words text-md text-text">{view.offersWords}</span>
        </li>
        <li className="border-t border-border px-4 py-3 first:border-t-0">
          <span className="block text-sm text-text-secondary">{SYSTEM_APPS_READS_TITLE}</span>
          <span className="block break-words text-md text-text">{view.readsTodayWords}</span>
          <span className="block break-words text-sm text-text-tertiary">{view.lastReadWords}</span>
        </li>
      </ul>
      <section className="flex min-w-0 flex-col">
        <SectionHeader title={SYSTEM_APPS_ADDRESS_TITLE} />
        <div className="flex min-w-0 flex-col gap-2 rounded-card border border-border bg-surface px-4 py-3">
          <div className="flex min-w-0 items-start gap-2">
            <code className="min-w-0 flex-1 break-all font-mono text-sm text-text">{address}</code>
            <AppsAddressCopy text={address} />
          </div>
        </div>
      </section>
      <div className="flex min-w-0 flex-col gap-1">
        <p className="break-words text-sm text-text-secondary">{SYSTEM_APPS_CONFIG_LINE}</p>
        <a href={SYSTEM_APPS_DOCS_HREF}
          className="inline-flex min-h-tap items-center self-start text-sm font-medium text-link underline underline-offset-2 transition-colors duration-fast ease-out hover:text-text active:text-text-secondary focus-visible:-outline-offset-2">
          {SYSTEM_APPS_DOCS_LABEL}
        </a>
      </div>
    </div>
  );
}

export function SystemApps({ view, lastGood, lastGoodAt, loading, error, onRetry }: {
  view: SystemAppsView | null;
  lastGood: SystemAppsView | null;
  lastGoodAt: number | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  const online = useOnline();
  const shownLoading = useShownLoading(loading);

  if (!online) {
    if (lastGood !== null) {
      return (
        <AppsReading
          view={lastGood}
          stale={staleWords(lastGoodAt)}
        />
      );
    }
    return (
      <Empty icon={CloudOff} title={SYSTEM_OFFLINE_TITLE}
        action={
          <Button look="secondary" disabled why={SYSTEM_OFFLINE_WHY}>
            {SYSTEM_REFRESH_LABEL}<span className="sr-only">{". "}{SYSTEM_OFFLINE_WHY}</span>
          </Button>
        }>
        {SYSTEM_OFFLINE_BODY}
      </Empty>
    );
  }
  if (loading && shownLoading) {
    return <SkeletonRows rows={4} label={SYSTEM_APPS_LOADING_LABEL} />;
  }
  if (error !== null) {
    return <ErrorState title={SYSTEM_APPS_ERROR_TITLE} reason={error} onRetry={onRetry} />;
  }
  if (view === null) {
    return loading ? null : (
      <ErrorState
        title={SYSTEM_APPS_ERROR_TITLE}
        reason={SYSTEM_APPS_ERROR_REASON}
        onRetry={onRetry}
      />
    );
  }
  return <AppsReading view={view} />;
}
