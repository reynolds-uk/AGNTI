// The sign-in screen and passkey setup sheet in every state, drawn from the real components with made-up data.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { SignIn } from "../screens/SignIn.tsx";
import { PasskeySetupSheet } from "../passkey-setup.tsx";
import { addPasskey } from "../passkey-api.ts";
import type { PasskeyDeps } from "../passkey-api.ts";
import { PASSKEY_NAME_LABEL } from "../device-words.ts";
import { fetchFromGallery } from "./fake-fetch.ts";
import { setups, states } from "./sign-in-data.ts";
import type { SignInSetup } from "./sign-in-data.ts";

type GalleryEntry = (typeof states)[number];

function setNativeValue(element: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

function controlFor(container: HTMLElement, label: string): HTMLInputElement | null {
  const labels = Array.from(container.querySelectorAll("label"));
  const found = labels.find((item) => item.textContent?.trim() === label);
  if (!found?.htmlFor) return null;
  return container.querySelector<HTMLInputElement>(`[id="${found.htmlFor}"]`);
}

function fill(container: HTMLElement, label: string, value: string): void {
  const input = controlFor(container, label);
  if (input) setNativeValue(input, value);
}

function credentialBytes(...values: number[]): ArrayBuffer {
  return new Uint8Array(values).buffer;
}

/** The browser's passkey prompt, made up so the gallery never asks for a real one. */
function credentialsFor(prompt: SignInSetup["prompt"]): PasskeyDeps["credentials"] {
  return {
    create: async () => {
      if (prompt === "cancel") {
        const error = new Error("the prompt was dismissed");
        error.name = "NotAllowedError";
        throw error;
      }
      return {
        id: "BwgJ",
        type: "public-key",
        response: {
          clientDataJSON: credentialBytes(11, 12, 13, 14),
          attestationObject: credentialBytes(15, 16, 17),
        },
      } as unknown as Credential;
    },
    get: async () => null,
  };
}

/** Stub the browser description and passkey support for the state being shown. */
function stubBrowser(userAgent: string, available: boolean, checking: boolean): () => void {
  const previousAgent = typeof navigator === "undefined"
    ? undefined
    : Object.getOwnPropertyDescriptor(navigator, "userAgent");
  const previousKey = typeof window === "undefined"
    ? undefined
    : Object.getOwnPropertyDescriptor(window, "PublicKeyCredential");
  try {
    if (typeof navigator !== "undefined") {
      Object.defineProperty(navigator, "userAgent", { configurable: true, value: userAgent });
    }
  } catch { /* keep the browser's own description */ }
  try {
    if (typeof window !== "undefined") {
      Object.defineProperty(window, "PublicKeyCredential", {
        configurable: true,
        value: available
          ? {
            isUserVerifyingPlatformAuthenticatorAvailable: () =>
              checking ? new Promise<boolean>(() => {}) : Promise.resolve(true),
          }
          : undefined,
      });
    }
  } catch { /* keep the browser's own support check */ }
  return () => {
    if (typeof navigator !== "undefined") {
      if (previousAgent) Object.defineProperty(navigator, "userAgent", previousAgent);
      else delete (navigator as unknown as Record<string, unknown>).userAgent;
    }
    if (typeof window !== "undefined") {
      if (previousKey) Object.defineProperty(window, "PublicKeyCredential", previousKey);
      else delete (window as unknown as Record<string, unknown>).PublicKeyCredential;
    }
  };
}

/** Drives the real screen or sheet into the state's code, name, prompt or submit. */
function Prepared({ state }: { state: GalleryEntry }) {
  const setup = setups[state.state];
  const ref = useRef<HTMLDivElement>(null);
  const [stubbed, setStubbed] = useState(0);

  useLayoutEffect(() => {
    const restore = stubBrowser(setup.userAgent, setup.available, setup.checking === true);
    setStubbed((n) => n + 1);
    return restore;
  }, [setup.userAgent, setup.available, setup.checking]);

  useEffect(() => {
    if (!stubbed) return;
    const root = ref.current;
    if (!root) return;
    if (setup.component === "sign-in") {
      fill(root, "Sign-in code", setup.code);
      if (!setup.submits) return;
      let second = 0;
      const first = requestAnimationFrame(() => {
        second = requestAnimationFrame(() => {
          root.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
        });
      });
      return () => {
        cancelAnimationFrame(first);
        if (second) cancelAnimationFrame(second);
      };
    }
    if (setup.checking === true || !setup.available) return;
    let frame = 0;
    let tries = 0;
    let filled = false;
    const tick = () => {
      if (!filled) {
        const field = controlFor(root, PASSKEY_NAME_LABEL);
        if (field) {
          setNativeValue(field, setup.name);
          filled = true;
          if (!setup.submits) return;
          frame = requestAnimationFrame(tick);
          return;
        }
      }
      if (filled) {
        const button = Array.from(root.querySelectorAll("button"))
          .find((item) => (item.textContent ?? "").trim().startsWith("Set up "));
        if (button) {
          button.click();
          return;
        }
      }
      if (tries < 120) {
        tries += 1;
        frame = requestAnimationFrame(tick);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [setup, stubbed]);

  const fetchFn = (input: RequestInfo | URL, init?: RequestInit) =>
    fetchFromGallery(state.replies, input, init);

  return (
    <div ref={ref}>
      {setup.component === "sign-in" ? (
        <SignIn onDone={() => {}} />
      ) : (
        <PasskeySetupSheet open onClose={() => {}}
          onAdd={async (name) => {
            await addPasskey(name, {
              fetchFn: fetchFn as typeof fetch,
              credentials: credentialsFor(setup.prompt),
            });
          }} />
      )}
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

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => (
    <>
      <Prepared state={state} />
      <SyncOnline online={setups[state.state]?.online ?? true} />
    </>
  ),
}));
