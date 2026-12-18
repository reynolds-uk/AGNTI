import assert from "node:assert/strict";
import test from "node:test";

import { pushNotice, pushSettings } from "../src/notify/push.ts";

const goodUrl = "https://push.example/Abc_123-xyz";

test("push settings are off when the address is missing or empty", () => {
  assert.equal(pushSettings({}), null);
  assert.equal(pushSettings({ AGNTI_PUSH_URL: "" }), null);
});

test("push settings accept a good https topic address", () => {
  assert.deepEqual(pushSettings({ AGNTI_PUSH_URL: goodUrl }), {
    url: goodUrl,
  });
});

test("push settings reject every bad address", () => {
  const bad = [
    "not a url",
    "http://push.example/abcdefgh",
    "https://push.example/",
    "https://push.example",
    "https://push.example/short",
    "https://push.example/" + "a".repeat(65),
    "https://push.example/bad.topic",
    "https://push.example/bad topic",
    "https://push.example/one/two",
    "https://user@push.example/abcdefgh",
    "https://user:pass@push.example/abcdefgh",
    "https://push.example/abcdefgh?x=1",
    "https://push.example/abcdefgh#frag",
    "https://push.example/abcdefgh?",
    "https://push.example/abcdefgh#",
  ];

  for (const address of bad) {
    assert.throws(
      () => pushSettings({ AGNTI_PUSH_URL: address }),
      (error: unknown) =>
        error instanceof Error && error.constructor === Error,
      address,
    );
  }
});

const kinds = [
  ["approval", "A spend needs your yes"],
  ["job-finished", "A job finished"],
  ["job-failed", "A job failed"],
  ["brief", "Your morning brief is ready"],
] as const;

for (const [what, title] of kinds) {
  test(`${what} sends its fixed title and nothing else`, async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fakeFetch: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), init: init ?? {} });
      return { ok: true } as Response;
    };

    const sent = await pushNotice({ url: goodUrl }, what, fakeFetch);

    assert.equal(sent, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, goodUrl);
    assert.equal(calls[0].init.method, "POST");
    assert.equal(calls[0].init.body, "Open AGNTI to see it.");

    const headers = new Headers(calls[0].init.headers);
    assert.equal(headers.get("Title"), title);
    assert.deepEqual([...headers.keys()], ["title"]);
  });
}

test("a failing fetch gives false", async () => {
  const failingFetch: typeof fetch = async () => {
    throw new Error("network down");
  };
  assert.equal(
    await pushNotice({ url: goodUrl }, "approval", failingFetch),
    false,
  );
});

test("a refused response gives false", async () => {
  const refusedFetch: typeof fetch = async () =>
    ({ ok: false } as Response);
  assert.equal(
    await pushNotice({ url: goodUrl }, "job-failed", refusedFetch),
    false,
  );
});

test("a slow fetch gives false", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let aborted = false;
  const slowFetch: typeof fetch = (_input, init) => {
    init?.signal?.addEventListener("abort", () => {
      aborted = true;
    });
    return new Promise<Response>(() => {});
  };

  const pending = pushNotice({ url: goodUrl }, "job-finished", slowFetch);
  t.mock.timers.tick(5000);

  assert.equal(await pending, false);
  assert.equal(aborted, true);
});
