import assert from "node:assert/strict";
import test from "node:test";

import {
  addPasskey,
  approveWithPasskey,
  type PasskeyDeps,
} from "../src/passkey-api.ts";
import { onSignedOut } from "../src/signed-out.ts";

type Call = { url: string; init: RequestInit };

type Reply = { status?: number; body: unknown };

function bytes(...values: number[]): ArrayBuffer {
  return new Uint8Array(values).buffer;
}

function fakeFetch(replies: Reply[]): {
  fetchFn: typeof fetch;
  calls: Call[];
} {
  const calls: Call[] = [];
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const next = replies.shift();
    if (!next) throw new Error("unexpected fetch call");
    return new Response(JSON.stringify(next.body), {
      status: next.status ?? 200,
    });
  }) as typeof fetch;
  return { fetchFn, calls };
}

function notAllowed(): Error {
  const err = new Error("the prompt was dismissed");
  err.name = "NotAllowedError";
  return err;
}

function fakeCredentials(behaviour: "ok" | "cancel" = "ok"): {
  credentials: PasskeyDeps["credentials"];
  createCalls: CredentialCreationOptions[];
  getCalls: CredentialRequestOptions[];
} {
  const createCalls: CredentialCreationOptions[] = [];
  const getCalls: CredentialRequestOptions[] = [];
  const credentials: PasskeyDeps["credentials"] = {
    create: async (options) => {
      if (options) createCalls.push(options);
      if (behaviour === "cancel") throw notAllowed();
      return {
        id: "BwgJ",
        type: "public-key",
        response: {
          clientDataJSON: bytes(11, 12, 13, 14),
          attestationObject: bytes(15, 16, 17),
        },
      } as unknown as Credential;
    },
    get: async (options) => {
      if (options) getCalls.push(options);
      if (behaviour === "cancel") throw notAllowed();
      return {
        id: "BwgJ",
        type: "public-key",
        response: {
          clientDataJSON: bytes(11, 12, 13, 14),
          authenticatorData: bytes(15, 16, 17),
          signature: bytes(18, 19, 20, 21),
        },
      } as unknown as Credential;
    },
  };
  return { credentials, createCalls, getCalls };
}

function header(call: Call, name: string): string | null {
  const headers = call.init.headers;
  if (!headers) return null;
  if (headers instanceof Headers) return headers.get(name);
  if (Array.isArray(headers)) {
    const found = headers.find(([key]) => key === name);
    return found ? found[1] : null;
  }
  return (headers as Record<string, string>)[name] ?? null;
}

test("addPasskey asks for options, creates a credential and posts its registration", async () => {
  const { fetchFn, calls } = fakeFetch([
    {
      body: {
        challenge: "AQID",
        rpId: "agnti.example",
        userId: "BAUG",
        userName: "person@example.test",
      },
    },
    { body: { credentialId: "saved-cred" } },
  ]);
  const fake = fakeCredentials();

  const credentialId = await addPasskey("My laptop", {
    fetchFn,
    credentials: fake.credentials,
  });

  assert.equal(credentialId, "saved-cred");
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, "/api/passkeys/options");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(header(calls[0], "X-AGNTI"), "1");
  assert.equal(header(calls[0], "Content-Type"), "application/json");

  assert.equal(fake.createCalls.length, 1);
  const publicKey = fake.createCalls[0].publicKey!;
  assert.deepEqual(Array.from(new Uint8Array(publicKey.challenge as ArrayBuffer)), [1, 2, 3]);
  assert.equal(publicKey.rp.id, "agnti.example");

  assert.equal(calls[1].url, "/api/passkeys");
  assert.equal(calls[1].init.method, "POST");
  assert.equal(header(calls[1], "X-AGNTI"), "1");
  assert.equal(header(calls[1], "Content-Type"), "application/json");
  assert.deepEqual(JSON.parse(String(calls[1].init.body)), {
    name: "My laptop",
    clientDataJSON: "CwwNDg",
    attestationObject: "DxAR",
  });
});

