import test from "node:test";
import assert from "node:assert/strict";
import { dayMonth, shortDay } from "../src/dates.ts";
import { setups, states } from "../src/gallery/sign-in-data.ts";
import { fetchFromGallery } from "../src/gallery/fake-fetch.ts";
import { api } from "../src/api.ts";
import { addPasskey } from "../src/passkey-api.ts";
import type { PasskeyDeps } from "../src/passkey-api.ts";
import { PASSKEY_CHECKING_LABEL, PASSKEY_NAME_ERROR, deviceWords, passkeySurface } from "../src/device-words.ts";
import type { PasskeySurfaceState } from "../src/device-words.ts";
import {
  OTHER_LINE,
  SIGN_IN_EMPTY_WHY,
  SIGN_IN_LOADING_LABEL,
  SIGN_IN_OFFLINE_BODY,
  SIGN_IN_OFFLINE_TITLE,
  SIGN_IN_OFFLINE_WHY,
  TOO_MANY_LINE,
  UNREACHABLE_LINE,
  WRONG_CODE_LINE,
  signInFailure,
  signInSurface,
} from "../src/sign-in-model.ts";
import type { SignInFailure, SignInSurfaceState } from "../src/sign-in-model.ts";

type GalleryState = (typeof states)[number];
type Replies = GalleryState["replies"];
type Reply = Replies[string];

const REQUIRED = [
  "No code yet",
  "Ready",
  "Signing in",
  "The code expired",
  "The server refused",
  "Can't reach AGNTI",
  "Too many tries",
  "Passkey setup offered",
  "A name that is too long",
  "Checking this browser",
  "Waiting for Face ID",
  "Cancelled by the person",
  "This device has no passkey support",
  "Couldn't set up Face ID",
  "Passkey setup done",
  "Offline",
];

interface Expected {
  signIn?: SignInSurfaceState["kind"];
  passkey?: PasskeySurfaceState["kind"];
  phase?: "checking" | "saving";
  failure?: SignInFailure["kind"];
}

const EXPECTED: Record<string, Expected> = {
  "No code yet": { signIn: "empty" },
  "Face ID signs in": { signIn: "empty" },
  Ready: { signIn: "ready" },
  "Signing in": { signIn: "loading" },
  "The code expired": { signIn: "error", failure: "wrong-code" },
  "The server refused": { signIn: "error", failure: "other" },
  "Can't reach AGNTI": { signIn: "error", failure: "unreachable" },
  "Too many tries": { signIn: "error", failure: "too-many" },
  "Passkey setup offered": { passkey: "ready" },
  "A name that is too long": { passkey: "ready" },
  "Checking this browser": { passkey: "loading", phase: "checking" },
  "Waiting for Face ID": { passkey: "loading", phase: "saving" },
  "Cancelled by the person": { passkey: "ready" },
  "This device has no passkey support": { passkey: "empty" },
  "Couldn't set up Face ID": { passkey: "error" },
  "Passkey setup done": { passkey: "done" },
  Offline: { signIn: "offline", passkey: "offline" },
};

const EXPECTED_REPLIES: Record<string, string[]> = {
  "No code yet": [],
  "Face ID signs in": ["GET /api/session"],
  Ready: ["POST /api/session"],
  "Signing in": ["POST /api/session"],
  "The code expired": ["POST /api/session"],
  "The server refused": ["POST /api/session"],
  "Can't reach AGNTI": ["POST /api/session"],
  "Too many tries": ["POST /api/session"],
  "Passkey setup offered": ["POST /api/passkeys/options", "POST /api/passkeys"],
  "A name that is too long": [],
  "Checking this browser": [],
  "Waiting for Face ID": ["POST /api/passkeys/options", "POST /api/passkeys"],
  "Cancelled by the person": ["POST /api/passkeys/options"],
  "This device has no passkey support": ["POST /api/session"],
  "Couldn't set up Face ID": ["POST /api/passkeys/options", "POST /api/passkeys"],
  "Passkey setup done": ["POST /api/passkeys/options", "POST /api/passkeys"],
  Offline: ["POST /api/session", "POST /api/passkeys/options", "POST /api/passkeys"],
};

