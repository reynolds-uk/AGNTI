import assert from "node:assert/strict";
import test from "node:test";

import { pushNotice, pushSettings } from "../src/notify/push.ts";

const goodUrl = "https://push.example/Abc_123-xyz";
const body = "Open AGNTI to see it.";

const plainError = (error: unknown) =>
  error instanceof Error && error.constructor === Error;

test("with no phone registered, push is off and nothing is sent", async () => {
  assert.equal(pushSettings({}), null);
  assert.equal(pushSettings({ AGNTI_PUSH_URL: "" }), null);
  assert.equal(pushSettings({ AGNTI_PUSH_URL: undefined }), null);

  const settings = pushSettings({});
  let calls = 0;
  if (settings) {
    await pushNotice(settings, "approval", async () => {
      calls += 1;
      return { ok: true } as Response;
    });
  }
  assert.equal(calls, 0);
});

// Fault: a missing or wrongly shaped environment used to throw a TypeError instead of answering no setting.
test("a missing or wrongly shaped environment means no push setting", () => {
  assert.equal(pushSettings(null), null);
  assert.equal(pushSettings(undefined), null);
  assert.equal(pushSettings("AGNTI_PUSH_URL" as never), null);
  assert.equal(pushSettings(42 as never), null);
  assert.equal(pushSettings([] as never), null);
});

// Fault: push settings used to read an inherited AGNTI_PUSH_URL instead of only an own setting.
test("push settings read only an own AGNTI_PUSH_URL key and ignore other key names", () => {
  const inherited = Object.create({ AGNTI_PUSH_URL: goodUrl }) as Record<
    string,
    string
  >;
  assert.equal(pushSettings(inherited), null);

  const odd = JSON.parse(
    `{"__proto__":${JSON.stringify(goodUrl)},"toString":${JSON.stringify(goodUrl)}}`,
  ) as Record<string, string>;
  assert.equal(pushSettings(odd), null);
  assert.deepEqual(pushSettings({ AGNTI_PUSH_URL: goodUrl, extra: "ignored" }), {
    url: goodUrl,
  });
});

// Fault: malformed addresses with a missing slash, dot segments or a backslash used to pass as one https topic path.
test("malformed https addresses and altered paths are refused with a plain error", () => {
  const bad = [
    "https:push.example/abcdefgh",
    "https:/push.example/abcdefgh",
    "https:///push.example/abcdefgh",
    "https://push.example/../abcdefgh",
    "https://push.example/./abcdefgh",
    "https://push.example/a/../abcdefgh",
    "https://push.example/%2e%2e/abcdefgh",
    "https://push.example\\evil.com/abcdefgh",
    "https://push.example/abcdefgh\\",
    "https://push.example//abcdefgh",
  ];
  for (const address of bad) {
    assert.throws(
      () => pushSettings({ AGNTI_PUSH_URL: address }),
      plainError,
      address,
    );
  }
});

test("the smallest and largest topic paths are accepted and one character past the largest is refused", () => {
  const shortest = "https://push.example/" + "a".repeat(8);
  const longest = "https://push.example/" + "A_b-0123".repeat(8);

  assert.deepEqual(pushSettings({ AGNTI_PUSH_URL: shortest }), {
    url: shortest,
  });
  assert.deepEqual(pushSettings({ AGNTI_PUSH_URL: longest }), {
    url: longest,
  });
  assert.throws(
    () =>
      pushSettings({
        AGNTI_PUSH_URL: "https://push.example/" + "a".repeat(7),
      }),
    plainError,
  );
  assert.throws(
    () =>
      pushSettings({
        AGNTI_PUSH_URL: "https://push.example/" + "a".repeat(65),
      }),
    plainError,
  );
});

test("a topic path with quotes, emoji or non-English letters is refused", () => {
  const bad = [
    'https://push.example/abc"defgh',
    "https://push.example/abc'defgh",
    "https://push.example/abc😀defgh",
    "https://push.example/cafédefgh",
    "https://push.example/日本語abcdefgh",
  ];
  for (const address of bad) {
    assert.throws(
      () => pushSettings({ AGNTI_PUSH_URL: address }),
      plainError,
      address,
    );
  }
});

test("a push setting value that is not text is refused with a plain error", () => {
  for (const value of [42, true, {}, [], null, Symbol("x")]) {
    assert.throws(
      () => pushSettings({ AGNTI_PUSH_URL: value as never }),
      plainError,
    );
  }
});

test("whitespace around or inside the push address is refused with a plain error", () => {
  const bad = [
    " " + goodUrl,
    goodUrl + " ",
    goodUrl + "\n",
    "https://push.example/abc\tdefgh",
    "https://push.example/abcdefgh\u00a0",
  ];
  for (const address of bad) {
    assert.throws(
      () => pushSettings({ AGNTI_PUSH_URL: address }),
      plainError,
      address,
    );
  }
});

