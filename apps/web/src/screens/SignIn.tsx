import { useState } from "react";
import type { FormEvent } from "react";
import { api } from "../api.ts";
import { Button, fieldClass } from "../ui.tsx";

export function SignIn({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try { await api.signIn(code); onDone(); } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };

  return (
    <main className="mx-auto flex min-h-full max-w-sm flex-col justify-center px-gutter">
      <h1 className="text-page-title mb-2">AGNTI</h1>
      <p className="mb-6 text-text-secondary">Type the sign-in code from your AGNTI data folder.</p>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <label className="text-meta text-text-secondary" htmlFor="code">Sign-in code</label>
        <input id="code" className={fieldClass} value={code} onChange={(e) => setCode(e.target.value)}
          autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} />
        {error && <p role="alert" className="text-meta rounded-control bg-danger-bg px-3 py-2 text-danger">{error}</p>}
        <Button type="submit" disabled={busy || !code.trim()}>Sign in</Button>
      </form>
    </main>
  );
}
