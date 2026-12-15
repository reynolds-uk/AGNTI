import { useState } from "react";
import type { FormEvent } from "react";
import { KeyRound } from "lucide-react";
import { api } from "../api.ts";
import { Button, Field } from "../ui.tsx";

export function SignIn({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim() || busy) return;
    setBusy(true);
    setError(null);
    try { await api.signIn(code.trim()); onDone(); } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };

  return (
    <main className="mx-auto flex min-h-full w-full max-w-form flex-col px-gutter pt-16 lg:justify-center lg:pt-0">
      <span aria-hidden className="mb-4 flex size-10 items-center justify-center rounded-pill bg-surface-selected text-text-secondary">
        <KeyRound className="size-5" strokeWidth={1.75} />
      </span>
      <h1 className="text-2xl">AGNTI</h1>
      <p className="mt-1 mb-8 text-md text-text-secondary">Type the sign-in code from your data folder.</p>
      <form onSubmit={submit} className="flex flex-col gap-6" noValidate>
        <Field label="Sign-in code" code value={code} onChange={(e) => { setCode(e.target.value); setError(null); }}
          autoComplete="one-time-code" autoCapitalize="characters" inputMode="text" enterKeyHint="go" spellCheck={false}
          hint={<>It is in the file <span className="font-mono">sign-in-code.txt</span>.</>} error={error} />
        <Button type="submit" wide waiting={busy} disabled={!code.trim()}>Sign in</Button>
      </form>
    </main>
  );
}
