import { test } from "node:test";
import assert from "node:assert/strict";
import { onSignedOut, signedOut } from "../src/signed-out.ts";
import { api } from "../src/api.ts";
import { askChat } from "../src/chat-stream.ts";
import { fetchChatStatus } from "../src/chat-status.ts";

const realFetch = globalThis.fetch;

function useFetch(handler: typeof fetch): void {
  globalThis.fetch = handler;
}

function restoreFetch(): void {
  globalThis.fetch = realFetch;
}

test("listeners are called", () => {
  let calls = 0;
  const off = onSignedOut(() => {
    calls += 1;
  });
  try {
    signedOut();
    assert.equal(calls, 1);
  } finally {
    off();
  }
});

test("unsubscribe stops the listener", () => {
  let calls = 0;
  const off = onSignedOut(() => {
    calls += 1;
  });
  off();
  signedOut();
  assert.equal(calls, 0);
});

test("a throwing listener does not stop the next", () => {
  let called = false;
  const offFirst = onSignedOut(() => {
    throw new Error("boom");
  });
  const offSecond = onSignedOut(() => {
    called = true;
  });
  try {
    signedOut();
    assert.equal(called, true);
  } finally {
    offFirst();
    offSecond();
  }
});

test("api.projects 401 calls the listener once and still throws", async () => {
  let calls = 0;
  const off = onSignedOut(() => {
    calls += 1;
  });
  useFetch((async () => new Response(JSON.stringify({ error: "sign in first" }), { status: 401 })) as typeof fetch);
  try {
    await assert.rejects(() => api.projects());
    assert.equal(calls, 1);
  } finally {
    restoreFetch();
    off();
  }
});

test("api.signIn 401 does not call the listener", async () => {
  let calls = 0;
  const off = onSignedOut(() => {
    calls += 1;
  });
  useFetch((async () => new Response(JSON.stringify({ error: "wrong code" }), { status: 401 })) as typeof fetch);
  try {
    await assert.rejects(() => api.signIn("x"));
    assert.equal(calls, 0);
  } finally {
    restoreFetch();
    off();
  }
});

test("askChat 401 calls the listener and sends no event", async () => {
  let calls = 0;
  const events: unknown[] = [];
  const off = onSignedOut(() => {
    calls += 1;
  });
  useFetch((async () => new Response(JSON.stringify({ error: "sign in first" }), { status: 401 })) as typeof fetch);
  try {
    await askChat("hi", "c1", (event) => {
      events.push(event);
    });
    assert.equal(calls, 1);
    assert.deepEqual(events, []);
  } finally {
    restoreFetch();
    off();
  }
});

test("fetchChatStatus 401 calls the listener", async () => {
  let calls = 0;
  const off = onSignedOut(() => {
    calls += 1;
  });
  useFetch((async () => new Response("not allowed", { status: 401 })) as typeof fetch);
  try {
    const status = await fetchChatStatus();
    assert.equal(calls, 1);
    assert.equal(status.on, "unknown");
  } finally {
    restoreFetch();
    off();
  }
});

test("the app opened after its session was ended elsewhere: the device is cleared, and the page is not opened anew", async () => {
  const told: boolean[] = [];
  const off = onSignedOut((anew) => { told.push(anew); });
  const answer = (body: unknown) => useFetch(async () => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } }));
  try {
    answer({ signedIn: true });
    assert.equal((await api.session()).signedIn, true);
    assert.deepEqual(told, []);
    answer({ signedIn: false });
    assert.equal((await api.session()).signedIn, false);
    assert.deepEqual(told, [false]);
    useFetch(async () => { throw new TypeError("no network"); });
    await assert.rejects(api.session());
    assert.deepEqual(told, [false], "nothing is taken away while AGNTI can't be reached");
  } finally {
    off(); restoreFetch();
  }
});