const OPTIONS_FIELDS = ["challenge", "rpId", "userId", "userName"];
const SAVED_FIELDS = ["credentialId"];

function stateNamed(name: string): GalleryState {
  const found = states.find((item) => item.state === name);
  if (!found) throw new Error(`missing sign-in gallery state: ${name}`);
  return found;
}

function setupFor(name: string): (typeof setups)[string] {
  const found = setups[name];
  if (!found) throw new Error(`missing sign-in gallery setup: ${name}`);
  return found;
}

function standIn(replies: Replies): (url: RequestInfo | URL, init?: RequestInit) => Promise<Response> {
  return (url, init) => fetchFromGallery(replies, url, init);
}

function bodyOf(reply: Reply): unknown {
  if ("wait" in reply || "fail" in reply) throw new Error("expected a status reply");
  return reply.body;
}

function exactKeys(value: unknown, expected: string[], label: string): void {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value), label);
  assert.deepEqual(
    Object.keys(value as Record<string, unknown>).sort(),
    [...expected].sort(),
    label,
  );
}

async function outcome(promise: Promise<unknown>): Promise<string> {
  return Promise.race([
    promise.then(() => "settled", () => "rejected"),
    Promise.resolve("pending"),
  ]);
}

function credentialsFor(prompt: "ok" | "cancel"): {
  credentials: PasskeyDeps["credentials"];
  calls: () => number;
} {
  let made = 0;
  return {
    calls: () => made,
    credentials: {
      create: async () => {
        made += 1;
        if (prompt === "cancel") {
          const error = new Error("the prompt was dismissed");
          error.name = "NotAllowedError";
          throw error;
        }
        return {
          id: "BwgJ",
          type: "public-key",
          response: {
            clientDataJSON: new Uint8Array([11, 12, 13, 14]).buffer,
            attestationObject: new Uint8Array([15, 16, 17]).buffer,
          },
        } as unknown as Credential;
      },
      get: async () => null,
    },
  };
}

async function readSession(replies: Replies, code: string): Promise<{
  value: { signedIn: boolean } | null;
  error: unknown;
  calls: number;
}> {
  let calls = 0;
  const original = globalThis.fetch;
  globalThis.fetch = ((url: RequestInfo | URL, init?: RequestInit) => {
    calls += 1;
    return standIn(replies)(url, init);
  }) as typeof fetch;
  try {
    const value = await api.signIn(code);
    return { value, error: null, calls };
  } catch (error) {
    return { value: null, error, calls };
  } finally {
    globalThis.fetch = original;
  }
}

interface Driven {
  signIn: SignInSurfaceState | null;
  passkey: PasskeySurfaceState | null;
  failure: SignInFailure | null;
  passkeyFailure: string | null;
  credentialId: string | null;
  promptOutcome: string;
  calls: string[];
}

