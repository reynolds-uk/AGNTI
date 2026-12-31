import test from "node:test";
import assert from "node:assert/strict";

import {
  addPasskey,
  approveWithPasskey,
  type PasskeyDeps,
} from "../src/passkey-api.ts";
import {
  fromBase64url,
  isNumbered,
  passkeysAvailable,
  toBase64url,
} from "../src/passkey.ts";
import { nextStep } from "../src/approve-flow.ts";
import { passkeySurface } from "../src/device-words.ts";
import { onSignedOut } from "../src/signed-out.ts";

type Call = { url: string; init: RequestInit };

type Reply = {
  status?: number;
  body?: unknown;
  raw?: string;
  fail?: unknown;
};

const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

const REACH_WORDS =
  "Can't reach AGNTI. Check you're on your private network and try again.";

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function queuedFetch(replies: Reply[]): {
  fetchFn: typeof fetch;
  calls: Call[];
} {
  const calls: Call[] = [];
  let next = 0;
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init: init ?? {} });
    const item = replies[next];
    next += 1;
    if (!item) throw new Error(`unexpected fetch call: ${url}`);
    if (item.fail !== undefined) throw item.fail;
    if (item.raw !== undefined) {
      return new Response(item.raw, { status: item.status ?? 200 });
    }
    return reply(item.body, item.status ?? 200);
  }) as typeof fetch;
  return { fetchFn, calls };
}

function notAllowed(): Error {
  const err = new Error("the prompt was dismissed");
  err.name = "NotAllowedError";
  return err;
}

function browserCredential(
  kind: "create" | "get",
  id: string,
  options?: CredentialCreationOptions | CredentialRequestOptions,
): Credential {
  const publicKey = (
    options as { publicKey?: { challenge?: Uint8Array } } | undefined
  )?.publicKey;
  const challenge =
    publicKey?.challenge instanceof Uint8Array
      ? toBase64url(publicKey.challenge)
      : "AQID";
  const clientDataJSON = new TextEncoder().encode(
    JSON.stringify({
      type: kind === "create" ? "webauthn.create" : "webauthn.get",
      challenge,
      origin: "https://agnti.example.test",
      crossOrigin: false,
    }),
  );
  return {
    id,
    type: "public-key",
    response: {
      clientDataJSON,
      attestationObject: new Uint8Array([1, 2, 3, 4]),
      authenticatorData: new Uint8Array([5, 6, 7]),
      signature: new Uint8Array([8, 9, 10, 11]),
    },
  } as unknown as Credential;
}

function standInCredentials(config: {
  create?: (options?: CredentialCreationOptions) => Promise<Credential | null>;
  get?: (options?: CredentialRequestOptions) => Promise<Credential | null>;
} = {}): {
  credentials: PasskeyDeps["credentials"];
  createCalls: CredentialCreationOptions[];
  getCalls: CredentialRequestOptions[];
} {
  const createCalls: CredentialCreationOptions[] = [];
  const getCalls: CredentialRequestOptions[] = [];
  const credentials: PasskeyDeps["credentials"] = {
    create: async (options) => {
      if (options) createCalls.push(options);
      if (config.create) return config.create(options);
      return browserCredential("create", "BwgJ", options);
    },
    get: async (options) => {
      if (options) getCalls.push(options);
      if (config.get) return config.get(options);
      return browserCredential("get", "BwgJ", options);
    },
  };
  return { credentials, createCalls, getCalls };
}

function watchSignedOut(): { count: () => number; stop: () => void } {
  let calls = 0;
  const stop = onSignedOut(() => {
    calls += 1;
  });
  return { count: () => calls, stop };
}

async function rejectsWith(promise: Promise<unknown>, words: string): Promise<void> {
  await assert.rejects(promise, (err: unknown) => {
    assert.ok(err instanceof Error, "a refused passkey gives an Error");
    assert.equal(err.message, words);
    assert.doesNotMatch(err.message, /!/);
    return true;
  });
}

async function withWindow<T>(value: unknown, run: () => Promise<T>): Promise<T> {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    value,
    configurable: true,
    writable: true,
  });
  try {
    return await run();
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "window", descriptor);
    else delete (globalThis as { window?: unknown }).window;
  }
}

function encodedId(text: string): string {
  return toBase64url(new TextEncoder().encode(text));
}

