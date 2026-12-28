import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { CloudOff, KeyRound } from "lucide-react";
import { api } from "../api.ts";
import { Button, Field, useOnline } from "../ui.tsx";
import { signInAnnouncement, signInButtonDisabled, signInFailure, signInSurface } from "../sign-in-model.ts";
import type { SignInFailure } from "../sign-in-model.ts";

export function SignIn({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState("");
  const [failure, setFailure] = useState<SignInFailure | null>(null);
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const online = useOnline();
  const state = signInSurface({ online, code, busy, failure });

  const focusField = () => {
    formRef.current?.querySelector<HTMLInputElement>("input")?.focus();
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (signInButtonDisabled({ code, busy, online })) return;
    setBusy(true);
    setFailure(null);
    try {
      await api.signIn(code.trim());
      onDone();
    } catch (err) {
      const next = signInFailure(err);
      if (next.clearCode) setCode("");
      setFailure(next);
      focusField();
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (state.kind === "error") focusField();
  }, [state.kind]);

  const error = state.kind === "error" ? state.failure.words : null;
  const why = state.kind === "ready" ? null : state.why;
  const waiting = state.kind === "loading";

  return (
    <main className="mx-auto flex min-h-full w-full max-w-form flex-col px-gutter pb-16 pt-16 lg:justify-center lg:pb-0 lg:pt-0">
      <span aria-hidden className="mb-4 flex size-10 items-center justify-center rounded-pill bg-surface-selected text-text-secondary">
        <KeyRound className="size-5" strokeWidth={1.75} />
      </span>
      <h1 className="text-2xl">AGNTI</h1>
      <p className="mt-1 mb-8 text-md text-text-secondary">Type the sign-in code from your data folder.</p>
      <p role="status" className="sr-only">{signInAnnouncement(state)}</p>
      <form ref={formRef} onSubmit={submit} className="flex flex-col gap-6" noValidate>
        {state.kind === "offline" && (
          <p className="flex items-start gap-2 rounded-control border border-border bg-surface-selected px-3 py-2 text-md text-text-secondary">
            <CloudOff aria-hidden className="mt-1 size-5 shrink-0" strokeWidth={1.75} />
            <span>{state.title}. {state.body}</span>
          </p>
        )}
        <Field label="Sign-in code" code value={code} onChange={(e) => { setCode(e.target.value); setFailure(null); }}
          autoComplete="one-time-code" autoCapitalize="characters" inputMode="text" enterKeyHint="go" spellCheck={false}
          hint={<>It is in the file <span className="font-mono">sign-in-code.txt</span>.</>} error={error} />
        {error && <p role="alert" className="sr-only">{error}</p>}
        <span className="block" title={waiting && why ? why : undefined}>
          <Button type="submit" wide waiting={waiting} disabled={why !== null} why={why ?? undefined}>
            {"Sign in"}
            {why && <span className="sr-only">{". "}{why}</span>}
          </Button>
        </span>
      </form>
    </main>
  );
}
