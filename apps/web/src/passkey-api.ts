// T14-06: the app's calls for Face ID (passkeys).
// Each call asks the server for options, runs the browser's passkey prompt, then posts the result.

import {
  assertionJson,
  createOptions,
  getOptions,
  registrationJson,
} from "./passkey.ts";
import { signedOut } from "./signed-out.ts";
import { recordChanged } from "./record-changed.ts";
import { lostLine, statusReason } from "./went-wrong.ts";

export type PasskeyDeps = {
  fetchFn: typeof fetch;
  credentials: {
    create(options?: CredentialCreationOptions): Promise<Credential | null>;
    get(options?: CredentialRequestOptions): Promise<Credential | null>;
  };
};

async function post<T>(
  fetchFn: typeof fetch,
  url: string,
  body: Record<string, unknown>,
): Promise<T> {
  const response = await fetchFn(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-AGNTI": "1" },
    body: JSON.stringify(body),
  }).catch((cause: unknown) => { throw lostLine(cause); });
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    if (response.status === 401) signedOut();
    const words =
      data !== null &&
      typeof data === "object" &&
      "error" in data &&
      typeof (data as { error: unknown }).error === "string"
        ? (data as { error: string }).error
        : statusReason(response.status);
    throw new Error(words);
  }
  recordChanged();
  return data as T;
}

/** A browser that answers in another shape than it should is no fault of the owner's, and its own words say nothing to them. */
function read<T>(from: () => T, words: string): T {
  try { return from(); } catch { throw new Error(words); }
}

async function prompt<T>(run: () => Promise<T | null>): Promise<T> {
  try {
    const result = await run();
    if (result === null) throw new Error("cancelled");
    return result;
  } catch (err) {
    if (
      err !== null &&
      typeof err === "object" &&
      (err as { name?: unknown }).name === "NotAllowedError"
    ) {
      throw new Error("cancelled");
    }
    if (err instanceof Error) throw err;
    throw new Error(String(err));
  }
}

export async function addPasskey(
  name: string,
  deps: PasskeyDeps = { fetchFn: fetch, credentials: navigator.credentials },
): Promise<string> {
  const options = await post<{
    challenge: string;
    rpId: string;
    userId: string;
    userName: string;
  }>(deps.fetchFn, "/api/passkeys/options", {});
  const credential = await prompt(() =>
    deps.credentials.create(
      createOptions({
        challenge: options.challenge,
        rpId: options.rpId,
        userId: options.userId,
        userName: options.userName,
        rpName: "AGNTI",
      }),
    ),
  );
  const registration = read(() => registrationJson(credential as PublicKeyCredential), "Could not add this Face ID");
  const created = await post<{ credentialId: string }>(
    deps.fetchFn,
    "/api/passkeys",
    {
      name,
      clientDataJSON: registration.clientDataJSON,
      attestationObject: registration.attestationObject,
    },
  );
  return created.credentialId;
}

/** Signs in with a passkey already added, on this device or another of the owner's. A refusal carries its status, as a refused code does. */
export async function signInWithPasskey(
  deps: PasskeyDeps = { fetchFn: fetch, credentials: navigator.credentials },
): Promise<void> {
  const ask = async <T>(path: string, body: Record<string, unknown>): Promise<T> => {
    const res = await deps.fetchFn(path, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "X-AGNTI": "1" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
    const data: unknown = await res.json().catch(() => null);
    if (!res.ok) throw Object.assign(new Error((data as { error?: string } | null)?.error ?? "sign-in failed"), { status: res.status });
    return data as T;
  };
  const options = await ask<{ challenge: string; rpId: string }>("/api/session/passkey-options", {});
  const credential = await prompt(() => deps.credentials.get(getOptions({ ...options, credentialIds: [] })));
  const { id, ...proof } = assertionJson(credential as PublicKeyCredential);
  await ask("/api/session/passkey", { credentialId: id, ...proof });
}

export async function approveWithPasskey(
  approvalId: string,
  answer: "approve" | "decline",
  deps: PasskeyDeps = { fetchFn: fetch, credentials: navigator.credentials },
): Promise<void> {
  const id = encodeURIComponent(approvalId);
  const options = await post<{
    challenge: string;
    rpId: string;
    credentialIds: string[];
  }>(deps.fetchFn, `/api/approvals/${id}/passkey-options`, {});
  const credential = await prompt(() =>
    deps.credentials.get(
      getOptions({
        challenge: options.challenge,
        rpId: options.rpId,
        credentialIds: options.credentialIds,
      }),
    ),
  );
  const assertion = read(() => assertionJson(credential as PublicKeyCredential), "Face ID gave no answer that AGNTI can read");
  await post<unknown>(deps.fetchFn, `/api/approvals/${id}/passkey`, {
    answer,
    credentialId: assertion.id,
    clientDataJSON: assertion.clientDataJSON,
    authenticatorData: assertion.authenticatorData,
    signature: assertion.signature,
  });
}
