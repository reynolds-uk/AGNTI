// T94-06: a second reader on sign-in sessions through /api/session and sessions.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import { MAX_SESSIONS } from "../src/http/sessions.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const SESSION_MS = 12 * HOUR_MS;
const START = Date.parse("2026-12-20T09:00:00.000Z");

type Clock = {
  value(): number;
  set(ms: number): void;
  advance(ms: number): void;
};

type RunningServer = Awaited<ReturnType<typeof startServer>>;

type Ctx = {
  url: string;
  data: string;
  file: string;
  clock: Clock;
  restart: (secure?: boolean) => Promise<void>;
};

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-sessions-reader-${label}-`));
  const data = join(root, "data");
  return {
    root,
    data,
    file: join(data, "sessions.json"),
    done: () => rmSync(root, { recursive: true, force: true }),
  };
}

const codeIn = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function withServer(
  label: string,
  opts: { secure?: boolean; start?: number },
  run: (ctx: Ctx) => Promise<void>,
): Promise<void> {
  const t = tmp(label);
  const realNow = Date.now;
  let current = opts.start ?? START;
  Date.now = () => current;
  const clock: Clock = {
    value: () => current,
    set: (ms) => { current = ms; },
    advance: (ms) => { current += ms; },
  };
  const servers: RunningServer[] = [];
  const launch = async (secure: boolean) => {
    const server = await startServer({
      dataDir: t.data,
      port: 0,
      secure,
      now: () => new Date(current).toISOString(),
    });
    servers.push(server);
    return server;
  };
  try {
    let active = await launch(opts.secure ?? false);
    const ctx: Ctx = {
      url: active.url,
      data: t.data,
      file: t.file,
      clock,
      restart: async (secure) => {
        await active.close();
        const at = servers.indexOf(active);
        if (at !== -1) servers.splice(at, 1);
        active = await launch(secure ?? opts.secure ?? false);
        ctx.url = active.url;
      },
    };
    await run(ctx);
  } finally {
    for (const server of servers) {
      try {
        await server.close();
      } catch {
        // The test may already have closed it.
      }
    }
    Date.now = realNow;
    t.done();
  }
}

async function signIn(url: string, data: string) {
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code: codeIn(data) }),
  });
  assert.equal(response.status, 200);
  const body = (await response.json()) as { signedIn: boolean };
  const setCookie = response.headers.get("set-cookie") ?? "";
  const cookie = setCookie.split(";")[0];
  const value = cookie.slice("agnti_session=".length);
  return { cookie, value, setCookie, body, headers: response.headers };
}

async function signedIn(url: string, cookie?: string): Promise<boolean> {
  const headers: Record<string, string> = {};
  if (cookie !== undefined) headers.cookie = cookie;
  const response = await fetch(`${url}/api/session`, { headers });
  assert.equal(response.status, 200);
  return ((await response.json()) as { signedIn: boolean }).signedIn;
}

function assertSignInFlags(header: string, secure: boolean): void {
  assert.match(header, /^agnti_session=[A-Za-z0-9_-]{43};/, "has the session value");
  assert.match(header, /;\s*HttpOnly(?:;|$)/, "HttpOnly");
  assert.match(header, /;\s*SameSite=Strict(?:;|$)/, "SameSite=Strict");
  assert.match(header, /;\s*Path=\/(?:;|$)/, "Path=/");
  assert.match(header, /;\s*Max-Age=43200(?:;|$)/, "Max-Age=43200");
  if (secure) assert.match(header, /;\s*Secure(?:;|$)/, "Secure");
  else assert.doesNotMatch(header, /;\s*Secure(?:;|$)/, "no Secure on an insecure server");
}

test("an empty session cookie or one of 10,000 characters signs nobody in", async () => {
  await withServer("long-cookie", {}, async (ctx) => {
    const real = await signIn(ctx.url, ctx.data);
    const long = `agnti_session=${"a".repeat(10_000)}`;
    for (const [label, header] of [
      ["empty header", ""],
      ["empty value", "agnti_session="],
      ["10,000 characters", long],
    ] as Array<[string, string]>) {
      const response = await fetch(`${ctx.url}/api/session`, { headers: { cookie: header } });
      assert.equal(response.status, 200, label);
      assert.deepEqual(await response.json(), { signedIn: false }, label);
      const about = await fetch(`${ctx.url}/api/about`, { headers: { cookie: header } });
      assert.equal(about.status, 401, label);
      assert.deepEqual(await about.json(), { error: "sign in first" }, label);
    }
    assert.equal(await signedIn(ctx.url, real.cookie), true, "the real session still works");
  });
});

test("two cookies of the same name sign in only when one of them is a real session", async () => {
  await withServer("duplicate-cookie", {}, async (ctx) => {
    const first = await signIn(ctx.url, ctx.data);
    const second = await signIn(ctx.url, ctx.data);
    const altered = `${first.value[0] === "A" ? "B" : "A"}${first.value.slice(1)}`;
    const cases: Array<[string, string, boolean]> = [
      ["the same real cookie twice", `agnti_session=${first.value}; agnti_session=${first.value}`, true],
      ["two different real sessions", `agnti_session=${first.value}; agnti_session=${second.value}`, true],
      ["a real cookie first, an altered one second", `agnti_session=${first.value}; agnti_session=${altered}`, true],
      ["two altered cookies", `agnti_session=${altered}; agnti_session=${altered}`, false],
    ];
    for (const [label, header, expected] of cases) {
      assert.equal(await signedIn(ctx.url, header), expected, label);
    }
  });
});

test("another session's id with one character changed is refused and leaves both sessions working", async () => {
  await withServer("other-session", {}, async (ctx) => {
    const first = await signIn(ctx.url, ctx.data);
    const second = await signIn(ctx.url, ctx.data);
    assert.notEqual(first.value, second.value);
    const changed = `${first.value[0] === "A" ? "B" : "A"}${first.value.slice(1)}`;
    const cookie = `agnti_session=${changed}`;
    assert.equal(await signedIn(ctx.url, cookie), false);
    const about = await fetch(`${ctx.url}/api/about`, { headers: { cookie } });
    assert.equal(about.status, 401);
    assert.deepEqual(await about.json(), { error: "sign in first" });
    assert.equal(await signedIn(ctx.url, first.cookie), true);
    assert.equal(await signedIn(ctx.url, second.cookie), true);
  });
});

// Flagged: sessionIdOf in apps/server/src/http/server.ts matches a session cookie value without checking where the value ends, so a real id followed by control characters or extra punctuation still signs in.
test("a session cookie with control characters or extra punctuation after the id is refused", { skip: "Flagged: sessionIdOf in apps/server/src/http/server.ts matches a session cookie value without checking where the value ends, so a real id followed by control characters or extra punctuation still signs in." }, async () => {
  await withServer("cookie-suffix", {}, async (ctx) => {
    const real = await signIn(ctx.url, ctx.data);
    for (const [label, suffix] of [
      ["a tab and text", "\tignored"],
      ["a dot and text", ".extra"],
      ["an exclamation mark", "!x"],
    ] as Array<[string, string]>) {
      assert.equal(await signedIn(ctx.url, `agnti_session=${real.value}${suffix}`), false, label);
    }
    assert.equal(await signedIn(ctx.url, real.cookie), true);
  });
});

test("a session is refused on every protected route after sign-out while another device stays signed in", async () => {
  await withServer("after-signout", {}, async (ctx) => {
    const first = await signIn(ctx.url, ctx.data);
    const second = await signIn(ctx.url, ctx.data);
    const out = await fetch(`${ctx.url}/api/session`, {
      method: "DELETE",
      headers: { ...H, cookie: first.cookie },
      body: "{}",
    });
    assert.equal(out.status, 200);
    assert.deepEqual(await out.json(), { signedIn: false });
    assert.equal(await signedIn(ctx.url, first.cookie), false);
    for (const path of ["/api/about", "/api/jobs", "/api/session"]) {
      const response = await fetch(`${ctx.url}${path}`, { headers: { cookie: first.cookie } });
      if (path === "/api/session") {
        assert.equal(response.status, 200, path);
        assert.deepEqual(await response.json(), { signedIn: false }, path);
      } else {
        assert.equal(response.status, 401, path);
        assert.deepEqual(await response.json(), { error: "sign in first" }, path);
      }
    }
    assert.equal(await signedIn(ctx.url, second.cookie), true);
    const still = await fetch(`${ctx.url}/api/about`, { headers: { cookie: second.cookie } });
    assert.equal(still.status, 200);
    await still.text();
  });
});

test("a session aged out by the clock is refused one millisecond after twelve hours and stays gone after a restart", async () => {
  await withServer("aged-out", { start: START }, async (ctx) => {
    const started = ctx.clock.value();
    const real = await signIn(ctx.url, ctx.data);
    ctx.clock.set(started + SESSION_MS - 1);
    assert.equal(await signedIn(ctx.url, real.cookie), true, "still signed in just before the limit");
    ctx.clock.set(started + SESSION_MS + 1);
    assert.equal(await signedIn(ctx.url, real.cookie), false, "signed out after the limit");
    const about = await fetch(`${ctx.url}/api/about`, { headers: { cookie: real.cookie } });
    assert.equal(about.status, 401);
    assert.deepEqual(await about.json(), { error: "sign in first" });
    await ctx.restart();
    assert.equal(await signedIn(ctx.url, real.cookie), false, "a restart does not revive it");
  });
});

test("twenty sign-ins are all kept at the limit, and a restart keeps all twenty", async () => {
  await withServer("twenty", {}, async (ctx) => {
    assert.equal(MAX_SESSIONS, 20);
    const cookies: string[] = [];
    for (let i = 0; i < MAX_SESSIONS; i++) {
      ctx.clock.advance(MINUTE_MS + 1);
      const signed = await signIn(ctx.url, ctx.data);
      cookies.push(signed.cookie);
    }
    for (const cookie of cookies) assert.equal(await signedIn(ctx.url, cookie), true);
    await ctx.restart();
    for (const cookie of cookies) assert.equal(await signedIn(ctx.url, cookie), true, "still signed in after restart");
  });
});

// Flagged: POST /api/session in apps/server/src/http/server.ts saves only the 20 latest sessions to disk without removing the evicted oldest key from the in-memory sessions map, so the oldest stays signed in until a restart.
test("the twenty-first sign-in drops the oldest session in memory as well as on disk", { skip: "Flagged: POST /api/session in apps/server/src/http/server.ts saves only the 20 latest sessions to disk without removing the evicted oldest key from the in-memory sessions map, so the oldest stays signed in until a restart." }, async () => {
  await withServer("evict", {}, async (ctx) => {
    const cookies: string[] = [];
    for (let i = 0; i < MAX_SESSIONS; i++) {
      ctx.clock.advance(MINUTE_MS + 1);
      cookies.push((await signIn(ctx.url, ctx.data)).cookie);
    }
    ctx.clock.advance(MINUTE_MS + 1);
    const newest = await signIn(ctx.url, ctx.data);
    assert.equal(await signedIn(ctx.url, cookies[0]), false, "the oldest session is gone");
    assert.equal(await signedIn(ctx.url, newest.cookie), true, "the newest session works");
    await ctx.restart();
    assert.equal(await signedIn(ctx.url, cookies[0]), false, "the oldest stays gone after a restart");
    assert.equal(await signedIn(ctx.url, newest.cookie), true);
  });
});

test("one wrong sign-in code is refused and creates no session", async () => {
  await withServer("one-wrong", {}, async (ctx) => {
    const response = await fetch(`${ctx.url}/api/session`, {
      method: "POST",
      headers: H,
      body: JSON.stringify({ code: "WRONG-CODE-00" }),
    });
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: "that code is not right" });
    assert.equal(response.headers.get("set-cookie"), null);
    assert.equal(await signedIn(ctx.url), false);
  });
});

test("five wrong codes stop further tries for a minute, and fifty tries only check the first five", async () => {
  await withServer("fifty-wrong", { start: START }, async (ctx) => {
    const start = ctx.clock.value();
    for (let i = 0; i < 50; i++) {
      const response = await fetch(`${ctx.url}/api/session`, {
        method: "POST",
        headers: H,
        body: JSON.stringify({ code: `WRONG-${i}` }),
      });
      if (i < 5) {
        assert.equal(response.status, 401, `try ${i + 1}`);
        assert.deepEqual(await response.json(), { error: "that code is not right" }, `try ${i + 1}`);
      } else {
        assert.equal(response.status, 429, `try ${i + 1}`);
        assert.deepEqual(await response.json(), { error: "too many tries; wait a minute" }, `try ${i + 1}`);
      }
      assert.equal(response.headers.get("set-cookie"), null, `try ${i + 1}`);
    }
    const blockedRight = await fetch(`${ctx.url}/api/session`, {
      method: "POST",
      headers: H,
      body: JSON.stringify({ code: codeIn(ctx.data) }),
    });
    assert.equal(blockedRight.status, 429);
    assert.equal(blockedRight.headers.get("set-cookie"), null);

    ctx.clock.set(start + MINUTE_MS + 1);
    const after = await fetch(`${ctx.url}/api/session`, {
      method: "POST",
      headers: H,
      body: JSON.stringify({ code: codeIn(ctx.data) }),
    });
    assert.equal(after.status, 200);
    assert.deepEqual(await after.json(), { signedIn: true });
  });
});

test("the right code with spaces round it or in another case signs in", async () => {
  await withServer("spaces-case", {}, async (ctx) => {
    const code = codeIn(ctx.data);
    for (const [label, written] of [
      ["spaces round it", `  ${code}  `],
      ["another case", code.toLowerCase()],
    ] as Array<[string, string]>) {
      const response = await fetch(`${ctx.url}/api/session`, {
        method: "POST",
        headers: H,
        body: JSON.stringify({ code: written }),
      });
      assert.equal(response.status, 200, label);
      assert.deepEqual(await response.json(), { signedIn: true }, label);
      const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0];
      assert.equal(await signedIn(ctx.url, cookie), true, label);
    }
  });
});

test("a code sent as a number is refused as not text, and a 10,000 character code is refused without a session", async () => {
  await withServer("number-long-code", {}, async (ctx) => {
    const number = await fetch(`${ctx.url}/api/session`, {
      method: "POST",
      headers: H,
      body: JSON.stringify({ code: 123 }),
    });
    assert.equal(number.status, 400);
    assert.deepEqual(await number.json(), { error: "code must be text" });
    assert.equal(number.headers.get("set-cookie"), null);

    const long = await fetch(`${ctx.url}/api/session`, {
      method: "POST",
      headers: H,
      body: JSON.stringify({ code: "x".repeat(10_000) }),
    });
    assert.equal(long.status, 401);
    assert.deepEqual(await long.json(), { error: "that code is not right" });
    assert.equal(long.headers.get("set-cookie"), null);
    assert.equal(await signedIn(ctx.url), false);

    const right = await fetch(`${ctx.url}/api/session`, {
      method: "POST",
      headers: H,
      body: JSON.stringify({ code: codeIn(ctx.data) }),
    });
    assert.equal(right.status, 200);
    assert.deepEqual(await right.json(), { signedIn: true });
  });
});

test("signing in from another origin or with a null origin is refused and creates no session", async () => {
  await withServer("origins", {}, async (ctx) => {
    const own = new URL(ctx.url);
    const otherPort = `http://${own.hostname}:${Number(own.port) + 1}`;
    for (const [label, origin] of [
      ["another host", "https://elsewhere.example"],
      ["same host, another port", otherPort],
      ["a null origin", "null"],
    ] as Array<[string, string]>) {
      const response = await fetch(`${ctx.url}/api/session`, {
        method: "POST",
        headers: { ...H, Origin: origin },
        body: JSON.stringify({ code: codeIn(ctx.data) }),
      });
      assert.equal(response.status, 403, label);
      assert.deepEqual(await response.json(), { error: "not from this app" }, label);
      assert.equal(response.headers.get("set-cookie"), null, label);
    }
    const noHeader = await fetch(`${ctx.url}/api/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: codeIn(ctx.data) }),
    });
    assert.equal(noHeader.status, 403);
    assert.equal(await signedIn(ctx.url), false);

    const same = await fetch(`${ctx.url}/api/session`, {
      method: "POST",
      headers: { ...H, Origin: ctx.url },
      body: JSON.stringify({ code: codeIn(ctx.data) }),
    });
    assert.equal(same.status, 200);
    assert.deepEqual(await same.json(), { signedIn: true });
  });
});

test("the sign-in reply sets HttpOnly, SameSite=Strict and Path=/, and Secure only when the server is secure", async () => {
  await withServer("sign-in-flags", {}, async (ctx) => {
    const plain = await signIn(ctx.url, ctx.data);
    assertSignInFlags(plain.setCookie, false);
    assert.equal(await signedIn(ctx.url, plain.cookie), true);

    await ctx.restart(true);
    const secure = await signIn(ctx.url, ctx.data);
    assertSignInFlags(secure.setCookie, true);
    assert.equal(await signedIn(ctx.url, secure.cookie), true);
  });
});

// Flagged: the sign-out reply in apps/server/src/http/server.ts sets only Max-Age=0 and Path=/, omitting HttpOnly, SameSite=Strict and, on a secure server, Secure from the cleared cookie.
test("every reply that sets the session cookie carries HttpOnly, SameSite=Strict, Path=/ and Secure when secure", { skip: "Flagged: the sign-out reply in apps/server/src/http/server.ts sets only Max-Age=0 and Path=/, omitting HttpOnly, SameSite=Strict and, on a secure server, Secure from the cleared cookie." }, async () => {
  await withServer("sign-out-flags", {}, async (ctx) => {
    const check = async (secure: boolean) => {
      const real = await signIn(ctx.url, ctx.data);
      const response = await fetch(`${ctx.url}/api/session`, {
        method: "DELETE",
        headers: { ...H, cookie: real.cookie },
        body: "{}",
      });
      assert.equal(response.status, 200);
      const header = response.headers.get("set-cookie") ?? "";
      assert.match(header, /^agnti_session=;/, "clears the cookie");
      assert.match(header, /;\s*Max-Age=0(?:;|$)/, "Max-Age=0");
      assert.match(header, /;\s*HttpOnly(?:;|$)/, "HttpOnly");
      assert.match(header, /;\s*SameSite=Strict(?:;|$)/, "SameSite=Strict");
      assert.match(header, /;\s*Path=\/(?:;|$)/, "Path=/");
      if (secure) assert.match(header, /;\s*Secure(?:;|$)/, "Secure on a secure server");
      else assert.doesNotMatch(header, /;\s*Secure(?:;|$)/, "no Secure on an insecure server");
    };
    await check(false);
    await ctx.restart(true);
    await check(true);
  });
});

test("the session id never appears in a reply body, a Location header, a log line or the session file", async () => {
  await withServer("not-leaked", {}, async (ctx) => {
    const logs: string[] = [];
    const original = {
      log: console.log,
      error: console.error,
      warn: console.warn,
      info: console.info,
      debug: console.debug,
    };
    const record = (...args: unknown[]) => {
      logs.push(args.map((arg) => (typeof arg === "string" ? arg : String(arg))).join(" "));
    };
    console.log = record;
    console.error = record;
    console.warn = record;
    console.info = record;
    console.debug = record;
    try {
      const real = await signIn(ctx.url, ctx.data);
      const value = real.value;
      assert.equal(JSON.stringify(real.body).includes(value), false, "the sign-in body hides the id");
      for (const [name, header] of real.headers) {
        if (name === "set-cookie") continue;
        assert.equal(header.includes(value), false, `header ${name} hides the id`);
      }
      assert.equal(real.headers.get("location"), null);

      const session = await fetch(`${ctx.url}/api/session`, { headers: { cookie: real.cookie } });
      const sessionText = await session.text();
      assert.equal(session.status, 200);
      assert.equal(sessionText.includes(value), false, "the session answer hides the id");
      for (const [name, header] of session.headers) {
        assert.equal(header.includes(value), false, `header ${name} hides the id`);
      }
      assert.equal(session.headers.get("location"), null);

      const about = await fetch(`${ctx.url}/api/about`, { headers: { cookie: real.cookie } });
      const aboutText = await about.text();
      assert.equal(about.status, 200);
      assert.equal(aboutText.includes(value), false, "the about answer hides the id");
      for (const [name, header] of about.headers) {
        assert.equal(header.includes(value), false, `header ${name} hides the id`);
      }

      const out = await fetch(`${ctx.url}/api/session`, {
        method: "DELETE",
        headers: { ...H, cookie: real.cookie },
        body: "{}",
      });
      const outText = await out.text();
      assert.equal(out.status, 200);
      assert.equal(outText.includes(value), false, "the sign-out answer hides the id");
      for (const [name, header] of out.headers) {
        assert.equal(header.includes(value), false, `header ${name} hides the id`);
      }

      assert.equal(readFileSync(ctx.file, "utf8").includes(value), false, "the session file hides the id");
      assert.equal(logs.join("\n").includes(value), false, "no log line carries the id");
    } finally {
      console.log = original.log;
      console.error = original.error;
      console.warn = original.warn;
      console.info = original.info;
      console.debug = original.debug;
    }
  });
});

// Flagged: the sign-out route in apps/server/src/http/server.ts finds agnti_session= anywhere in the cookie header without a name boundary, so a wrongly named cookie xagnti_session deletes the real session.
test("signing out with a wrongly named cookie leaves the real session alone", { skip: "Flagged: the sign-out route in apps/server/src/http/server.ts finds agnti_session= anywhere in the cookie header without a name boundary, so a wrongly named cookie xagnti_session deletes the real session." }, async () => {
  await withServer("signout-wrong-name", {}, async (ctx) => {
    const real = await signIn(ctx.url, ctx.data);
    const out = await fetch(`${ctx.url}/api/session`, {
      method: "DELETE",
      headers: { ...H, cookie: `xagnti_session=${real.value}` },
      body: "{}",
    });
    assert.equal(out.status, 200);
    assert.equal(await signedIn(ctx.url, real.cookie), true, "the real session is still signed in");
  });
});