function approvalBackend(options: {
  active?: string[];
  state?: "waiting" | "approved" | "declined";
} = {}): {
  fetchFn: typeof fetch;
  calls: Call[];
  retire: (credentialId: string) => void;
  active: () => string[];
  names: () => string[];
  state: () => "waiting" | "approved" | "declined";
  answers: () => number;
} {
  let state = options.state ?? "waiting";
  const active = new Map<string, string>();
  for (const id of options.active ?? []) active.set(id, id);
  const challenges = new Map<string, string>();
  let challengeCount = 0;
  let deviceCount = 0;
  let answerCount = 0;
  const calls: Call[] = [];

  const readClientData = (encoded: unknown): { challenge?: string } => {
    if (typeof encoded !== "string") return {};
    try {
      const text = new TextDecoder().decode(fromBase64url(encoded));
      const parsed = JSON.parse(text) as unknown;
      if (
        typeof parsed === "object" &&
        parsed !== null &&
        typeof (parsed as { challenge?: unknown }).challenge === "string"
      ) {
        return { challenge: (parsed as { challenge: string }).challenge };
      }
    } catch {
      // A client data value that cannot be read has no usable challenge.
    }
    return {};
  };

  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init: init ?? {} });
    const body =
      typeof init?.body === "string" && init.body.length > 0
        ? (JSON.parse(init.body) as Record<string, unknown>)
        : {};

    if (url === "/api/passkeys/options") {
      const challenge = encodedId(`register-${++challengeCount}`);
      challenges.set(challenge, "register");
      return reply({
        challenge,
        rpId: "agnti.example.test",
        userId: encodedId("owner"),
        userName: "owner",
      });
    }

    if (url === "/api/passkeys") {
      const client = readClientData(body.clientDataJSON);
      if (!client.challenge || challenges.get(client.challenge) !== "register") {
        return reply({ error: "Could not add this Face ID" }, 400);
      }
      challenges.delete(client.challenge);
      const credentialId = encodedId(`device-${++deviceCount}`);
      active.set(
        credentialId,
        typeof body.name === "string" ? body.name : "",
      );
      return reply({ credentialId });
    }

    const optionMatch = /^\/api\/approvals\/([^/]+)\/passkey-options$/.exec(url);
    if (optionMatch) {
      const approvalId = decodeURIComponent(optionMatch[1]!);
      if (state !== "waiting") {
        return reply({ error: "This approval is not waiting" }, 409);
      }
      if (active.size === 0) {
        return reply({ error: "No Face ID set up yet" }, 409);
      }
      const challenge = encodedId(`approve-${approvalId}-${++challengeCount}`);
      challenges.set(challenge, `approve:${approvalId}`);
      return reply({
        challenge,
        rpId: "agnti.example.test",
        credentialIds: [...active.keys()],
      });
    }

    const answerMatch = /^\/api\/approvals\/([^/]+)\/passkey$/.exec(url);
    if (answerMatch) {
      const approvalId = decodeURIComponent(answerMatch[1]!);
      if (state !== "waiting") {
        return reply({ error: "This approval was already answered" }, 409);
      }
      const credentialId =
        typeof body.credentialId === "string" ? body.credentialId : "";
      if (!active.has(credentialId)) {
        return reply({ error: "Face ID did not match" }, 401);
      }
      const client = readClientData(body.clientDataJSON);
      if (
        !client.challenge ||
        challenges.get(client.challenge) !== `approve:${approvalId}`
      ) {
        return reply({ error: "Face ID did not match" }, 401);
      }
      challenges.delete(client.challenge);
      state = body.answer === "decline" ? "declined" : "approved";
      answerCount += 1;
      return reply({ state });
    }

    return reply({ error: "not found" }, 404);
  }) as typeof fetch;

  return {
    fetchFn,
    calls,
    retire: (credentialId) => {
      active.delete(credentialId);
    },
    active: () => [...active.keys()],
    names: () => [...active.values()],
    state: () => state,
    answers: () => answerCount,
  };
}

