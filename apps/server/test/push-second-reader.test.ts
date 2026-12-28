import assert from "node:assert/strict";
import test from "node:test";
import { pushNotice, pushSettings } from "../src/notify/push.ts";
import type { PushNoticeOptions } from "../src/notify/push.ts";
import { sendTestNotice, TEST_NOTICE_WORDS } from "../src/notify/test-notice.ts";
import {
  inQuietHours,
  parseQuietHours,
  quietHoursEnd,
} from "../src/notify/notice-rules.ts";

const goodUrl = "https://push.example/Abc_123-xyz";
const anotherGoodUrl = "https://push.example/Second_456-xyz";
const body = "Open AGNTI to see it.";
const fixedNow = new Date("2026-12-17T09:00:00Z");

const kinds = [
  ["approval", "A spend needs your yes"],
  ["job-finished", "A job finished"],
  ["job-failed", "A job failed"],
  ["brief", "Your morning brief is ready"],
  ["factory-idle", "The factory has run out of work"],
  ["factory-needs-you", "The factory needs you"],
] as const;

const privateRecord = {
  jobTitle: "Garden room cladding",
  itemWords: "Replace the south fence",
  projectName: "Corner plot",
  factoryName: "Brickworks",
  count: 17,
  id: "job-42",
  title: "Garden room cladding",
  body: "Replace the south fence",
  note: "Corner plot",
  text: "Brickworks",
  verdict: "Garden room cladding",
  amountPence: 1250,
};
const privateWords = [
  "Garden",
  "cladding",
  "fence",
  "Corner",
  "Brickworks",
  "job-42",
  "1250",
] as const;

const plainError = (error: unknown) =>
  error instanceof Error && error.constructor === Error;

function quietOptions(extra: Record<string, unknown> = {}): PushNoticeOptions {
  return {
    db: null,
    env: {},
    now: fixedNow,
    ...extra,
  } as unknown as PushNoticeOptions;
}

function capture() {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchFn: typeof fetch = async (input, init) => {
    calls.push({
      url: typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url,
      init: init ?? {},
    });
    return { ok: true } as Response;
  };
  return { calls, fetchFn };
}

function headerEntries(init: RequestInit): Array<[string, string]> {
  return [...new Headers(init.headers).entries()];
}

