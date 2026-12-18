// The quiet "This was wrong" button and its optional note.

import { useState } from "react";
import { Button, Field } from "./ui.tsx";
import { sendFeedback } from "./feedback-api.ts";
import { checkFeedback } from "./feedback-model.ts";

export function WrongButton({ kind, about }: { kind: "answer" | "job" | "screen"; about: string }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    const checked = checkFeedback({ kind, about, note });
    if (!checked.ok) {
      setError(checked.error);
      return;
    }
    setError(null);
    setWaiting(true);
    try {
      await sendFeedback(checked.body);
      setSent(true);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send that.");
    } finally {
      setWaiting(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div>
        <Button look="quiet" disabled={sent} waiting={waiting} onClick={() => setOpen(true)}>
          This was wrong
        </Button>
      </div>
      {sent && <p role="status" className="text-sm text-text-secondary">Thanks. It is kept in your record.</p>}
      {open && !sent && (
        <div className="flex flex-col gap-3">
          <Field
            label="What was wrong? (optional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <div className="flex items-center gap-2">
            {error ? (
              <Button look="secondary" waiting={waiting} onClick={send}>Try again</Button>
            ) : (
              <Button look="secondary" waiting={waiting} onClick={send}>Send</Button>
            )}
            <Button look="quiet" disabled={waiting} onClick={() => { setOpen(false); setNote(""); setError(null); }}>Cancel</Button>
          </div>
        </div>
      )}
    </div>
  );
}