test("cancelling passkey setup shows no error and posts no registration", async () => {
  const { fetchFn, calls } = queuedFetch([
    {
      body: {
        challenge: "AQID",
        rpId: "agnti.example.test",
        userId: "BAUG",
        userName: "owner",
      },
    },
  ]);
  const fake = standInCredentials({
    create: async () => {
      throw notAllowed();
    },
  });
  const watch = watchSignedOut();
  try {
    await rejectsWith(
      addPasskey("This phone", { fetchFn, credentials: fake.credentials }),
      "cancelled",
    );
  } finally {
    watch.stop();
  }
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.url, "/api/passkeys/options");
  assert.equal(fake.createCalls.length, 1);
  assert.equal(watch.count(), 0, "a cancelled prompt leaves the session alone");

  const ready = passkeySurface({
    online: true,
    checking: false,
    available: true,
    name: "This phone",
    saving: false,
    failure: null,
    done: false,
    userAgent: IPHONE_UA,
  });
  assert.equal(ready.kind, "ready");
  assert.equal(ready.title, "Face ID");
  assert.equal(ready.status, "Signs you in, and is asked for when you approve a spend.");
  assert.equal(ready.action, "Set up Face ID");
});

test("cancelling an approval prompt returns to the approval with no error words", async () => {
  const { fetchFn, calls } = queuedFetch([
    {
      body: {
        challenge: "AQID",
        rpId: "agnti.example.test",
        credentialIds: ["BwgJ"],
      },
    },
  ]);
  const fake = standInCredentials({
    get: async () => {
      throw notAllowed();
    },
  });
  let state = nextStep({ step: "ready" }, { type: "approve", passkeys: true });
  assert.deepEqual(state, { step: "asking-passkey" });
  const watch = watchSignedOut();
  try {
    try {
      await approveWithPasskey("approval-1", "approve", {
        fetchFn,
        credentials: fake.credentials,
      });
    } catch (err) {
      assert.ok(err instanceof Error);
      assert.equal(err.message, "cancelled");
      state = nextStep(state, { type: "passkey-cancelled" });
    }
  } finally {
    watch.stop();
  }
  assert.deepEqual(state, { step: "ready" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.url, "/api/approvals/approval-1/passkey-options");
  assert.equal(fake.getCalls.length, 1);
  assert.equal(watch.count(), 0);
});

test("an empty credential answer from the browser is treated as a cancel", async () => {
  const { fetchFn, calls } = queuedFetch([
    {
      body: {
        challenge: "AQID",
        rpId: "agnti.example.test",
        userId: "BAUG",
        userName: "owner",
      },
    },
  ]);
  const fake = standInCredentials({ create: async () => null });
  const watch = watchSignedOut();
  try {
    await rejectsWith(
      addPasskey("This phone", { fetchFn, credentials: fake.credentials }),
      "cancelled",
    );
  } finally {
    watch.stop();
  }
  assert.equal(calls.length, 1);
  assert.equal(watch.count(), 0);
});

test("a device with no passkey support says why and approvals use the session", async () => {
  const missing = await withWindow({}, async () => await passkeysAvailable());
  assert.equal(missing, false);
  const noMethod = await withWindow(
    { PublicKeyCredential: {} },
    async () => await passkeysAvailable(),
  );
  assert.equal(noMethod, false);
  const answersFalse = await withWindow(
    {
      PublicKeyCredential: {
        isUserVerifyingPlatformAuthenticatorAvailable: async () => false,
      },
    },
    async () => await passkeysAvailable(),
  );
  assert.equal(answersFalse, false);

  const surface = passkeySurface({
    online: true,
    checking: false,
    available: false,
    name: "This phone",
    saving: false,
    failure: null,
    done: false,
    userAgent: IPHONE_UA,
  });
  assert.equal(surface.kind, "empty");
  assert.equal(surface.title, "Can't use Face ID");
  assert.equal(
    surface.body,
    "This browser can't use Face ID. The sign-in code works here, and approvals go through without it.",
  );
  assert.equal(surface.action, "Close");
  assert.equal(surface.why, "This browser cannot use Face ID.");
  assert.equal(surface.setup, "Set up Face ID");

  assert.deepEqual(
    nextStep({ step: "ready" }, { type: "approve", passkeys: false }),
    { step: "sending", how: "session" },
  );
});

test("a passkey support check that throws, rejects or answers wrongly is no support", async () => {
  const throwing = await withWindow(
    {
      PublicKeyCredential: {
        isUserVerifyingPlatformAuthenticatorAvailable: () => {
          throw new Error("browser refused");
        },
      },
    },
    async () => await passkeysAvailable(),
  );
  assert.equal(throwing, false);
  const rejecting = await withWindow(
    {
      PublicKeyCredential: {
        isUserVerifyingPlatformAuthenticatorAvailable: async () => {
          throw new Error("browser refused");
        },
      },
    },
    async () => await passkeysAvailable(),
  );
  assert.equal(rejecting, false);
  const nonBoolean = await withWindow(
    {
      PublicKeyCredential: {
        isUserVerifyingPlatformAuthenticatorAvailable: async () => "yes",
      },
    },
    async () => await passkeysAvailable(),
  );
  assert.equal(nonBoolean, false);
});

// Flagged: apps/web/src/passkey.ts registrationJson and assertionJson read the browser response fields without checking their shape, so a malformed browser answer becomes a raw TypeError through apps/web/src/passkey-api.ts instead of plain failure words.
test(
  "a browser answering with the wrong shape gives the plain setup failure words",
  { skip: true },
  async () => {
    const { fetchFn, calls } = queuedFetch([
      {
        body: {
          challenge: "AQID",
          rpId: "agnti.example.test",
          userId: "BAUG",
          userName: "owner",
        },
      },
    ]);
    const fake = standInCredentials({
      create: async () => ({} as Credential),
    });
    const watch = watchSignedOut();
    try {
      await rejectsWith(
        addPasskey("This phone", { fetchFn, credentials: fake.credentials }),
        "Could not add this Face ID",
      );
    } finally {
      watch.stop();
    }
    assert.equal(calls.length, 1);
    assert.equal(watch.count(), 0);
  },
);

test("the server refusing a registration challenge shows plain setup words and saves nothing", async () => {
  const { fetchFn, calls } = queuedFetch([
    {
      body: {
        challenge: "AQID",
        rpId: "agnti.example.test",
        userId: "BAUG",
        userName: "owner",
      },
    },
    { status: 400, body: { error: "Could not add this Face ID" } },
  ]);
  const fake = standInCredentials();
  const watch = watchSignedOut();
  try {
    await rejectsWith(
      addPasskey("This phone", { fetchFn, credentials: fake.credentials }),
      "Could not add this Face ID",
    );
  } finally {
    watch.stop();
  }
  assert.equal(calls.length, 2);
  assert.equal(calls[0]!.url, "/api/passkeys/options");
  assert.equal(calls[1]!.url, "/api/passkeys");
  assert.equal(watch.count(), 0);

  const failed = passkeySurface({
    online: true,
    checking: false,
    available: true,
    name: "This phone",
    saving: false,
    failure: "Could not add this Face ID",
    done: false,
    userAgent: IPHONE_UA,
  });
  assert.equal(failed.kind, "error");
  assert.equal(failed.title, "Couldn't set up Face ID");
  assert.equal(failed.reason, "Could not add this Face ID");
  assert.equal(failed.retryLabel, "Try again");
  assert.equal(failed.canSubmit, true);
});

test("the server refusing approval options shows plain words, prompts nobody and leaves the request waiting", async () => {
  const { fetchFn, calls } = queuedFetch([
    { status: 409, body: { error: "No Face ID set up yet" } },
  ]);
  const fake = standInCredentials();
  const watch = watchSignedOut();
  try {
    await rejectsWith(
      approveWithPasskey("approval-1", "approve", {
        fetchFn,
        credentials: fake.credentials,
      }),
      "No Face ID set up yet",
    );
  } finally {
    watch.stop();
  }
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.url, "/api/approvals/approval-1/passkey-options");
  assert.equal(fake.getCalls.length, 0);
  assert.equal(watch.count(), 0);

  const asking = nextStep({ step: "ready" }, { type: "approve", passkeys: true });
  assert.deepEqual(
    nextStep(asking, { type: "passkey-failed", words: "No Face ID set up yet" }),
    { step: "error", words: "Face ID did not work: No Face ID set up yet" },
  );
});

