import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { CloudOff, KeyRound } from "lucide-react";
import { api } from "../api.ts";
import { Field, Ring, cx, useOnline } from "../ui.tsx";
import { SIGN_IN_HINT_ID, signInAnnouncement, signInButton, signInButtonDisabled, signInFailure, signInSurface } from "../sign-in-model.ts";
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
  const waiting = state.kind === "loading";
  const button = signInButton(state);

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
        <div className="flex flex-col gap-2">
          <button
            type="submit"
            aria-busy={waiting || undefined}
            aria-disabled={button.disabled ? true : undefined}
            aria-describedby={button.describedBy}
            onClick={button.disabled ? (e) => e.preventDefault() : undefined}
            className={cx(
              "btn relative inline-flex w-full shrink-0 items-center justify-center gap-2 whitespace-nowrap",
              "h-tap rounded-control px-4 text-md font-medium transition-colors duration-fast ease-out",
              "lg:h-9 lg:px-3 lg:text-sm lg:font-medium",
              "bg-action text-action-text enabled:hover:bg-action-hover enabled:active:bg-action-pressed disabled:bg-surface-selected",
              "disabled:cursor-not-allowed disabled:text-text-disabled aria-disabled:cursor-not-allowed aria-disabled:text-text-disabled",
              waiting && "cursor-progress overflow-hidden",
            )}>
            {waiting ? <Ring /> : null}
            <span className={waiting ? "min-w-0 truncate" : undefined}>{button.label}</span>
          </button>
          {button.hint && <p id={SIGN_IN_HINT_ID} className="text-md text-text-secondary">{button.hint}</p>}
        </div>
      </form>
    </main>
  );
}
