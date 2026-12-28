// The keyboard shortcuts sheet, the "This was wrong" note and the account sheet in every state, drawn from the real components.
// The account sheet is drawn with Account, everything set up and Account, factory not set up; Account, passkey not set up
// and Account, a new version waiting are left out because the account sheet's model has no passkey status or waiting-version state.
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { ShortcutsSheet } from "../shortcuts-sheet.tsx";
import { WrongButton } from "../feedback-button.tsx";
import { AccountSheet } from "../account-sheet.tsx";
import { accountSheetRows } from "../frame-model.ts";
import { factoryEntryLine } from "../factory-model.ts";
import type { Shortcut } from "../keys.ts";
import {
  FEEDBACK_BUTTON_LABEL,
  FEEDBACK_NOTE_LABEL,
  FEEDBACK_SEND_LABEL,
} from "../feedback-model.ts";
import { feedback, longFeedbackNote, states } from "./small-data.ts";

type SmallState = (typeof states)[number];

const SHORTCUTS_KEY = "GET /api/shortcuts";

interface ShortcutsProps {
  online: boolean;
  loading: boolean;
  error: string | null;
  shortcuts: readonly Shortcut[] | null;
}

function shortcutsProps(state: SmallState): ShortcutsProps {
  const reply = state.replies[SHORTCUTS_KEY];
  if (!reply) {
    return { online: true, loading: false, error: "The shortcuts could not be read.", shortcuts: null };
  }
  if ("wait" in reply) {
    return { online: true, loading: true, error: null, shortcuts: null };
  }
  if ("fail" in reply) {
    return { online: false, loading: false, error: null, shortcuts: null };
  }
  if (reply.status >= 400) {
    const body = reply.body as { error?: unknown } | null;
    const reason = body && typeof body.error === "string" && body.error.length > 0
      ? body.error
      : "The shortcuts could not be loaded.";
    return { online: true, loading: false, error: reason, shortcuts: null };
  }
  const body = reply.body as { shortcuts?: Shortcut[] } | null;
  return {
    online: true,
    loading: false,
    error: null,
    shortcuts: body && Array.isArray(body.shortcuts) ? body.shortcuts : [],
  };
}

function isOnline(state: SmallState): boolean {
  return !Object.values(state.replies).some((reply) => "fail" in reply);
}

function setNativeValue(element: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = element instanceof HTMLTextAreaElement
    ? HTMLTextAreaElement.prototype
    : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  setter?.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

function controlFor(
  container: HTMLElement,
  label: string,
): HTMLInputElement | HTMLTextAreaElement | null {
  const labels = Array.from(container.querySelectorAll("label"));
  const found = labels.find((item) => item.textContent?.trim() === label);
  const id = found?.htmlFor;
  if (!id) return null;
  return container.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[id="${id}"]`);
}

/** Opens the real note, types its made-up draft and sends it where the state is sending, sent or refused. */
function DriveFeedback({ state }: { state: SmallState }) {
  const ref = useRef<HTMLDivElement>(null);
  const send = state.state === "Sending" || state.state === "Sent" || state.state === "Refused";
  const open = state.state !== "Offline" && state.state !== "Closed";
  const typeNote = state.state !== "Empty" && state.state !== "Closed";
  const draft = state.state === "Long note" ? longFeedbackNote : feedback.note;

  useEffect(() => {
    if (!open) return;
    const container = ref.current;
    if (!container) return;
    let frame = 0;
    let tries = 0;
    let stage = 0;
    let cancelled = false;
    const tick = () => {
      if (cancelled) return;
      tries += 1;
      if (stage === 0) {
        const button = Array.from(container.querySelectorAll("button"))
          .find((item) => (item.textContent ?? "").trim() === FEEDBACK_BUTTON_LABEL);
        if (button) {
          button.click();
          stage = 1;
        }
      } else if (stage === 1) {
        const field = controlFor(container, FEEDBACK_NOTE_LABEL);
        if (field) {
          if (typeNote) setNativeValue(field, draft);
          stage = send ? 2 : 3;
        }
      } else if (stage === 2) {
        const button = Array.from(container.querySelectorAll("button"))
          .find((item) => (item.textContent ?? "").trim() === FEEDBACK_SEND_LABEL);
        if (button) {
          button.click();
          stage = 3;
          return;
        }
      } else {
        return;
      }
      if (tries < 300) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [open, send, typeNote, draft]);

  return (
    <div ref={ref}>
      <WrongButton kind={feedback.kind} about={feedback.about} />
    </div>
  );
}

/** Keep the browser's online flag in step with the state being shown. */
function SyncOnline({ online }: { online: boolean }) {
  useEffect(() => {
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  }, [online]);
  return null;
}

function aboutFor(state: SmallState): { about: unknown; aboutSkeleton: boolean } {
  const reply = state.replies["GET /api/about"];
  if (!reply) return { about: null, aboutSkeleton: false };
  if ("wait" in reply) return { about: null, aboutSkeleton: true };
  if ("fail" in reply || reply.status >= 400) return { about: null, aboutSkeleton: false };
  return { about: reply.body, aboutSkeleton: false };
}

function AccountPreview({ state }: { state: SmallState }) {
  const account = state.account ?? {};
  const { about, aboutSkeleton } = aboutFor(state);
  const factoryReply = account.factory ?? null;
  const rows = accountSheetRows({ desk: account.desk === true, install: account.install === true });
  return (
    <AccountSheet
      title="Account"
      open={account.open === true}
      onClose={() => {}}
      rows={rows}
      row={account.row ?? null}
      onRow={() => {}}
      onCloseRow={() => {}}
      about={about}
      aboutSkeleton={aboutSkeleton}
      theme={account.theme ?? "light"}
      onTheme={() => {}}
      factory={{
        error: null,
        line: factoryEntryLine(factoryReply),
        skeleton: false,
        onRetry: () => {},
        onOpen: () => {},
      }}
      device={{
        userAgent: "",
        onPasskeySetup: () => {},
        onSignOut: () => {},
        signOutDisabled: false,
        signOutWhy: null,
      }}
    />
  );
}

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => {
    if (state.surface === "Account") {
      return <AccountPreview state={state} />;
    }
    if (state.surface === "Shortcuts") {
      const props = shortcutsProps(state);
      return (
        <ShortcutsSheet
          open
          onClose={() => {}}
          online={props.online}
          loading={props.loading}
          error={props.error}
          shortcuts={props.shortcuts}
        />
      );
    }
    return (
      <>
        <DriveFeedback state={state} />
        <SyncOnline online={isOnline(state)} />
      </>
    );
  },
}));