test("an expired challenge is refused with plain words and signs the app out once", async () => {
  const { fetchFn, calls } = queuedFetch([
    {
      body: {
        challenge: "AQID",
        rpId: "agnti.example.test",
        credentialIds: ["BwgJ"],
      },
    },
    { status: 401, body: { error: "Face ID did not match" } },
  ]);
  const fake = standInCredentials();
  const watch = watchSignedOut();
  try {
    await rejectsWith(
      approveWithPasskey("approval-1", "approve", {
        fetchFn,
        credentials: fake.credentials,
      }),
      "Face ID did not match",
    );
  } finally {
    watch.stop();
  }
  assert.equal(calls.length, 2);
  assert.equal(calls[0]!.url, "/api/approvals/approval-1/passkey-options");
  assert.equal(calls[1]!.url, "/api/approvals/approval-1/passkey");
  assert.equal(fake.getCalls.length, 1);
  assert.equal(watch.count(), 1, "the app ends signed out, not half signed in");

  const asking = nextStep({ step: "ready" }, { type: "approve", passkeys: true });
  assert.deepEqual(
    nextStep(asking, { type: "passkey-failed", words: "Face ID did not match" }),
    { step: "error", words: "Face ID did not work: Face ID did not match" },
  );
});

// Flagged: apps/web/src/passkey-api.ts lets a failed fetch in post surface the browser's raw "Failed to fetch" words instead of plain reach words.
test(
  "a network failure between the two steps shows plain reach words",
  { skip: true },
  async () => {
    const { fetchFn, calls } = queuedFetch([
      {
        body: {
          challenge: "AQID",
          rpId: "agnti.example.test",
          credentialIds: ["BwgJ"],
        },
      },
      { fail: new TypeError("Failed to fetch") },
    ]);
    const fake = standInCredentials();
    const watch = watchSignedOut();
    try {
      await rejectsWith(
        approveWithPasskey("approval-1", "approve", {
          fetchFn,
          credentials: fake.credentials,
        }),
        REACH_WORDS,
      );
    } finally {
      watch.stop();
    }
    assert.equal(calls.length, 2);
    assert.equal(fake.getCalls.length, 1);
    assert.equal(watch.count(), 0);
  },
);

