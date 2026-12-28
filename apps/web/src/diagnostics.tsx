// T48-05: the "Copy diagnostics" button on the System screen.
import { useEffect, useRef, useState } from "react";
import { Copy } from "lucide-react";
import { signedOut } from "./signed-out.ts";
import { Button, useOnline } from "./ui.tsx";
import {
  DIAGNOSTICS_REFUSED,
  DIAGNOSTICS_SIGNED_OUT,
  DIAGNOSTICS_WORDS_MS,
  diagnosticsStateAfterCopy,
  diagnosticsStateAfterWait,
  diagnosticsSurface,
} from "./diagnostics-model.ts";
import type { DiagnosticsState } from "./diagnostics-model.ts";

async function readDiagnostics(fetchFn: typeof fetch = fetch): Promise<string> {
  const res = await fetchFn("/api/system/diagnostics", {
    method: "GET",
    credentials: "same-origin",
  });
  if (res.status === 401) {
    signedOut();
    throw new Error(DIAGNOSTICS_SIGNED_OUT);
  }
  if (!res.ok) throw new Error(DIAGNOSTICS_REFUSED);
  const text = await res.text();
  if (text.trim() === "") throw new Error(DIAGNOSTICS_REFUSED);
  return text;
}

export function Diagnostics() {
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<DiagnosticsState>("idle");
  const timer = useRef<number | undefined>(undefined);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current !== undefined) window.clearTimeout(timer.current);
    };
  }, []);

  const copy = async () => {
    if (busy || !online) return;
    if (timer.current !== undefined) {
      window.clearTimeout(timer.current);
      timer.current = undefined;
    }
    setBusy(true);
    try {
      const text = await readDiagnostics();
      if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
        throw new Error(DIAGNOSTICS_REFUSED);
      }
      await navigator.clipboard.writeText(text);
      if (!mounted.current) return;
      setState(diagnosticsStateAfterCopy(true));
    } catch {
      if (!mounted.current) return;
      setState(diagnosticsStateAfterCopy(false));
    } finally {
      if (mounted.current) {
        setBusy(false);
        timer.current = window.setTimeout(() => {
          timer.current = undefined;
          setState((current) => diagnosticsStateAfterWait(current, DIAGNOSTICS_WORDS_MS));
        }, DIAGNOSTICS_WORDS_MS);
      }
    }
  };

  const surface = diagnosticsSurface({ online, busy, state });
  return (
    <>
      <Button
        look="quiet"
        icon={Copy}
        waiting={surface.waiting}
        disabled={surface.disabled}
        why={surface.why ?? undefined}
        onClick={() => { void copy(); }}
      >
        {surface.buttonLabel}
      </Button>
      <p role="status" className="sr-only">{surface.announcement}</p>
    </>
  );
}
