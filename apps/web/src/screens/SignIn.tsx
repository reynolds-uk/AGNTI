import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { KeyRound } from "lucide-react";
import { api } from "../api.ts";
import { Button, Field } from "../ui.tsx";
import { signInDisabledReason, signInFailure, signInButtonDisabled } from "../sign-in-model.ts";

export function SignIn({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const focusField = () => {
    formRef.current?.querySelector<HTMLInputElement>("input")?.focus();
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim() || busy) return;
    setBusy(true);
    setError(null);
    try { await api.signIn(code.trim()); onDone(); } catch (err) {
      const failure = signInFailure(err);
      if (failure.clearCode) setCode("");
      setError(failure.words);
      focusField();
    } finally { setBusy(false); }
  };

  useEffect(() => {
    if (error) focusField();
  }, [error]);

  const entry = { code, busy };
  const disabled = signInButtonDisabled(entry);
  const why = signInDisabledReason(entry);

  return (
    <main className="mx-auto flex min-h-full w-full max-w-form flex-col px-gutter pt-16 lg:justify-center lg:pt-0">
      <span aria-hidden className="mb-4 flex size-10 items-center justify-center rounded-pill bg-surface-selected text-text-secondary">
        <KeyRound className="size-5" strokeWidth={1.75} />
      </span>
      <h1 className="text-2xl">AGNTI</h1>
      <p className="mt-1 mb-8 text-md text-text-secondary">Type the sign-in code from your data folder.</p>
      <form ref={formRef} onSubmit={submit} className="flex flex-col gap-6" noValidate>
        <Field label="Sign-in code" code value={code} onChange={(e) => { setCode(e.target.value); setError(null); }}
          autoComplete="one-time-code" autoCapitalize="characters" inputMode="text" enterKeyHint="go" spellCheck={false}
          hint={<>It is in the file <span className="font-mono">sign-in-code.txt</span>.</>} error={error} />
        {error && <p role="alert" className="sr-only">{error}</p>}
        <span className="block" title={busy && why ? why : undefined}>
          <Button type="submit" wide waiting={busy} disabled={disabled} why={why ?? undefined}>
            {"Sign in"}
            {why && <span className="sr-only">{". "}{why}</span>}
          </Button>
        </span>
      </form>
    </main>
  );
}