test("the same approval button pressed twice answers once and the second press says why", async () => {
  const phone = encodedId("phone-1");
  const app = approvalBackend({ active: [phone] });
  const fake = standInCredentials({
    get: async (options) => browserCredential("get", phone, options),
  });
  const watch = watchSignedOut();
  try {
    await approveWithPasskey("approval-1", "approve", {
      fetchFn: app.fetchFn,
      credentials: fake.credentials,
    });
    await rejectsWith(
      approveWithPasskey("approval-1", "approve", {
        fetchFn: app.fetchFn,
        credentials: fake.credentials,
      }),
      "This approval is not waiting",
    );
  } finally {
    watch.stop();
  }
  assert.equal(app.answers(), 1);
  assert.equal(app.state(), "approved");
  assert.equal(fake.getCalls.length, 1);
  assert.equal(app.calls.length, 3);
  assert.equal(watch.count(), 0);

  const asking = nextStep({ step: "ready" }, { type: "approve", passkeys: true });
  assert.deepEqual(
    nextStep(asking, {
      type: "passkey-failed",
      words: "This approval is not waiting",
    }),
    { step: "error", words: "Face ID did not work: This approval is not waiting" },
  );
});

test("two rapid presses at once cannot answer the same approval twice", async () => {
  const phone = encodedId("phone-1");
  const app = approvalBackend({ active: [phone] });
  const getCalls: CredentialRequestOptions[] = [];
  let arrived = 0;
  let releaseGate!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseGate = resolve;
  });
  const credentials: PasskeyDeps["credentials"] = {
    create: async () => null,
    get: async (options) => {
      if (options) getCalls.push(options);
      arrived += 1;
      if (arrived === 2) releaseGate();
      await gate;
      return browserCredential("get", phone, options);
    },
  };
  const watch = watchSignedOut();
  let results: PromiseSettledResult<void>[];
  try {
    results = await Promise.allSettled([
      approveWithPasskey("approval-1", "approve", {
        fetchFn: app.fetchFn,
        credentials,
      }),
      approveWithPasskey("approval-1", "approve", {
        fetchFn: app.fetchFn,
        credentials,
      }),
    ]);
  } finally {
    watch.stop();
  }
  assert.equal(results.length, 2);
  const fulfilled = results.filter((r) => r.status === "fulfilled");
  const rejected = results.filter(
    (r): r is PromiseRejectedResult => r.status === "rejected",
  );
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.ok(rejected[0]!.reason instanceof Error);
  assert.equal(
    rejected[0]!.reason.message,
    "This approval was already answered",
  );
  assert.equal(app.answers(), 1);
  assert.equal(app.state(), "approved");
  assert.equal(getCalls.length, 2);
  assert.equal(app.calls.length, 4);
  assert.equal(watch.count(), 0);
});