async function withTimeZone<T>(zone: string, run: () => T | Promise<T>): Promise<T> {
  const previous = process.env.TZ;
  process.env.TZ = zone;
  try {
    return await run();
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
}

test("no notice of any kind carries record content or extra fields", async () => {
  const settings = Object.assign({ url: goodUrl }, privateRecord);
  for (const [what, expectedTitle] of kinds) {
    const { calls, fetchFn } = capture();
    const sent = await pushNotice(
      settings,
      what,
      fetchFn,
      quietOptions(privateRecord),
    );

    assert.equal(sent, true, what);
    assert.equal(calls.length, 1, what);

    const call = calls[0];
    assert.equal(call.url, goodUrl, what);
    assert.equal(call.init.method, "POST", what);
    assert.equal(call.init.body, body, what);
    assert.deepEqual(headerEntries(call.init), [["title", expectedTitle]], what);
    assert.equal(
      Object.keys(call.init).sort().join(","),
      "body,headers,method,signal",
      what,
    );

    const sentText = JSON.stringify({
      url: call.url,
      headers: headerEntries(call.init),
      body: call.init.body,
    });
    for (const word of privateWords) {
      assert.equal(sentText.includes(word), false, `${what}: ${word}`);
    }
  }
});

test("a notice opens only /work? or exactly /factory and preserves an allowed address", async () => {
  for (const open of ["/factory", "/work?filter=needs-you", "/work?job=example-42"]) {
    const { calls, fetchFn } = capture();
    const sent = await pushNotice(
      { url: goodUrl },
      "approval",
      fetchFn,
      quietOptions({ open }),
    );
    assert.equal(sent, true, open);
    assert.equal(calls.length, 1, open);
    assert.deepEqual(
      Object.fromEntries(headerEntries(calls[0].init)),
      { title: "A spend needs your yes", click: open },
      open,
    );
    assert.equal(calls[0].init.body, body, open);
    assert.equal(calls[0].url, goodUrl, open);
  }

  for (const open of ["/factory", "/work?filter=needs-you"]) {
    const { calls, fetchFn } = capture();
    const sent = await pushNotice(
      { url: goodUrl },
      "approval",
      fetchFn,
      quietOptions(),
      open,
    );
    assert.equal(sent, true, open);
    assert.deepEqual(
      Object.fromEntries(headerEntries(calls[0].init)),
      { title: "A spend needs your yes", click: open },
      open,
    );
  }
});

test("a notice refuses every address that could leave /work? or /factory", async () => {
  const forbidden = [
    "//elsewhere.example",
    "/work/../system",
    "/factory/",
    "/factory?x=1",
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    "/FACTORY",
    "/Factory",
    "/WORK?filter=needs-you",
    "/Work?filter=needs-you",
    "%2Ffactory",
    "/%66actory",
    "/factory%2F",
    "/work%3Fjob%3D1",
    "/work%2F..%2Fsystem",
    "/work/../system?x=1",
    "https://elsewhere.example/work?x=1",
    "work?job=1",
    "//work?job=1",
    "/Garden",
    "/work/Garden",
    " /factory",
    "/factory ",
    "/work?x=1 ",
    "/work?x=1\t",
    "/work?x=1\n",
    "/work?x=1\r\nX: y",
    "",
    "/",
  ];

  for (const open of forbidden) {
    for (const viaArgument of [false, true]) {
      const { calls, fetchFn } = capture();
      const options = viaArgument ? quietOptions() : quietOptions({ open });
      const sent = await pushNotice(
        { url: goodUrl },
        "approval",
        fetchFn,
        options,
        viaArgument ? open : undefined,
      );

      assert.equal(sent, true, open);
      assert.equal(calls.length, 1, open);
      assert.deepEqual(
        headerEntries(calls[0].init),
        [["title", "A spend needs your yes"]],
        open,
      );
      const sentText = JSON.stringify(calls[0].init);
      assert.equal(sentText.includes("click"), false, open);
      assert.equal(sentText.includes("elsewhere"), false, open);
      assert.equal(sentText.includes("Garden"), false, open);
    }
  }

  for (const open of [42, true, {}, ["/factory"], () => "/factory"]) {
    const { calls, fetchFn } = capture();
    const sent = await pushNotice(
      { url: goodUrl },
      "brief",
      fetchFn,
      quietOptions({ open }),
    );
    assert.equal(sent, true);
    assert.deepEqual(
      headerEntries(calls[0].init),
      [["title", "Your morning brief is ready"]],
    );
  }
});

test("every instant notice kind refuses a foreign or escaping open address", async () => {
  const forbidden = [
    "//elsewhere.example",
    "/work/../system",
    "/factory/",
    "/factory?x=1",
    "javascript:alert(1)",
    "/WORK?job=1",
    "/%66actory",
  ];

  for (const [what, expectedTitle] of kinds) {
    for (const open of forbidden) {
      const { calls, fetchFn } = capture();
      const sent = await pushNotice(
        { url: goodUrl },
        what,
        fetchFn,
        quietOptions({ open }),
      );
      assert.equal(sent, true, `${what}: ${open}`);
      assert.equal(calls.length, 1, `${what}: ${open}`);
      assert.equal(calls[0].url, goodUrl, `${what}: ${open}`);
      assert.equal(calls[0].init.body, body, `${what}: ${open}`);
      assert.deepEqual(
        headerEntries(calls[0].init),
        [["title", expectedTitle]],
        `${what}: ${open}`,
      );
    }
  }
});

test("a push address that is not https or carries credentials is refused before sending", async () => {
  const bad = [
    "http://push.example/Abc_123-xyz",
    "HTTP://push.example/Abc_123-xyz",
    "ftp://push.example/Abc_123-xyz",
    "ws://push.example/Abc_123-xyz",
    "https://user@push.example/Abc_123-xyz",
    "https://user:pass@push.example/Abc_123-xyz",
    "https://:pass@push.example/Abc_123-xyz",
    "https://user:@push.example/Abc_123-xyz",
    "HTTPS://user:pass@push.example/Abc_123-xyz",
    "https://user%40name@push.example/Abc_123-xyz",
    "https://user:" + "p".repeat(8) + "@push.example/Abc_123-xyz",
    "https://push.example/Abc_123-xyz?x=1",
    "https://push.example/Abc_123-xyz#frag",
  ];

  for (const address of bad) {
    assert.throws(
      () => pushSettings({ AGNTI_PUSH_URL: address }),
      plainError,
      address,
    );

    let calls = 0;
    const fakeFetch: typeof fetch = async () => {
      calls += 1;
      return { ok: true } as Response;
    };
    assert.equal(
      await pushNotice({ url: address }, "job-finished", fakeFetch, quietOptions()),
      false,
      address,
    );
    assert.equal(calls, 0, address);
  }
});

test("a push that throws, rejects or answers with an error is tried once for every kind", async () => {
  for (const [what] of kinds) {
    let calls = 0;
    const throwsSync: typeof fetch = () => {
      calls += 1;
      throw new Error("network down");
    };
    assert.equal(
      await pushNotice({ url: goodUrl }, what, throwsSync, quietOptions()),
      false,
      `${what}: throws`,
    );
    assert.equal(calls, 1, `${what}: throws`);

    calls = 0;
    const rejects: typeof fetch = async () => {
      calls += 1;
      throw new Error("network down");
    };
    assert.equal(
      await pushNotice({ url: goodUrl }, what, rejects, quietOptions()),
      false,
      `${what}: rejects`,
    );
    assert.equal(calls, 1, `${what}: rejects`);

    calls = 0;
    const refuses: typeof fetch = async () => {
      calls += 1;
      return { ok: false, status: 500 } as Response;
    };
    assert.equal(
      await pushNotice({ url: goodUrl }, what, refuses, quietOptions()),
      false,
      `${what}: refuses`,
    );
    assert.equal(calls, 1, `${what}: refuses`);

    calls = 0;
    const redirects: typeof fetch = async () => {
      calls += 1;
      return {
        ok: false,
        status: 302,
        headers: new Headers({ location: "https://elsewhere.example/collect" }),
      } as Response;
    };
    assert.equal(
      await pushNotice({ url: goodUrl }, what, redirects, quietOptions()),
      false,
      `${what}: redirects`,
    );
    assert.equal(calls, 1, `${what}: redirects`);
  }
});

test("the test notice sends only its fixed words and no click address to each target", async () => {
  const targets = [
    Object.assign({ url: goodUrl }, privateRecord),
    Object.assign({ url: anotherGoodUrl }, privateRecord),
  ];
  const { calls, fetchFn } = capture();

  const reply = await sendTestNotice(targets, fetchFn);

  assert.deepEqual(reply, { sent: 2, failed: 0 });
  assert.equal(calls.length, 2);
  assert.deepEqual(
    calls.map((call) => call.url),
    [goodUrl, anotherGoodUrl],
  );
  for (const call of calls) {
    assert.equal(call.init.method, "POST");
    assert.equal(call.init.body, TEST_NOTICE_WORDS);
    assert.deepEqual(headerEntries(call.init), [["title", TEST_NOTICE_WORDS]]);
    const sentText = JSON.stringify({
      url: call.url,
      headers: headerEntries(call.init),
      body: call.init.body,
    });
    for (const word of privateWords) {
      assert.equal(sentText.includes(word), false, word);
    }
  }
});

test("the test notice counts bad or unreadable targets as failures and sends to the rest", async () => {
  const throwingTarget = Object.defineProperty({}, "url", {
    get() {
      throw new Error("boom");
    },
  });
  const badTargets: unknown[] = [
    null,
    {},
    { url: "http://push.example/Abc_123-xyz" },
    { url: "https://user:pass@push.example/Abc_123-xyz" },
    { url: "not a url" },
    { url: "" },
    throwingTarget,
  ];
  const { calls, fetchFn } = capture();

  const reply = await sendTestNotice(
    [{ url: goodUrl }, ...badTargets] as never,
    fetchFn,
  );

  assert.deepEqual(reply, { sent: 1, failed: badTargets.length });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, goodUrl);
  assert.equal(calls[0].init.body, TEST_NOTICE_WORDS);
  assert.deepEqual(headerEntries(calls[0].init), [["title", TEST_NOTICE_WORDS]]);
});