/** Feeds one state's replies through the API readers and then through both models. */
async function drive(state: GalleryState): Promise<Driven> {
  const setup = setupFor(state.state);
  const calls: string[] = [];
  const fetchFn = (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push(`${String(init?.method ?? "GET")} ${String(url)}`);
    return standIn(state.replies)(url, init);
  };
  const driven: Driven = {
    signIn: null,
    passkey: null,
    failure: null,
    passkeyFailure: null,
    credentialId: null,
    promptOutcome: "none",
    calls,
  };

  if (setup.component === "sign-in") {
    let code = setup.code;
    let busy = false;
    if (setup.submits) {
      const reply = state.replies["POST /api/session"];
      if (reply && "wait" in reply) {
        busy = true;
        driven.promptOutcome = await outcome(api.signIn(code));
      } else {
        const read = await readSession(state.replies, code);
        if (read.error !== null) {
          driven.failure = signInFailure(read.error);
          if (driven.failure.clearCode) code = "";
          driven.promptOutcome = "rejected";
        } else {
          driven.promptOutcome = "signed-in";
        }
      }
    } else if (setup.code.trim() !== "" && state.state !== "Offline") {
      const read = await readSession(state.replies, code);
      assert.equal(read.error, null, state.state);
      driven.promptOutcome = "signed-in";
    }
    driven.signIn = signInSurface({
      online: setup.online,
      code,
      busy,
      failure: driven.failure,
    });
    if (state.state === "Offline") {
      driven.passkey = passkeySurface({
        online: false,
        checking: false,
        available: setup.available,
        name: setup.name,
        saving: false,
        failure: null,
        done: false,
        userAgent: setup.userAgent,
      });
    }
    return driven;
  }

  if (state.state === "This device has no passkey support") {
    driven.promptOutcome = "unsupported";
    const original = globalThis.fetch;
    globalThis.fetch = fetchFn as typeof fetch;
    try {
      assert.deepEqual(await api.signIn(setup.code), { signedIn: true }, state.state);
    } finally {
      globalThis.fetch = original;
    }
    driven.signIn = signInSurface({
      online: setup.online,
      code: setup.code,
      busy: false,
      failure: null,
    });
    driven.passkey = passkeySurface({
      online: setup.online,
      checking: false,
      available: false,
      name: setup.name,
      saving: false,
      failure: null,
      done: false,
      userAgent: setup.userAgent,
    });
    return driven;
  }

  let saving = false;
  let passkeyFailure: string | null = null;
  let done = false;
  if (setup.submits) {
    const reply = state.replies["POST /api/passkeys"];
    const fake = credentialsFor(setup.prompt);
    const promise = addPasskey(setup.name, {
      fetchFn: fetchFn as typeof fetch,
      credentials: fake.credentials,
    });
    if (reply && "wait" in reply) {
      saving = true;
      driven.promptOutcome = await outcome(promise);
    } else {
      try {
        driven.credentialId = await promise;
        driven.promptOutcome = "saved";
        if (setup.done) done = true;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (message !== "cancelled") passkeyFailure = message;
        driven.promptOutcome = message === "cancelled" ? "cancelled" : "rejected";
      }
    }
  }
  driven.passkeyFailure = passkeyFailure;
  driven.passkey = passkeySurface({
    online: setup.online,
    checking: setup.checking === true,
    available: setup.available,
    name: setup.name,
    saving,
    failure: passkeyFailure,
    done,
    userAgent: setup.userAgent,
  });
  return driven;
}