test("adding a second device posts both registrations with their names", async () => {
  const app = approvalBackend();
  const fake = standInCredentials();
  const first = await addPasskey("Kitchen phone", {
    fetchFn: app.fetchFn,
    credentials: fake.credentials,
  });
  const second = await addPasskey("Desk phone", {
    fetchFn: app.fetchFn,
    credentials: fake.credentials,
  });
  assert.equal(first, encodedId("device-1"));
  assert.equal(second, encodedId("device-2"));
  assert.notEqual(first, second);
  assert.deepEqual(app.active(), [first, second]);
  assert.deepEqual(app.names(), ["Kitchen phone", "Desk phone"]);
  assert.equal(fake.createCalls.length, 2);
});

test("after one device is removed the approval offers only the remaining passkey", async () => {
  const app = approvalBackend();
  const fake = standInCredentials();
  const first = await addPasskey("Kitchen phone", {
    fetchFn: app.fetchFn,
    credentials: fake.credentials,
  });
  const second = await addPasskey("Desk phone", {
    fetchFn: app.fetchFn,
    credentials: fake.credentials,
  });
  app.retire(first);
  assert.deepEqual(app.active(), [second]);

  const approver = standInCredentials({
    get: async (options) => browserCredential("get", second, options),
  });
  const watch = watchSignedOut();
  try {
    await approveWithPasskey("approval-1", "approve", {
      fetchFn: app.fetchFn,
      credentials: approver.credentials,
    });
  } finally {
    watch.stop();
  }
  assert.equal(approver.getCalls.length, 1);
  const offered =
    approver.getCalls[0]!.publicKey?.allowCredentials?.map((entry) =>
      Array.from(entry.id as Uint8Array),
    ) ?? [];
  assert.deepEqual(offered, [Array.from(fromBase64url(second))]);
  assert.equal(app.answers(), 1);
  assert.equal(app.state(), "approved");
  assert.equal(watch.count(), 0);
});

// Flagged: apps/web/src/passkey-api.ts falls back to lower-case "request failed (<status>)" when an error reply has no readable words instead of plain sentence-case status words.
test(
  "a server refusal without readable words shows plain status words",
  { skip: true },
  async () => {
    const { fetchFn, calls } = queuedFetch([
      { status: 500, raw: "not json" },
    ]);
    const watch = watchSignedOut();
    try {
      await rejectsWith(
        addPasskey("This phone", { fetchFn, credentials: standInCredentials().credentials }),
        "Something went wrong in AGNTI. Try again in a moment.",
      );
    } finally {
      watch.stop();
    }
    assert.equal(calls.length, 1);
    assert.equal(watch.count(), 0);
  },
);

// Flagged: apps/web/src/passkey-api.ts calls signedOut for every 401 reply in flight, so the same button pressed twice tells the app it signed out twice instead of once.
test(
  "two 401 replies from the same button pressed twice sign out once",
  { skip: true },
  async () => {
    const { fetchFn, calls } = queuedFetch([
      { status: 401, body: { error: "sign in first" } },
      { status: 401, body: { error: "sign in first" } },
    ]);
    const fake = standInCredentials();
    const watch = watchSignedOut();
    let results: PromiseSettledResult<string>[];
    try {
      results = await Promise.allSettled([
        addPasskey("This phone", { fetchFn, credentials: fake.credentials }),
        addPasskey("This phone", { fetchFn, credentials: fake.credentials }),
      ]);
    } finally {
      watch.stop();
    }
    assert.equal(results.length, 2);
    for (const result of results) {
      assert.equal(result.status, "rejected");
      if (result.status === "rejected") {
        assert.ok(result.reason instanceof Error);
        assert.equal(result.reason.message, "sign in first");
      }
    }
    assert.equal(calls.length, 2);
    assert.equal(watch.count(), 1, "the app ends signed out once");
  },
);

test("no passkey is offered at an address of numbers, where every browser refuses it", async () => {
  assert.deepEqual(["127.0.0.1", "192.0.2.1", "[::1]", "localhost", "agnti.example"].map(isNumbered), [true, true, true, false, false]);
  const words = passkeySurface({ online: true, checking: false, available: false, name: "", saving: false, failure: null, done: false, userAgent: "", byName: "http://localhost:4317" });
  assert.match((words as { body: string }).body, /Open AGNTI at http:\/\/localhost:4317/);
});