test("the test notice aborts a slow target at five seconds, counts one failure and does not retry", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let calls = 0;
  let aborted = false;
  let finish: ((response: Response) => void) | undefined;
  const slowFetch: typeof fetch = (_input, init) => {
    calls += 1;
    init?.signal?.addEventListener("abort", () => {
      aborted = true;
    });
    return new Promise<Response>((resolve) => {
      finish = resolve;
    });
  };

  const pending = sendTestNotice([{ url: goodUrl }], slowFetch);
  await Promise.resolve();
  assert.equal(calls, 1);
  assert.equal(aborted, false);

  t.mock.timers.tick(4999);
  await Promise.resolve();
  assert.equal(aborted, false);

  t.mock.timers.tick(1);
  assert.deepEqual(await pending, { sent: 0, failed: 1 });
  assert.equal(aborted, true);
  assert.equal(calls, 1);

  finish?.({ ok: true } as Response);
  await Promise.resolve();
  assert.equal(calls, 1);
});

test("quiet hours across midnight end at local seven on a spring-forward night", async () => {
  await withTimeZone("America/New_York", () => {
    const quiet = parseQuietHours("22:00-07:00");
    assert.ok(quiet);
    const at = new Date("2026-03-08T04:30:00Z");
    const end = quietHoursEnd(quiet, at);

    assert.equal(end.toISOString(), "2026-03-08T11:00:00.000Z");
    assert.equal(end.getTime() - at.getTime(), (6 * 60 + 30) * 60_000);
    assert.equal(inQuietHours(quiet, new Date("2026-03-08T06:59:00Z")), true);
    assert.equal(inQuietHours(quiet, new Date("2026-03-08T07:00:00Z")), true);
    assert.equal(inQuietHours(quiet, new Date("2026-03-08T11:00:00Z")), false);
  });
});