test("approveWithPasskey asks for options, gets an assertion and posts it with the answer", async () => {
  const { fetchFn, calls } = fakeFetch([
    {
      body: {
        challenge: "AQID",
        rpId: "agnti.example",
        credentialIds: ["BwgJ"],
      },
    },
    { body: {} },
  ]);
  const fake = fakeCredentials();

  await approveWithPasskey("approval-1", "decline", {
    fetchFn,
    credentials: fake.credentials,
  });

  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, "/api/approvals/approval-1/passkey-options");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(header(calls[0], "X-AGNTI"), "1");
  assert.equal(header(calls[0], "Content-Type"), "application/json");

  assert.equal(fake.getCalls.length, 1);
  const publicKey = fake.getCalls[0].publicKey!;
  assert.deepEqual(Array.from(new Uint8Array(publicKey.challenge as ArrayBuffer)), [1, 2, 3]);
  assert.equal(publicKey.rpId, "agnti.example");
  assert.equal(publicKey.allowCredentials?.length, 1);
  assert.deepEqual(
    Array.from(new Uint8Array(publicKey.allowCredentials![0].id as ArrayBuffer)),
    [7, 8, 9],
  );

  assert.equal(calls[1].url, "/api/approvals/approval-1/passkey");
  assert.equal(calls[1].init.method, "POST");
  assert.equal(header(calls[1], "X-AGNTI"), "1");
  assert.equal(header(calls[1], "Content-Type"), "application/json");
  assert.deepEqual(JSON.parse(String(calls[1].init.body)), {
    answer: "decline",
    credentialId: "BwgJ",
    clientDataJSON: "CwwNDg",
    authenticatorData: "DxAR",
    signature: "EhMUFQ",
  });
});

test("a cancelled add passkey prompt throws cancelled and posts no registration", async () => {
  const { fetchFn, calls } = fakeFetch([
    {
      body: {
        challenge: "AQID",
        rpId: "agnti.example",
        userId: "BAUG",
        userName: "person@example.test",
      },
    },
  ]);
  const fake = fakeCredentials("cancel");

  await assert.rejects(
    addPasskey("My laptop", { fetchFn, credentials: fake.credentials }),
    (err: unknown) => err instanceof Error && err.message === "cancelled",
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/passkeys/options");
});

test("a cancelled approval prompt throws cancelled and posts no assertion", async () => {
  const { fetchFn, calls } = fakeFetch([
    {
      body: {
        challenge: "AQID",
        rpId: "agnti.example",
        credentialIds: ["BwgJ"],
      },
    },
  ]);
  const fake = fakeCredentials("cancel");

  await assert.rejects(
    approveWithPasskey("approval-1", "approve", {
      fetchFn,
      credentials: fake.credentials,
    }),
    (err: unknown) => err instanceof Error && err.message === "cancelled",
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/approvals/approval-1/passkey-options");
});

test("a 409 throws the server's words", async () => {
  const { fetchFn, calls } = fakeFetch([
    {
      body: {
        challenge: "AQID",
        rpId: "agnti.example",
        credentialIds: ["BwgJ"],
      },
    },
    {
      status: 409,
      body: { error: "this approval has already been decided" },
    },
  ]);
  const fake = fakeCredentials();

  await assert.rejects(
    approveWithPasskey("approval-1", "approve", {
      fetchFn,
      credentials: fake.credentials,
    }),
    (err: unknown) =>
      err instanceof Error &&
      err.message === "this approval has already been decided",
  );
  assert.equal(calls.length, 2);
});

test("a 401 calls signedOut and throws the server's words", async () => {
  const { fetchFn } = fakeFetch([
    { status: 401, body: { error: "please sign in again" } },
  ]);
  const fake = fakeCredentials();
  let left = 0;
  const stop = onSignedOut(() => {
    left += 1;
  });
  try {
    await assert.rejects(
      addPasskey("My laptop", { fetchFn, credentials: fake.credentials }),
      (err: unknown) =>
        err instanceof Error && err.message === "please sign in again",
    );
  } finally {
    stop();
  }
  assert.equal(left, 1);
});