test("a push address with credentials, a query or a fragment is refused", () => {
  const bad = [
    "https://@push.example/abcdefgh",
    "https://user@push.example/abcdefgh",
    "https://user:pass@push.example/abcdefgh",
    "https://push.example/abcdefgh?x=1",
    "https://push.example/abcdefgh?",
    "https://push.example/abcdefgh#frag",
    "https://push.example/abcdefgh#",
  ];
  for (const address of bad) {
    assert.throws(
      () => pushSettings({ AGNTI_PUSH_URL: address }),
      plainError,
      address,
    );
  }
});

test("push settings give the same answer on repeated calls", () => {
  const env = { AGNTI_PUSH_URL: goodUrl };
  const first = pushSettings(env);
  const second = pushSettings(env);

  assert.deepEqual(first, { url: goodUrl });
  assert.deepEqual(second, { url: goodUrl });
  assert.notEqual(first, second);
  if (first) first.url = "https://push.example/Changed_123";
  assert.deepEqual(pushSettings(env), { url: goodUrl });
});

test("an unknown notice kind returns false and sends nothing", async () => {
  const bad = ["", "unknown", "APPROVAL", " approval", "approval ", 1, true, {}, []];

  for (const what of bad) {
    let calls = 0;
    const fakeFetch: typeof fetch = async () => {
      calls += 1;
      return { ok: true } as Response;
    };
    assert.equal(
      await pushNotice({ url: goodUrl }, what as never, fakeFetch),
      false,
    );
    assert.equal(calls, 0);
  }
});

// Fault: a notice kind that was not text could run its own toString and throw before the safe false answer.
test("a notice kind object that throws when turned into text gives false without throwing", async () => {
  const what = {
    toString() {
      throw new Error("boom");
    },
  };
  let calls = 0;
  const fakeFetch: typeof fetch = async () => {
    calls += 1;
    return { ok: true } as Response;
  };

  assert.equal(
    await pushNotice({ url: goodUrl }, what as never, fakeFetch),
    false,
  );
  assert.equal(calls, 0);
});

// Fault: notice kinds named like object prototype members used to find a function title and send a bogus notice.
test("object prototype names used as a notice kind are not real notice kinds", async () => {
  const names = [
    "toString",
    "__proto__",
    "constructor",
    "hasOwnProperty",
    "valueOf",
    "isPrototypeOf",
    "propertyIsEnumerable",
    "toLocaleString",
  ];

  for (const what of names) {
    let calls = 0;
    const fakeFetch: typeof fetch = async () => {
      calls += 1;
      return { ok: true } as Response;
    };
    assert.equal(
      await pushNotice({ url: goodUrl }, what as never, fakeFetch),
      false,
      what,
    );
    assert.equal(calls, 0, what);
  }
});

// Fault: a notice with a missing field or an invalid address used to call the push service instead of answering false.
test("wrong or missing notice settings give false and never call the push service", async () => {
  const bad: unknown[] = [
    null,
    undefined,
    {},
    [],
    "not an object",
    42,
    { url: null },
    { url: 42 },
    { url: "" },
    { url: "not a url" },
    { url: "http://push.example/abcdefgh" },
    { url: goodUrl + "?x=1" },
    { url: "https://push.example/../abcdefgh" },
    Object.defineProperty({}, "url", {
      get() {
        throw new Error("boom");
      },
    }),
  ];

  for (const settings of bad) {
    let calls = 0;
    const fakeFetch: typeof fetch = async () => {
      calls += 1;
      return { ok: true } as Response;
    };
    assert.equal(
      await pushNotice(settings as never, "approval", fakeFetch),
      false,
    );
    assert.equal(calls, 0);
  }
});

test("a missing or non-callable push sender gives false without throwing", async () => {
  for (const fetchFn of [null, 42, {}, "fetch", []]) {
    assert.equal(
      await pushNotice({ url: goodUrl }, "approval", fetchFn as never),
      false,
    );
  }
});

test("a push service that throws or rejects gives false", async () => {
  const throwsSync: typeof fetch = () => {
    throw new Error("network down");
  };
  const rejects: typeof fetch = async () => {
    throw new Error("network down");
  };
  const kinds = ["approval", "job-finished", "job-failed", "brief"] as const;

  for (const what of kinds) {
    assert.equal(await pushNotice({ url: goodUrl }, what, throwsSync), false);
    assert.equal(await pushNotice({ url: goodUrl }, what, rejects), false);
  }
});

test("a push service that refuses gives false for every non-ok answer", async () => {
  const answers: unknown[] = [
    { ok: false, status: 400 },
    { ok: false, status: 401 },
    { ok: false, status: 404 },
    { ok: false, status: 429 },
    { ok: false, status: 500 },
    { ok: false, status: 503 },
    {},
    { ok: null },
    { ok: 0 },
  ];

  for (const answer of answers) {
    const fakeFetch: typeof fetch = async () => answer as Response;
    assert.equal(
      await pushNotice({ url: goodUrl }, "job-failed", fakeFetch),
      false,
    );
  }
});

