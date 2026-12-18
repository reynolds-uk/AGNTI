// T14-08: a small sheet to set up Face ID for approvals.
import { useEffect, useState } from "react";
import { Sheet } from "./overlays.tsx";
import { Button, Field } from "./ui.tsx";
import { passkeysAvailable } from "./passkey.ts";

export function PasskeySetupSheet({ open, onClose, onAdd }: {
  open: boolean;
  onClose: () => void;
  onAdd: (name: string) => Promise<void>;
}) {
  const [available, setAvailable] = useState(true);
  const [name, setName] = useState("This phone");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let live = true;
    passkeysAvailable()
      .then((ok) => { if (live) setAvailable(ok); })
      .catch(() => { if (live) setAvailable(false); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!open) return;
    setName("This phone");
    setFieldError(null);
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
    const trimmed = name.trim();
    if (trimmed.length < 1 || trimmed.length > 40) {
      setFieldError("Enter a name from 1 to 40 characters.");
      return;
    }
    setFieldError(null);
    setError(null);
    setWaiting(true);
    try {
      await onAdd(trimmed);
      setWaiting(false);
      setDone(true);
    } catch (e) {
      setWaiting(false);
      const message = e instanceof Error ? e.message : typeof e === "string" ? e : String(e);
      if (message === "cancelled") return;
      setError(message || "Something went wrong. Try again.");
    }
  };

  return (
    <Sheet open={open} title="Face ID for approvals" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p role="status" className="text-sm text-text-secondary">
          {!available
            ? "This browser can't use Face ID, so approvals here go through without it."
            : done
              ? "Face ID is set up. Approving a spend on this phone will ask for it."
              : "Approving a spend will ask for Face ID on this phone."}
        </p>
        <Field
          label="Name for this phone"
          value={name}
          onChange={(e) => { setName(e.target.value); if (fieldError) setFieldError(null); }}
          error={fieldError}
          disabled={waiting || done}
        />
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <Button
          look="primary"
          onClick={submit}
          waiting={waiting}
          disabled={!available || done}
          why={!available ? "This browser cannot use Face ID." : undefined}
          wide
        >
          {done ? "Done" : "Set up Face ID"}
        </Button>
      </div>
    </Sheet>
  );
}