test("the sign-in and passkey setup gallery lists the named states with plain notes and reply keys", () => {
  assert.equal(states.length >= REQUIRED.length, true);
  assert.equal(states.every((item) => item.surface === "Sign-in and passkey setup"), true);
  const names = states.map((item) => item.state);
  for (const required of REQUIRED) assert.ok(names.includes(required), required);
  assert.equal(new Set(names).size, names.length);
  for (const state of states) {
    assert.ok(typeof state.note === "string" && state.note.length > 0, state.state);
    assert.match(state.note ?? "", /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
    const keys = Object.keys(state.replies);
    assert.deepEqual(keys.sort(), [...(EXPECTED_REPLIES[state.state] ?? [])].sort(), state.state);
    for (const key of keys) {
      assert.match(key, /^(?:GET \/api\/session|POST \/api\/(session|passkeys(?:\/options)?))$/, `${state.state}: ${key}`);
    }
    const setup = setupFor(state.state);
    assert.ok(setup.component === "sign-in" || setup.component === "passkey", state.state);
    if (state.state === "No code yet" || state.state === "Face ID signs in") {
      assert.equal(setup.code, "", state.state);
    } else {
      assert.match(setup.code, /^[A-Z0-9]{5}(?:-[A-Z0-9]{5}){3}$/, state.state);
    }
    assert.ok(typeof setup.name === "string" && setup.name.length > 0, state.state);
    if (state.state === "A name that is too long") {
      assert.ok(setup.name.length > 40, state.state);
    } else {
      assert.ok(setup.name.length <= 40, state.state);
    }
  }
});

test("every reply holds only the fields its reader knows and the fields it needs", () => {
  for (const state of states) {
    for (const [key, reply] of Object.entries(state.replies)) {
      const label = `${state.state}: ${key}`;
      if ("wait" in reply) {
        exactKeys(reply, ["wait"], label);
        assert.equal(reply.wait, true, label);
        continue;
      }
      if ("fail" in reply) {
        exactKeys(reply, ["fail"], label);
        assert.equal(reply.fail, true, label);
        continue;
      }
      assert.equal(typeof reply.status, "number", label);
      if (reply.status >= 400) {
        exactKeys(reply.body, ["error"], label);
        const reason = (reply.body as { error: unknown }).error;
        assert.equal(typeof reason, "string", label);
        assert.ok(typeof reason === "string" && reason.length > 0, label);
        assert.doesNotMatch(String(reason), /!/, label);
        continue;
      }
      if (key === "GET /api/session") {
        assert.deepEqual(reply.body, { signedIn: false, passkey: true }, label);
      } else if (key === "POST /api/session") {
        assert.equal(reply.status, 200, label);
        exactKeys(reply.body, ["signedIn"], label);
        assert.equal((reply.body as { signedIn: unknown }).signedIn, true, label);
      } else if (key === "POST /api/passkeys/options") {
        assert.equal(reply.status, 200, label);
        exactKeys(reply.body, OPTIONS_FIELDS, label);
        const body = reply.body as Record<string, unknown>;
        for (const field of ["challenge", "userId"] as const) {
          const value = body[field];
          assert.equal(typeof value, "string", `${label} ${field}`);
          assert.match(String(value), /^[A-Za-z0-9_-]+={0,2}$/, `${label} ${field}`);
        }
        assert.match(String(body.rpId), /^[a-z0-9.-]+$/, label);
        assert.equal(typeof body.userName, "string", label);
        assert.ok(typeof body.userName === "string" && body.userName.length > 0, label);
      } else if (key === "POST /api/passkeys") {
        assert.equal(reply.status, 200, label);
        exactKeys(reply.body, SAVED_FIELDS, label);
        const id = (reply.body as { credentialId: unknown }).credentialId;
        assert.equal(typeof id, "string", label);
        assert.ok(typeof id === "string" && id.length > 0, label);
      } else {
        assert.fail(`unexpected reply key: ${key}`);
      }
    }
  }
});

test("the ready reply passes through the session reader to the ready state", async () => {
  const state = stateNamed("Ready");
  const setup = setupFor(state.state);
  const read = await readSession(state.replies, setup.code);
  assert.equal(read.error, null);
  assert.deepEqual(read.value, { signedIn: true });
  assert.equal(read.calls, 1);

  const driven = await drive(state);
  assert.equal(driven.failure, null);
  assert.equal(driven.signIn?.kind, "ready");
  assert.equal(driven.promptOutcome, "signed-in");
});

test("the signing in reply leaves the reader waiting and the sign-in model loading", async () => {
  const state = stateNamed("Signing in");
  const reply = state.replies["POST /api/session"];
  assert.equal("wait" in reply, true);
  assert.equal(await outcome(fetchFromGallery(state.replies, "/api/session", { method: "POST" })), "pending");

  const driven = await drive(state);
  assert.equal(driven.signIn?.kind, "loading");
  if (driven.signIn?.kind !== "loading") throw new Error("expected loading");
  assert.equal(driven.signIn.label, SIGN_IN_LOADING_LABEL);
  assert.equal(driven.promptOutcome, "pending");
});

test("the code expired reply clears the field and reaches the wrong-code error state", async () => {
  const state = stateNamed("The code expired");
  const setup = setupFor(state.state);
  const read = await readSession(state.replies, setup.code);
  assert.ok(read.error !== null && typeof read.error === "object" && "status" in read.error);
  const failure = signInFailure(read.error);
  assert.deepEqual(failure, { kind: "wrong-code", words: WRONG_CODE_LINE, clearCode: true });

  const driven = await drive(state);
  assert.equal(driven.signIn?.kind, "error");
  if (driven.signIn?.kind !== "error") throw new Error("expected error");
  assert.equal(driven.signIn.failure.words, WRONG_CODE_LINE);
  assert.equal(driven.failure?.clearCode, true);
  assert.match(state.note ?? "", new RegExp(shortDay(
    new Date("2026-12-19T09:15:00.000Z"),
    new Date("2026-12-20T09:15:00.000Z"),
  )));
});

test("the server refused and too many tries replies reach the error state with plain words", async () => {
  const refusedState = stateNamed("The server refused");
  const refusedReply = refusedState.replies["POST /api/session"];
  assert.ok("status" in refusedReply && refusedReply.status === 403);
  const refusedDriven = await drive(refusedState);
  assert.equal(refusedDriven.signIn?.kind, "error");
  if (refusedDriven.signIn?.kind !== "error") throw new Error("expected error");
  assert.equal(refusedDriven.failure?.kind, "other");
  assert.equal(refusedDriven.signIn.failure.words, OTHER_LINE);

  const limitedState = stateNamed("Too many tries");
  const limitedReply = limitedState.replies["POST /api/session"];
  assert.ok("status" in limitedReply && limitedReply.status === 429);
  const limitedDriven = await drive(limitedState);
  assert.equal(limitedDriven.signIn?.kind, "error");
  if (limitedDriven.signIn?.kind !== "error") throw new Error("expected error");
  assert.equal(limitedDriven.failure?.kind, "too-many");
  assert.equal(limitedDriven.signIn.failure.words, TOO_MANY_LINE);
});

test("passkey setup offered and passkey setup done read a saved credential and reach their states", async () => {
  const offered = stateNamed("Passkey setup offered");
  const offeredSetup = setupFor(offered.state);
  const offeredCalls: string[] = [];
  const offeredId = await addPasskey(offeredSetup.name, {
    fetchFn: ((url: RequestInfo | URL, init?: RequestInit) => {
      offeredCalls.push(`${String(init?.method ?? "GET")} ${String(url)}`);
      return standIn(offered.replies)(url, init);
    }) as typeof fetch,
    credentials: credentialsFor("ok").credentials,
  });
  assert.deepEqual(offeredCalls, ["POST /api/passkeys/options", "POST /api/passkeys"]);
  assert.equal(offeredId, (bodyOf(offered.replies["POST /api/passkeys"]) as { credentialId: string }).credentialId);
  assert.equal(deviceWords(offeredSetup.userAgent), "Face ID");
  const offeredDriven = await drive(offered);
  assert.equal(offeredDriven.passkey?.kind, "ready");
  if (offeredDriven.passkey?.kind !== "ready") throw new Error("expected ready");
  assert.equal(offeredDriven.passkey.action, "Set up Face ID");

  const done = await drive(stateNamed("Passkey setup done"));
  assert.equal(done.credentialId, (bodyOf(stateNamed("Passkey setup done").replies["POST /api/passkeys"]) as { credentialId: string }).credentialId);
  assert.equal(done.passkey?.kind, "done");
  if (done.passkey?.kind !== "done") throw new Error("expected done");
  assert.match(done.passkey.status, /^Face ID is set up\./);
  assert.equal(done.passkey.action, "Done");
});

test("waiting for Face ID keeps addPasskey pending and puts the sheet in the saving state", async () => {
  const state = stateNamed("Waiting for Face ID");
  assert.equal("wait" in (state.replies["POST /api/passkeys"] ?? {}), true);
  const driven = await drive(state);
  assert.equal(driven.promptOutcome, "pending");
  assert.equal(driven.passkey?.kind, "loading");
  if (driven.passkey?.kind !== "loading") throw new Error("expected loading");
  assert.equal(driven.passkey.phase, "saving");
  assert.equal(driven.passkey.label, "Setting up Face ID");
});

test("cancelled by the person posts no registration and returns the sheet to ready with no error", async () => {
  const state = stateNamed("Cancelled by the person");
  assert.deepEqual(Object.keys(state.replies), ["POST /api/passkeys/options"]);
  const setup = setupFor(state.state);
  const fake = credentialsFor("cancel");
  await assert.rejects(
    addPasskey(setup.name, {
      fetchFn: standIn(state.replies) as typeof fetch,
      credentials: fake.credentials,
    }),
    (error: unknown) => error instanceof Error && error.message === "cancelled",
  );
  assert.equal(fake.calls(), 1);

  const driven = await drive(state);
  assert.equal(driven.promptOutcome, "cancelled");
  assert.equal(driven.passkeyFailure, null);
  assert.equal(driven.credentialId, null);
  assert.equal(driven.passkey?.kind, "ready");
});

test("this device has no passkey support reaches the empty state with no passkey calls", async () => {
  const state = stateNamed("This device has no passkey support");
  const setup = setupFor(state.state);
  assert.equal(setup.available, false);
  assert.equal(deviceWords(setup.userAgent), "your device's sign-in");
  assert.equal(Object.keys(state.replies).some((key) => key.includes("passkey")), false);

  const driven = await drive(state);
  assert.equal(driven.passkey?.kind, "empty");
  if (driven.passkey?.kind !== "empty") throw new Error("expected empty");
  assert.equal(driven.passkey.title, "Can't use your device's sign-in");
  assert.equal(driven.passkey.action, "Close");
  assert.deepEqual(driven.calls, ["POST /api/session"]);
});

test("couldn't set up Face ID shows the server's plain reason and reaches the error state", async () => {
  const state = stateNamed("Couldn't set up Face ID");
  const reply = state.replies["POST /api/passkeys"];
  if (!("status" in reply) || reply.status !== 409) throw new Error("expected a 409 reply");
  const reason = (bodyOf(reply) as { error: string }).error;
  const tomorrow = new Date("2026-12-21T09:15:00.000Z");
  assert.equal(reason, `Face ID could not be saved. Try again after ${dayMonth(tomorrow)}.`);
  assert.match(state.note ?? "", new RegExp(dayMonth(tomorrow)));

  const driven = await drive(state);
  assert.equal(driven.passkeyFailure, reason);
  assert.equal(driven.passkey?.kind, "error");
  if (driven.passkey?.kind !== "error") throw new Error("expected error");
  assert.equal(driven.passkey.reason, reason);
  assert.equal(driven.passkey.title, "Couldn't set up Face ID");
});

test("the offline replies fail both readers and reach the offline states", async () => {
  const state = stateNamed("Offline");
  for (const reply of Object.values(state.replies)) assert.equal("fail" in reply, true);

  const setup = setupFor(state.state);
  const read = await readSession(state.replies, setup.code);
  assert.equal(read.value, null);
  assert.equal(read.error instanceof Error, true);
  assert.equal(signInFailure(read.error).kind, "unreachable");
  await assert.rejects(
    addPasskey(setup.name, {
      fetchFn: standIn(state.replies) as typeof fetch,
      credentials: credentialsFor("ok").credentials,
    }),
    (error: unknown) => error instanceof Error && error.message.startsWith("Can't reach AGNTI."),
  );

  const driven = await drive(state);
  assert.equal(driven.signIn?.kind, "offline");
  if (driven.signIn?.kind !== "offline") throw new Error("expected sign-in offline");
  assert.equal(driven.signIn.title, SIGN_IN_OFFLINE_TITLE);
  assert.equal(driven.signIn.body, SIGN_IN_OFFLINE_BODY);
  assert.equal(driven.signIn.why, SIGN_IN_OFFLINE_WHY);
  assert.equal(driven.passkey?.kind, "offline");
  if (driven.passkey?.kind !== "offline") throw new Error("expected passkey offline");
  assert.equal(driven.passkey.why, "You're offline");
});

test("every state passes through the readers and models to the state it is named for", async () => {
  for (const state of states) {
    const expected = EXPECTED[state.state];
    assert.ok(expected, state.state);
    const driven = await drive(state);
    if (expected.signIn) assert.equal(driven.signIn?.kind, expected.signIn, state.state);
    if (expected.passkey) assert.equal(driven.passkey?.kind, expected.passkey, state.state);
    if (expected.phase && driven.passkey?.kind === "loading") {
      assert.equal(driven.passkey.phase, expected.phase, state.state);
    }
    if (expected.failure) assert.equal(driven.failure?.kind, expected.failure, state.state);
  }
});

test("no code yet leaves sign-in empty with its reason and asks nothing", async () => {
  const state = stateNamed("No code yet");
  const setup = setupFor(state.state);
  assert.equal(setup.code, "");
  assert.deepEqual(state.replies, {});

  const driven = await drive(state);
  assert.equal(driven.signIn?.kind, "empty");
  if (driven.signIn?.kind !== "empty") throw new Error("expected empty sign-in");
  assert.equal(driven.signIn.why, SIGN_IN_EMPTY_WHY);
  assert.equal(driven.failure, null);
});

test("can't reach AGNTI puts sign-in in the unreachable error with the plain network words", async () => {
  const state = stateNamed("Can't reach AGNTI");
  const setup = setupFor(state.state);
  const read = await readSession(state.replies, setup.code);
  assert.equal(read.error instanceof Error, true);
  assert.equal(signInFailure(read.error).kind, "unreachable");
  assert.equal(signInFailure(read.error).words, UNREACHABLE_LINE);

  const driven = await drive(state);
  assert.equal(driven.failure?.kind, "unreachable");
  assert.equal(driven.signIn?.kind, "error");
  if (driven.signIn?.kind !== "error") throw new Error("expected sign-in error");
  assert.equal(driven.signIn.failure.words, UNREACHABLE_LINE);
  assert.equal(driven.promptOutcome, "rejected");
});

test("checking this browser shows the checking loading state before the sheet can be used", async () => {
  const state = stateNamed("Checking this browser");
  const setup = setupFor(state.state);
  assert.equal(setup.checking, true);
  assert.deepEqual(state.replies, {});

  const driven = await drive(state);
  assert.equal(driven.passkey?.kind, "loading");
  if (driven.passkey?.kind !== "loading") throw new Error("expected loading passkey");
  assert.equal(driven.passkey.phase, "checking");
  assert.equal(driven.passkey.label, PASSKEY_CHECKING_LABEL);
});

test("a name that is too long is refused in the field and turns the set-up button off", async () => {
  const state = stateNamed("A name that is too long");
  const setup = setupFor(state.state);
  assert.ok(setup.name.length > 40);
  assert.equal(setup.submits, false);
  assert.deepEqual(state.replies, {});

  const driven = await drive(state);
  assert.equal(driven.passkey?.kind, "ready");
  if (driven.passkey?.kind !== "ready") throw new Error("expected ready passkey");
  assert.equal(driven.passkey.nameError, PASSKEY_NAME_ERROR);
  assert.equal(driven.passkey.canSubmit, false);
  assert.equal(driven.passkey.words, "Face ID");
  assert.equal(driven.passkey.action, "Set up Face ID");
});

// One item and many items cannot happen here: the sign-in screen has one code field and the passkey sheet one name field, with no list to fill. Signed out, nothing found, something waiting for a yes and a very large number cannot happen as separate states: signing out opens this sign-in screen, and neither the screen nor the sheet has search, approvals or counts.
test("the gallery covers every kind of state, one lead, unique names, the replies each screen asks for and a different picture for every state", () => {
  const names = states.map((state) => state.state);
  assert.equal(new Set(names).size, names.length);
  for (const name of names) {
    assert.match(name, /^[A-Z]/, name);
    assert.doesNotMatch(name, /!/, name);
    assert.doesNotMatch(name, /^state-/i, name);
  }
  for (const name of Object.keys(EXPECTED)) assert.ok(names.includes(name), name);

  const leads = states.filter((state) => state.lead === true);
  assert.equal(leads.length, 1);
  assert.equal(leads[0]?.state, "Passkey setup offered");

  const kinds = new Set<string>();
  for (const state of states) {
    const expected = EXPECTED[state.state];
    assert.ok(expected, state.state);
    if (expected.signIn) kinds.add(`signIn:${expected.signIn}`);
    if (expected.passkey) kinds.add(`passkey:${expected.passkey}`);
  }
  for (const kind of ["loading", "empty", "error", "offline"]) {
    assert.ok(kinds.has(`signIn:${kind}`) || kinds.has(`passkey:${kind}`), kind);
  }

  for (const state of states) {
    assert.deepEqual(
      Object.keys(state.replies).sort(),
      [...EXPECTED_REPLIES[state.state]].sort(),
      state.state,
    );
  }

  const pictures = states.map((state) => JSON.stringify({
    setup: setups[state.state],
    replies: Object.entries(state.replies)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, reply]) => [key, "status" in reply ? [reply.status, reply.body] : reply]),
  }));
  assert.equal(new Set(pictures).size, states.length);
});
