// T14-08: a small sheet to set up Face ID or Touch ID for signing in and for approvals.
import { useEffect, useState } from "react";
import { CloudOff, KeyRound } from "lucide-react";
import { Sheet } from "./overlays.tsx";
import { Button, Empty, ErrorState, Field, SkeletonRows, useOnline } from "./ui.tsx";
import { passkeysAvailable } from "./passkey.ts";
import {
  PASSKEY_NAME_LABEL,
  passkeyAnnouncement,
  passkeyDefaultName,
  passkeyNameError,
  passkeySurface,
} from "./device-words.ts";

export function PasskeySetupSheet({ open, onClose, onAdd }: {
  open: boolean;
  onClose: () => void;
  onAdd: (name: string) => Promise<void>;
}) {
  const online = useOnline();
  const [checking, setChecking] = useState(true);
  const [available, setAvailable] = useState(false);
  const [name, setName] = useState(() => passkeyDefaultName(typeof navigator === "undefined" ? "" : navigator.userAgent));
  const [error, setError] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [done, setDone] = useState(false);
  const userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent;
  const state = passkeySurface({
    online,
    checking,
    available,
    name,
    saving: waiting,
    failure: error,
    done,
    userAgent,
    // Another computer's address of numbers has no name that is known here.
    byName: typeof window !== "undefined" && window.location.hostname === "127.0.0.1" ? `http://localhost:${window.location.port}` : null,
  });

  useEffect(() => {
    let live = true;
    passkeysAvailable()
      .then((ok) => {
        if (!live) return;
        setAvailable(ok);
        setChecking(false);
      })
      .catch(() => {
        if (!live) return;
        setAvailable(false);
        setChecking(false);
      });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!open) return;
    setName(passkeyDefaultName(typeof navigator === "undefined" ? "" : navigator.userAgent));
    setError(null);
    setWaiting(false);
    setDone(false);
  }, [open]);

  useEffect(() => {
    if (!done) return;
    const t = setTimeout(onClose, 1000);
    return () => clearTimeout(t);
  }, [done, onClose]);

  const submit = async () => {
    if (passkeyNameError(name) !== null) return;
    setError(null);
    setWaiting(true);
    try {
      await onAdd(name.trim());
      setWaiting(false);
      setDone(true);
    } catch (e) {
      setWaiting(false);
      const message = e instanceof Error ? e.message : typeof e === "string" ? e : String(e);
      if (message === "cancelled") return;
      setError(message);
    }
  };

  const changeName = (value: string) => {
    setName(value);
    if (error !== null) setError(null);
  };

  const saving = state.kind === "loading" && state.phase === "saving";
  const formAction =
    state.kind === "ready" || state.kind === "error"
      ? state.action
      : saving
        ? state.action
        : null;
  const formStatus =
    state.kind === "ready" || state.kind === "error"
      ? state.status
      : saving
        ? state.status
        : null;
  const fieldError = state.kind === "ready" || state.kind === "error" ? state.nameError : null;
  const formWhy = state.kind === "ready" || state.kind === "error" ? state.nameError : null;
  const canSubmit = state.kind === "ready" || state.kind === "error" ? state.canSubmit : true;

  return (
    <Sheet open={open} title={state.titled} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p role="status" className="sr-only">{passkeyAnnouncement(state)}</p>
        {state.kind === "loading" && state.phase === "checking" && (
          <SkeletonRows rows={2} label={state.label} />
        )}
        {state.kind === "offline" && (
          <>
            <Empty icon={CloudOff} title={state.title}
              action={<Button look="secondary" onClick={onClose}>{state.action}</Button>}>
              {state.body}
            </Empty>
            <Button look="primary" disabled wide why={state.why}>
              {state.setup}
              <span className="sr-only">{". "}{state.why}</span>
            </Button>
          </>
        )}
        {state.kind === "empty" && (
          <>
            <Empty icon={KeyRound} title={state.title}
              action={<Button look="secondary" onClick={onClose}>{state.action}</Button>}>
              {state.body}
            </Empty>
            <Button look="primary" disabled wide why={state.why}>
              {state.setup}
              <span className="sr-only">{". "}{state.why}</span>
            </Button>
          </>
        )}
        {formStatus !== null && (
          <p className="text-md text-text-secondary">{formStatus}</p>
        )}
        {state.kind === "error" && (
          <ErrorState
            title={state.title}
            reason={state.reason}
            onRetry={state.nameError === null ? () => { void submit(); } : undefined}
          />
        )}
        {formAction !== null && (
          <>
            <Field
              label={PASSKEY_NAME_LABEL}
              value={name}
              onChange={(e) => changeName(e.target.value)}
              error={fieldError}
              hint={saving ? state.why : undefined}
              disabled={saving}
            />
            <Button
              look="primary"
              onClick={() => { void submit(); }}
              waiting={saving}
              disabled={!canSubmit}
              why={formWhy ?? undefined}
              wide
            >
              {formAction}
              {formWhy && <span className="sr-only">{". "}{formWhy}</span>}
            </Button>
          </>
        )}
        {state.kind === "done" && (
          <Button look="primary" onClick={onClose} wide>{state.action}</Button>
        )}
      </div>
    </Sheet>
  );
}
