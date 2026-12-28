// T48-05: the "Copy diagnostics" button on the System screen.
import { useEffect, useRef, useState } from "react";
import { Copy } from "lucide-react";
import { signedOut } from "./signed-out.ts";
import { Button, useOnline } from "./ui.tsx";
import {
  DIAGNOSTICS_BUSY_WHY,
  DIAGNOSTICS_COPY_LABEL,
  DIAGNOSTICS_OFFLINE_WHY,
  DIAGNOSTICS_REFUSED,
  DIAGNOSTICS_SIGNED_OUT,
} from "./diagnostics-model.ts";
import { useCopyButton } from "./copy.ts";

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
  const { label, announcement, copy } = useCopyButton(DIAGNOSTICS_COPY_LABEL);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const start = async () => {
    if (busy || !online) return;
    setBusy(true);
    let text = "";
    try {
      text = await readDiagnostics();
    } catch {
      text = "";
    }
    if (!mounted.current) return;
    setBusy(false);
    await copy(text);
  };

  const waiting = online && busy;
  const disabled = !online || busy;
  const why = !online ? DIAGNOSTICS_OFFLINE_WHY : busy ? DIAGNOSTICS_BUSY_WHY : undefined;
  const buttonLabel = disabled ? DIAGNOSTICS_COPY_LABEL : label;
  const liveWords = disabled ? "" : announcement;

  return (
    <>
      <Button
        look="quiet"
        icon={Copy}
        waiting={waiting}
        disabled={disabled}
        why={why}
        onClick={() => { void start(); }}
      >
        {buttonLabel}
      </Button>
      <p role="status" className="sr-only">{liveWords}</p>
    </>
  );
}
