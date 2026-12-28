// T49-04: the quiet row in the Account sheet that puts AGNTI on the home screen.
import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Sheet } from "./overlays.tsx";
import { Button, ListRow } from "./ui.tsx";
import {
  INSTALL_ROW_TITLE,
  INSTALL_WHY_SENTENCE,
  installOutcome,
} from "./install-model.ts";
import type { InstallState } from "./install-model.ts";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice?: Promise<{ outcome: string; platform: string }>;
}

export interface InstallHintControl {
  state: InstallState;
  open: boolean;
  openSheet: () => void;
  closeSheet: () => void;
  installNow: () => void;
}

function browserIsStandalone(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  if (nav.standalone === true) return true;
  return typeof window.matchMedia === "function"
    && window.matchMedia("(display-mode: standalone)").matches;
}

/** Watches for the browser's install offer without ever opening a prompt on its own. */
export function useInstallHint(): InstallHintControl {
  const [installed, setInstalled] = useState(browserIsStandalone);
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [open, setOpen] = useState(false);
  const userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent;

  useEffect(() => {
    const onPrompt = (event: Event) => {
      // Keep the browser's own banner away; the row in Account is the only way in.
      event.preventDefault();
      setPrompt(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setInstalled(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const state = installOutcome({
    standalone: installed,
    userAgent,
    promptOffered: prompt !== null,
  });

  useEffect(() => {
    if (state.kind === "installed" || state.kind === "desk") setOpen(false);
  }, [state.kind]);

  const installNow = () => {
    const current = prompt;
    if (!current) return;
    setPrompt(null);
    let started: Promise<void>;
    try {
      started = current.prompt();
    } catch {
      return;
    }
    started
      .then(() => current.userChoice ?? null)
      .then((choice) => {
        if (choice?.outcome === "accepted") setInstalled(true);
      })
      .catch(() => undefined);
  };

  return {
    state,
    open,
    openSheet: () => setOpen(true),
    closeSheet: () => setOpen(false),
    installNow,
  };
}

/** One quiet row in the Account sheet; nothing shows on a desk or when already installed. */
export function InstallHint({ control, onOpen }: {
  control: InstallHintControl;
  onOpen?: () => void;
}) {
  const { state } = control;
  if (!state.visible) return null;
  return (
    <ListRow
      title={INSTALL_ROW_TITLE}
      onClick={onOpen ?? control.openSheet}
      trailing={<ChevronRight aria-hidden className="size-4 text-text-tertiary" strokeWidth={1.75} />}
    />
  );
}

/** The steps for this device, opened only when the owner taps the row. */
export function InstallHintSheet({ control }: { control: InstallHintControl }) {
  const { state } = control;
  if (!state.visible) return null;
  return (
    <Sheet open={control.open} title={INSTALL_ROW_TITLE} onClose={control.closeSheet}>
      <div className="flex flex-col gap-4">
        <p className="break-words text-md text-text-secondary">{INSTALL_WHY_SENTENCE}</p>
        {state.kind === "one-tap" && (
          <Button look="primary" onClick={control.installNow} wide>{state.action}</Button>
        )}
        {(state.kind === "ios-steps" || state.kind === "android-steps") && (
          <ol className="flex list-decimal flex-col gap-3 pl-5 text-md text-text">
            {state.steps.map((step, index) => <li key={index} className="break-words">{step}</li>)}
          </ol>
        )}
      </div>
      {control.open && <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />}
    </Sheet>
  );
}
