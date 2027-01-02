import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { CloudOff } from "lucide-react";
import { CopyRow } from "../ais-parts.tsx";
import { api } from "../api.ts";
import { Button, Field, Ring, cx, useOnline } from "../ui.tsx";
import { deviceWords } from "../device-words.ts";
import { passkeysAvailable } from "../passkey.ts";
import { SIGN_IN_HINT_ID, SIGN_IN_TITLE, SIGN_IN_USE_CODE, SIGN_IN_WAYS, passkeyFailure, signInAgain, signInAnnouncement, signInButton, signInButtonDisabled, signInFailure, signInSurface } from "../sign-in-model.ts";
import type { SignInFailure } from "../sign-in-model.ts";

/** What is known before anything is typed: signed in after all, or whether Face ID or Touch ID can sign in here. Null when AGNTI did not answer. */
async function lookFirst(place: (setup: string | null) => void): Promise<"in" | boolean | null> {
  try {
    const { signedIn, passkey, setup } = await api.session();
    place(setup ?? null);
    return signedIn ? "in" : passkey === true && await passkeysAvailable();
  } catch { return null; }
}

export function SignIn({ onDone }: {
  /** How it was done, so that Face ID is offered only to somebody who had to type. */
  onDone: (how: "code" | "passkey") => void;
}) {
  // Null until it is known. The code field is not shown first and then taken away from somebody who is typing.
  const [passkey, setPasskey] = useState<boolean | null>(null);
  const [typing, setTyping] = useState(false);
  const [setup, setSetup] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [passkeyWrong, setPasskeyWrong] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [failure, setFailure] = useState<SignInFailure | null>(null);
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const online = useOnline();
  const state = signInSurface({ online, code, busy, failure });

  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    let live = true;
    const late = setTimeout(() => { if (live) setTyping(true); }, 1500);
    const look = () => {
      void lookFirst((at) => { if (live) setSetup(at); }).then((seen) => {
        clearTimeout(late);
        if (!live) return;
        // Opened before the private network was up: the device is signed in, and is let through once AGNTI answers.
        if (seen === "in") done.current("passkey");
        else setPasskey((known) => seen ?? known ?? false);
      });
    };
    const back = () => { if (!document.hidden) look(); };
    look();
    window.addEventListener("online", look);
    document.addEventListener("visibilitychange", back);
    return () => { live = false; clearTimeout(late); window.removeEventListener("online", look); document.removeEventListener("visibilitychange", back); };
  }, []);

  // Fetched before the press, which an iPhone wants to come right before Face ID.
  useEffect(() => { if (passkey === true) void import("../passkey-api.ts").catch(() => { /* Said when it is pressed. */ }); }, [passkey]);

  const useDevice = async () => {
    if (asking) return;
    setAsking(true);
    setPasskeyWrong(null);
    try {
      const { signInWithPasskey } = await import("../passkey-api.ts");
      await signInWithPasskey();
      onDone("passkey");
    } catch (err) {
      setPasskeyWrong(passkeyFailure(err));
    } finally {
      setAsking(false);
    }
  };

  const focusField = () => {
    formRef.current?.querySelector<HTMLInputElement>("input")?.focus();
  };

  // With a real keyboard the code can be pasted at once, as setup leaves it on the clipboard. On a phone it would cover the page.
  useEffect(() => { if (passkey === false && window.matchMedia("(hover: hover) and (pointer: fine)").matches && document.activeElement === document.body) focusField(); }, [passkey]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (signInButtonDisabled({ code, busy, online })) return;
    setBusy(true);
    setFailure(null);
    try {
      await api.signIn(code.trim());
      onDone("code");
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
  const again = signInAgain(setup);

  return (
    <main className="mx-auto flex min-h-full w-full max-w-form flex-col px-gutter pb-16 pt-8 lg:justify-center lg:pb-16 lg:pt-0">
      <p className="mb-10 flex items-center gap-3 text-lg font-semibold"><img src="/icon.svg" alt="" width={36} height={36} />AGNTI</p>
      <h1 className="statement mb-8">{SIGN_IN_TITLE}</h1>
      {passkey === true && (
        <div className="flex flex-col gap-3">
          <Button wide onClick={() => { void useDevice(); }} waiting={asking} disabled={!online} why={online ? undefined : state.kind === "offline" ? state.why : undefined}>
            Use {deviceWords(navigator.userAgent)}
          </Button>
          <p role="alert" className={passkeyWrong === null ? "sr-only" : "text-md text-danger"}>{passkeyWrong ?? ""}</p>
          {!typing && <Button look="quiet" wide onClick={() => { setTyping(true); requestAnimationFrame(focusField); }}>{SIGN_IN_USE_CODE}</Button>}
        </div>
      )}
      <p role="status" className="sr-only">{signInAnnouncement(state)}</p>
      {(passkey === false || typing) && <form ref={formRef} onSubmit={submit} className={cx("flex flex-col gap-6", passkey === true && "mt-6")} noValidate>
        {state.kind === "offline" && (
          <p className="flex items-start gap-2 rounded-control border border-border bg-surface-selected px-3 py-2 text-md text-text-secondary">
            <CloudOff aria-hidden className="mt-1 size-5 shrink-0" strokeWidth={1.75} />
            <span>{state.title}. {state.body}</span>
          </p>
        )}
        <Field label="Sign-in code" code value={code} onChange={(e) => { setCode(e.target.value); setFailure(null); }}
          autoComplete="one-time-code" autoCapitalize="characters" inputMode="text" enterKeyHint="go" spellCheck={false} error={error} />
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
        <div className="flex flex-col gap-2 border-t border-border pt-4 text-md text-text-secondary">
          <h2 className="text-md font-semibold text-text">Where to find a code</h2>
          {SIGN_IN_WAYS.map((way) => <p key={way}>{way}</p>)}
          <p>{again.words}</p>
          <CopyRow text={again.line} label="The line for Terminal" />
        </div>
      </form>}
    </main>
  );
}