test("a push service that answers nonsense never counts as success", async () => {
  const answers: unknown[] = [
    null,
    undefined,
    0,
    1,
    42,
    "",
    "ok",
    true,
    false,
    [],
    [true],
    { ok: 1 },
    { ok: "true" },
    { ok: {} },
    { ok: [] },
  ];

  for (const answer of answers) {
    const fakeFetch: typeof fetch = async () => answer as Response;
    assert.equal(
      await pushNotice({ url: goodUrl }, "approval", fakeFetch),
      false,
    );
  }

  const throwsOnOk = Object.defineProperty({}, "ok", {
    get() {
      throw new Error("boom");
    },
  });
  const throwingFetch: typeof fetch = async () => throwsOnOk as Response;
  assert.equal(
    await pushNotice({ url: goodUrl }, "approval", throwingFetch),
    false,
  );

  const okFetch: typeof fetch = async () =>
    ({ ok: true, status: 201 }) as Response;
  assert.equal(await pushNotice({ url: goodUrl }, "approval", okFetch), true);
});

test("a push service that never answers is aborted at the timeout and gives false", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let aborted = false;
  let finish: ((response: Response) => void) | undefined;
  const slowFetch: typeof fetch = (_input, init) => {
    init?.signal?.addEventListener("abort", () => {
      aborted = true;
    });
    return new Promise<Response>((resolve) => {
      finish = resolve;
    });
  };

  let settled = false;
  const pending = pushNotice({ url: goodUrl }, "approval", slowFetch).then(
    (value) => {
      settled = true;
      return value;
    },
  );
  await Promise.resolve();
  assert.equal(settled, false);

  t.mock.timers.tick(4999);
  await Promise.resolve();
  assert.equal(settled, false);
  assert.equal(aborted, false);

  t.mock.timers.tick(1);
  assert.equal(await pending, false);
  assert.equal(aborted, true);
  assert.equal(settled, true);
  finish?.({ ok: true } as Response);
});

test("twenty notices in a row give the same answer and send the same request", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), init: init ?? {} });
    return { ok: true } as Response;
  };

  for (let i = 0; i < 20; i++) {
    assert.equal(await pushNotice({ url: goodUrl }, "approval", fakeFetch), true);
  }

  assert.equal(calls.length, 20);
  for (const call of calls) {
    assert.equal(call.url, goodUrl);
    assert.equal(call.init.method, "POST");
    assert.equal(call.init.body, body);
    const headers = new Headers(call.init.headers);
    assert.deepEqual([...headers.entries()], [
      ["title", "A spend needs your yes"],
    ]);
  }
});

test("a notice never carries note text, a job result or money from its surroundings", async () => {
  const privateText = 'Garden "cladding" 12.50 Café ☕ 日本語 job result';
  const kinds = [
    ["approval", "A spend needs your yes"],
    ["job-finished", "A job finished"],
    ["job-failed", "A job failed"],
    ["brief", "Your morning brief is ready"],
  ] as const;

  for (const [what, title] of kinds) {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fakeFetch: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), init: init ?? {} });
      return { ok: true } as Response;
    };
    const settings = Object.assign(
      { url: goodUrl },
      {
        note: privateText,
        text: privateText,
        result: privateText,
        verdict: privateText,
        amountPence: 1250,
        amount: "£12.50",
        title: privateText,
        body: privateText,
      },
    );

    assert.equal(await pushNotice(settings, what, fakeFetch), true);
    assert.equal(calls.length, 1);
    const call = calls[0];
    const headers = Object.fromEntries(
      new Headers(call.init.headers).entries(),
    );
    assert.deepEqual(Object.keys(headers), ["title"]);
    assert.equal(headers.title, title);
    assert.equal(call.init.body, body);
    assert.equal(
      Object.keys(call.init).sort().join(","),
      "body,headers,method,redirect,signal",
    );
    assert.equal(call.init.redirect, "error");

    const sent = JSON.stringify({
      url: call.url,
      headers,
      body: call.init.body,
    });
    for (const word of [
      "Garden",
      "cladding",
      "12.50",
      "£12.50",
      "Café",
      "日本語",
      "job result",
      "note",
      "verdict",
    ]) {
      assert.equal(sent.includes(word), false, word);
    }
  }
});

test("every notice title and body stays within the size a phone shows", async () => {
  const kinds = [
    ["approval", "A spend needs your yes"],
    ["job-finished", "A job finished"],
    ["job-failed", "A job failed"],
    ["brief", "Your morning brief is ready"],
  ] as const;

  for (const [what, expectedTitle] of kinds) {
    const calls: Array<{ init: RequestInit }> = [];
    const fakeFetch: typeof fetch = async (_input, init) => {
      calls.push({ init: init ?? {} });
      return { ok: true } as Response;
    };
    assert.equal(await pushNotice({ url: goodUrl }, what, fakeFetch), true);

    const headers = new Headers(calls[0].init.headers);
    const title = headers.get("Title") ?? "";
    const text = String(calls[0].init.body ?? "");
    assert.equal(title, expectedTitle);
    assert.ok(title.length > 0 && title.length <= 64);
    assert.equal(/[\r\n]/.test(title), false);
    assert.ok(new TextEncoder().encode(text).length <= 4096);
    assert.equal(/[\r\n]/.test(text), false);
  }
});
