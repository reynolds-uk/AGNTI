// The sample project: loading it with one tap, and taking it out again from its own page.
import { useRef, useState } from "react";
import { api } from "./api.ts";
import { openAddress } from "./address.ts";
import { projectPageAddress } from "./project-page-model.ts";
import { Dialog } from "./overlays.tsx";
import { Button, Card } from "./ui.tsx";
import {
  SAMPLE_FAILED,
  SAMPLE_KEEP_LABEL,
  SAMPLE_NOTICE_LABEL,
  SAMPLE_NOTICE_LINE,
  SAMPLE_TAKE_OUT_BODY,
  SAMPLE_TAKE_OUT_FAILED,
  SAMPLE_TAKE_OUT_LABEL,
  SAMPLE_TAKE_OUT_TITLE,
} from "./sample-model.ts";

const words = (error: unknown, fallback: string) =>
  error instanceof Error && error.message.trim() !== "" ? error.message : fallback;

export interface SampleLoad {
  loading: boolean;
  error: string | null;
  /** Loads the sample if it is not in already, then opens its project. */
  open: () => Promise<void>;
}

export function useSample(): SampleLoad {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const open = async () => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    setError(null);
    try {
      const { projectId } = await api.loadSample();
      openAddress(projectId === null ? "/projects" : projectPageAddress(projectId));
    } catch (cause) {
      setError(words(cause, SAMPLE_FAILED));
    } finally {
      busy.current = false;
      setLoading(false);
    }
  };
  return { loading, error, open };
}

/** One quiet card on the sample's own page, with the way to take it out. */
export function SampleNotice({ why, onTakenOut }: { why?: string; onTakenOut: () => void }) {
  const [asking, setAsking] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const takeOut = async () => {
    setAsking(false);
    setWaiting(true);
    setError(null);
    try {
      await api.takeOutSample();
      onTakenOut();
    } catch (cause) {
      setError(words(cause, SAMPLE_TAKE_OUT_FAILED));
    } finally {
      setWaiting(false);
    }
  };
  return (
    <Card label={SAMPLE_NOTICE_LABEL} className="mb-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 basis-1/2 break-words text-md text-text-secondary">{SAMPLE_NOTICE_LINE}</p>
        <Button look="secondary" waiting={waiting} disabled={why !== undefined} why={why}
          onClick={() => setAsking(true)}>
          {SAMPLE_TAKE_OUT_LABEL}
        </Button>
      </div>
      {error !== null && <p role="alert" className="mt-2 break-words text-md text-danger">{error}</p>}
      <Dialog open={asking} title={SAMPLE_TAKE_OUT_TITLE} body={SAMPLE_TAKE_OUT_BODY}
        action={SAMPLE_TAKE_OUT_LABEL} cancel={SAMPLE_KEEP_LABEL}
        onAction={() => { void takeOut(); }} onCancel={() => setAsking(false)} />
    </Card>
  );
}