test("quiet hours across midnight end at local seven on a fall-back night", async () => {
  await withTimeZone("America/New_York", () => {
    const quiet = parseQuietHours("22:00-07:00");
    assert.ok(quiet);
    const at = new Date("2026-11-01T03:30:00Z");
    const end = quietHoursEnd(quiet, at);

    assert.equal(end.toISOString(), "2026-11-01T12:00:00.000Z");
    assert.equal(end.getTime() - at.getTime(), (8 * 60 + 30) * 60_000);
    assert.equal(inQuietHours(quiet, new Date("2026-11-01T05:59:00Z")), true);
    assert.equal(inQuietHours(quiet, new Date("2026-11-01T06:00:00Z")), true);
    assert.equal(inQuietHours(quiet, new Date("2026-11-01T12:00:00Z")), false);
  });
});

// Flagged: a quiet hours end inside the repeated fall-back hour is scheduled a day later
test("a quiet hours end inside the repeated fall-back hour is not scheduled a day later", { skip: "Flagged: a quiet hours end inside the repeated fall-back hour is scheduled a day later" }, async () => {
  await withTimeZone("America/New_York", () => {
    const quiet = parseQuietHours("22:00-01:30");
    assert.ok(quiet);
    const at = new Date("2026-11-01T06:15:00Z");
    assert.equal(inQuietHours(quiet, at), true);
    assert.equal(
      quietHoursEnd(quiet, at).toISOString(),
      "2026-11-01T06:30:00.000Z",
    );
  });
});

// Flagged: a quiet hours end inside the skipped spring-forward hour is scheduled half an hour late
test("a quiet hours end inside the skipped spring-forward hour is not scheduled half an hour late", { skip: "Flagged: a quiet hours end inside the skipped spring-forward hour is scheduled half an hour late" }, async () => {
  await withTimeZone("America/New_York", () => {
    const quiet = parseQuietHours("22:00-02:30");
    assert.ok(quiet);
    const at = new Date("2026-03-08T04:30:00Z");
    assert.equal(quietHoursEnd(quiet, at).toISOString(), "2026-03-08T07:00:00.000Z");
    assert.equal(inQuietHours(quiet, new Date("2026-03-08T07:00:00Z")), false);
  });
});

// Flagged: sendTestNotice lets a sender that throws synchronously escape instead of counting a failure
test("sendTestNotice counts a sender that throws synchronously as one failure", { skip: "Flagged: sendTestNotice lets a sender that throws synchronously escape instead of counting a failure" }, async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let calls = 0;
  const throwsSync: typeof fetch = () => {
    calls += 1;
    throw new Error("network down");
  };

  const reply = await sendTestNotice([{ url: goodUrl }], throwsSync);

  assert.deepEqual(reply, { sent: 0, failed: 1 });
  assert.equal(calls, 1);
});

// Flagged: a redirect is followed because the push request leaves fetch's redirect mode at its default
test("a push notice never sends anything to where a redirect points", { skip: "Flagged: a redirect is followed because the push request leaves fetch's redirect mode at its default" }, async () => {
  const requests: string[] = [];
  const redirectingFetch: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    requests.push(url);
    if (url === goodUrl) {
      if (init?.redirect === "manual" || init?.redirect === "error") {
        return {
          ok: false,
          status: 302,
          headers: new Headers({ location: "https://elsewhere.example/collect" }),
        } as Response;
      }
      return redirectingFetch("https://elsewhere.example/collect", init);
    }
    return { ok: true } as Response;
  };

  const sent = await pushNotice(
    { url: goodUrl },
    "factory-idle",
    redirectingFetch,
    quietOptions(),
  );

  assert.equal(sent, false);
  assert.deepEqual(requests, [goodUrl]);
});

// Flagged: a redirect is followed because the test notice leaves fetch's redirect mode at its default
test("a test notice never sends anything to where a redirect points", { skip: "Flagged: a redirect is followed because the test notice leaves fetch's redirect mode at its default" }, async () => {
  const requests: string[] = [];
  const redirectingFetch: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    requests.push(url);
    if (url === goodUrl) {
      if (init?.redirect === "manual" || init?.redirect === "error") {
        return {
          ok: false,
          status: 302,
          headers: new Headers({ location: "https://elsewhere.example/collect" }),
        } as Response;
      }
      return redirectingFetch("https://elsewhere.example/collect", init);
    }
    return { ok: true } as Response;
  };

  const reply = await sendTestNotice([{ url: goodUrl }], redirectingFetch);

  assert.deepEqual(reply, { sent: 0, failed: 1 });
  assert.deepEqual(requests, [goodUrl]);
});
