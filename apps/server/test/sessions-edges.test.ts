import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  statSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { startServer } from "../src/index.ts";
import { SessionFile, MAX_SESSIONS } from "../src/http/sessions.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const SESSION_MS = 60 * 24 * HOUR_MS;
const MAX_BODY = 64 * 1024;

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-sessions-edges-${label}-`));
  const data = join(root, "data");
  mkdirSync(data, { recursive: true });
  return {
    root,
    data,
    file: join(data, "sessions.json"),
    done: () => rmSync(root, { recursive: true, force: true }),
  };
}

const codeIn = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
const hashOf = (text: string) => createHash("sha256").update(text).digest("hex");

type Clock = {
  value(): number;
  set(ms: number): void;
  advance(ms: number): void;
};

async function withClock<T>(start: number, run: (clock: Clock) => Promise<T>): Promise<T> {
  const realNow = Date.now;
  let current = start;
  Date.now = () => current;
  try {
    return await run({
      value: () => current,
      set: (ms) => { current = ms; },
      advance: (ms) => { current += ms; },
    });
  } finally {
    Date.now = realNow;
  }
}

async function signIn(base: string, data: string) {
  const response = await fetch(`${base}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code: codeIn(data) }),
  });
  assert.equal(response.status, 200);
  const body = (await response.json()) as { signedIn: boolean };
  const setCookie = response.headers.get("set-cookie") ?? "";
  const cookie = setCookie.split(";")[0];
  const value = cookie.split("=")[1] ?? "";
  return { cookie, value, setCookie, body };
}

async function signedIn(base: string, cookie?: string): Promise<boolean> {
  const headers: Record<string, string> = {};
  if (cookie !== undefined) headers.cookie = cookie;
  const response = await fetch(`${base}/api/session`, { headers });
  assert.equal(response.status, 200);
  return ((await response.json()) as { signedIn: boolean }).signedIn;
}

test("a missing, empty or cut-short session file loads as no sessions", () => {
  const t = tmp("empty-file");
  try {
    const missing = new SessionFile(join(t.data, "missing.json"), Date.now);
    assert.equal(missing.load().size, 0);

    writeFileSync(t.file, "");
    assert.equal(new SessionFile(t.file, Date.now).load().size, 0);

    writeFileSync(t.file, "   \n");
    assert.equal(new SessionFile(t.file, Date.now).load().size, 0);

    writeFileSync(t.file, `{"${"a".repeat(64)}": `);
    assert.equal(new SessionFile(t.file, Date.now).load().size, 0);
  } finally {
    t.done();
  }
});

test("wrong top-level JSON types in the session file load as no sessions", () => {
  const t = tmp("top-level");
  try {
    for (const raw of ["null", "[]", '[{"a":1}]', "42", "true", '"text"']) {
      writeFileSync(t.file, raw);
      assert.equal(new SessionFile(t.file, Date.now).load().size, 0, raw);
    }
    writeFileSync(t.file, "{}");
    assert.equal(new SessionFile(t.file, Date.now).load().size, 0);
  } finally {
    t.done();
  }
});

test("session keys must be exactly 64 lowercase hex characters, so one short, one long, uppercase or non-hex is dropped", () => {
  const t = tmp("keys");
  try {
    const now = 1_000_000;
    const good = "a".repeat(64);
    writeFileSync(t.file, JSON.stringify({
      [good]: now + 60_000,
      ["b".repeat(63)]: now + 60_000,
      ["c".repeat(65)]: now + 60_000,
      ["A".repeat(64)]: now + 60_000,
      ["g".repeat(64)]: now + 60_000,
      "": now + 60_000,
    }));
    const loaded = new SessionFile(t.file, () => now).load();
    assert.deepEqual([...loaded.entries()], [[good, now + 60_000]]);
  } finally {
    t.done();
  }
});

test("session expiry values at the current time are dropped, one millisecond later is kept, and wrong types or non-finite values are dropped", () => {
  const t = tmp("values");
  try {
    const now = 1_000_000;
    const tooEarly = "a".repeat(64);
    const justAfter = "b".repeat(64);
    const expired = "c".repeat(64);
    const zero = "d".repeat(64);
    const infinite = "e".repeat(64);
    const asText = "f".repeat(64);
    const asBool = "0".repeat(64);
    const asNull = "1".repeat(64);
    const asArray = "2".repeat(64);
    const asObject = "3".repeat(64);
    writeFileSync(t.file, `{
      "${justAfter}": ${now + 1},
      "${tooEarly}": ${now},
      "${expired}": ${now - 1},
      "${zero}": 0,
      "${infinite}": 1e400,
      "${asText}": "later",
      "${asBool}": true,
      "${asNull}": null,
      "${asArray}": [],
      "${asObject}": {}
    }`);
    const loaded = new SessionFile(t.file, () => now).load();
    assert.deepEqual([...loaded.entries()], [[justAfter, now + 1]]);
  } finally {
    t.done();
  }
});

test("saving drops wrong keys, wrong types, non-finite expiries and entries at or before now while keeping one millisecond after now", () => {
  const t = tmp("save-filter");
  try {
    const now = 1_000_000;
    const near = "a".repeat(64);
    const far = "b".repeat(64);
    const mixed = new Map<string, unknown>([
      [near, now + 1],
      [far, now + 60_000],
      ["c".repeat(63), now + 60_000],
      ["d".repeat(65), now + 60_000],
      ["E".repeat(64), now + 60_000],
      ["h".repeat(64), now + 60_000],
      ["f".repeat(64), "later"],
      ["0".repeat(64), null],
      ["1".repeat(64), true],
      ["2".repeat(64), Number.NaN],
      ["3".repeat(64), Number.POSITIVE_INFINITY],
      ["4".repeat(64), Number.NEGATIVE_INFINITY],
      ["5".repeat(64), now],
      ["6".repeat(64), now - 1],
    ]) as unknown as Map<string, number>;
    new SessionFile(t.file, () => now).save(mixed);
    const loaded = new SessionFile(t.file, () => now).load();
    const actual = [...loaded.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    const expected = [[near, now + 1], [far, now + 60_000]].sort((a, b) => a[0].localeCompare(b[0]));
    assert.deepEqual(actual, expected);
  } finally {
    t.done();
  }
});

test("saving 20 sessions keeps all 20 and saving 21 keeps only the 20 that expire last", () => {
  const t = tmp("limit");
  try {
    const now = 1_000_000;
    const keyFor = (i: number) => i.toString(16).padStart(64, "0");
    const twenty = new Map<string, number>();
    for (let i = 0; i < 20; i++) twenty.set(keyFor(i), now + (i + 1) * MINUTE_MS);
    new SessionFile(t.file, () => now).save(twenty);
    let loaded = new SessionFile(t.file, () => now).load();
    assert.equal(MAX_SESSIONS, 20);
    assert.equal(loaded.size, 20);
    assert.ok(loaded.has(keyFor(0)));

    const twentyOne = new Map(twenty);
    const latest = "f".repeat(64);
    twentyOne.set(latest, now + 21 * MINUTE_MS);
    new SessionFile(t.file, () => now).save(twentyOne);
    loaded = new SessionFile(t.file, () => now).load();
    assert.equal(loaded.size, 20);
    assert.ok(!loaded.has(keyFor(0)), "the session that expires first is dropped");
    assert.ok(loaded.has(latest));
    assert.ok(loaded.has(keyFor(1)));
  } finally {
    t.done();
  }
});

test("saving an empty map writes an empty JSON object and replaces older sessions", () => {
  const t = tmp("save-empty");
  try {
    const now = 1_000_000;
    writeFileSync(t.file, JSON.stringify({ ["a".repeat(64)]: now + 60_000 }));
    new SessionFile(t.file, () => now).save(new Map());
    assert.equal(readFileSync(t.file, "utf8"), "{}\n");
    assert.equal(new SessionFile(t.file, () => now).load().size, 0);
  } finally {
    t.done();
  }
});

test("saving makes the session file readable only by its owner and leaves no temporary file behind", () => {
  const t = tmp("mode");
  try {
    const now = 1_000_000;
    writeFileSync(t.file, "{}\n", { mode: 0o644 });
    new SessionFile(t.file, () => now).save(new Map([["a".repeat(64), now + 60_000]]));
    assert.equal(statSync(t.file).mode & 0o777, 0o600);
    const names = readdirSync(t.data);
    assert.ok(names.includes("sessions.json"));
    assert.ok(!names.some((name) => name.startsWith(".sessions.json.") && name.endsWith(".tmp")));
    assert.equal(JSON.parse(readFileSync(t.file, "utf8"))["a".repeat(64)], now + 60_000);
  } finally {
    t.done();
  }
});

test("a failed save throws nothing, cleans up its temporary file and leaves other files alone", () => {
  const t = tmp("save-fail");
  try {
    const now = 1_000_000;
    const other = join(t.data, "other.json");
    writeFileSync(other, "keep");
    const asDirectory = join(t.data, "as-dir");
    mkdirSync(asDirectory);
    const blocked = new SessionFile(asDirectory, () => now);
    assert.doesNotThrow(() => blocked.save(new Map([["a".repeat(64), now + 60_000]])));
    assert.ok(statSync(asDirectory).isDirectory());
    assert.equal(readFileSync(other, "utf8"), "keep");
    assert.ok(!readdirSync(t.data).some((name) => name.startsWith(".as-dir.") && name.endsWith(".tmp")));

    const missingDir = new SessionFile(join(t.root, "no-such-dir", "sessions.json"), () => now);
    assert.doesNotThrow(() => missingDir.save(new Map([["a".repeat(64), now + 60_000]])));
  } finally {
    t.done();
  }
});

test("a missing, empty or non-JSON sign-in body is refused with 400", async () => {
  const t = tmp("bad-body");
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    const noType = await fetch(`${s.url}/api/session`, {
      method: "POST",
      headers: { "X-AGNTI": "1" },
    });
    assert.equal(noType.status, 400);
    assert.deepEqual(await noType.json(), { error: "code must be text" });

    const empty = await fetch(`${s.url}/api/session`, {
      method: "POST",
      headers: H,
      body: "",
    });
    assert.equal(empty.status, 400);
    assert.deepEqual(await empty.json(), { error: "code must be text" });

    const textType = await fetch(`${s.url}/api/session`, {
      method: "POST",
      headers: { "X-AGNTI": "1", "Content-Type": "text/plain" },
      body: JSON.stringify({ code: codeIn(t.data) }),
    });
    assert.equal(textType.status, 400);
    assert.deepEqual(await textType.json(), { error: "send JSON" });

    for (const body of ["{not json", '{"code":']) {
      const malformed = await fetch(`${s.url}/api/session`, {
        method: "POST",
        headers: H,
        body,
      });
      assert.equal(malformed.status, 400, body);
      assert.deepEqual(await malformed.json(), { error: "send JSON" });
    }
  } finally {
    await s.close();
    t.done();
  }
});

test("a sign-in body with the wrong top-level type, a wrong code type, a missing code or an unexpected field is refused with 400", async () => {
  const t = tmp("wrong-types");
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    for (const raw of ["[]", "null", "42", '"text"']) {
      const response = await fetch(`${s.url}/api/session`, {
        method: "POST",
        headers: H,
        body: raw,
      });
      assert.equal(response.status, 400, raw);
      assert.deepEqual(await response.json(), { error: "send a JSON object" });
    }

    for (const code of [123, null, true, [], { text: "x" }]) {
      const response = await fetch(`${s.url}/api/session`, {
        method: "POST",
        headers: H,
        body: JSON.stringify({ code }),
      });
      assert.equal(response.status, 400, JSON.stringify(code));
      assert.deepEqual(await response.json(), { error: "code must be text" });
    }

    const absent = await fetch(`${s.url}/api/session`, {
      method: "POST",
      headers: H,
      body: "{}",
    });
    assert.equal(absent.status, 400);
    assert.deepEqual(await absent.json(), { error: "code must be text" });

    const extra = await fetch(`${s.url}/api/session`, {
      method: "POST",
      headers: H,
      body: JSON.stringify({ code: codeIn(t.data), extra: true }),
    });
    assert.equal(extra.status, 400);
    assert.deepEqual(await extra.json(), { error: "unexpected field" });
  } finally {
    await s.close();
    t.done();
  }
});

test("a sign-in body at the 64 KiB limit reaches the code check while one byte over is refused as too large", async () => {
  const t = tmp("body-limit");
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    const atLimit = JSON.stringify({ code: "x".repeat(MAX_BODY - 11) });
    assert.equal(Buffer.byteLength(atLimit), MAX_BODY);
    const accepted = await fetch(`${s.url}/api/session`, {
      method: "POST",
      headers: H,
      body: atLimit,
    });
    assert.equal(accepted.status, 401);
    assert.deepEqual(await accepted.json(), { error: "that code is not right" });

    const overLimit = JSON.stringify({ code: "x".repeat(MAX_BODY - 10) });
    assert.equal(Buffer.byteLength(overLimit), MAX_BODY + 1);
    const refused = await fetch(`${s.url}/api/session`, {
      method: "POST",
      headers: H,
      body: overLimit,
    });
    assert.equal(refused.status, 400);
    assert.deepEqual(await refused.json(), { error: "too large" });
  } finally {
    await s.close();
    t.done();
  }
});

test("a 20-character code is accepted at the limit while 19, 20 wrong and 21 characters are refused, and case or punctuation does not matter", async () => {
  const t = tmp("code-limit");
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    const compact = codeIn(t.data).replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    assert.equal(compact.length, 20);

    const short = await fetch(`${s.url}/api/session`, {
      method: "POST",
      headers: H,
      body: JSON.stringify({ code: compact.slice(0, 19) }),
    });
    assert.equal(short.status, 401);
    assert.deepEqual(await short.json(), { error: "that code is not right" });

    const wrongAtLimit = await fetch(`${s.url}/api/session`, {
      method: "POST",
      headers: H,
      body: JSON.stringify({ code: `${compact.slice(0, 19)}${compact[19] === "A" ? "B" : "A"}` }),
    });
    assert.equal(wrongAtLimit.status, 401);
    assert.deepEqual(await wrongAtLimit.json(), { error: "that code is not right" });

    const long = await fetch(`${s.url}/api/session`, {
      method: "POST",
      headers: H,
      body: JSON.stringify({ code: `${compact}A` }),
    });
    assert.equal(long.status, 401);
    assert.deepEqual(await long.json(), { error: "that code is not right" });

    const messy = ` ${compact.slice(0, 5).toLowerCase()}--${compact.slice(5, 10).toLowerCase()} / ${compact.slice(10).toLowerCase()} `;
    const right = await fetch(`${s.url}/api/session`, {
      method: "POST",
      headers: H,
      body: JSON.stringify({ code: messy }),
    });
    assert.equal(right.status, 200);
    assert.deepEqual(await right.json(), { signedIn: true });
    const cookie = (right.headers.get("set-cookie") ?? "").split(";")[0];
    assert.match(cookie, /^agnti_session=[A-Za-z0-9_-]{43}$/);
    assert.equal(await signedIn(s.url, cookie), true);
  } finally {
    await s.close();
    t.done();
  }
});

test("an empty code or a code made only of punctuation and spaces is refused as not right", async () => {
  const t = tmp("empty-code");
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    for (const code of ["", " --- ... _ ! ", "   \n\t "]) {
      const response = await fetch(`${s.url}/api/session`, {
        method: "POST",
        headers: H,
        body: JSON.stringify({ code }),
      });
      assert.equal(response.status, 401, JSON.stringify(code));
      assert.deepEqual(await response.json(), { error: "that code is not right" });
      assert.equal(response.headers.get("set-cookie"), null);
    }
  } finally {
    await s.close();
    t.done();
  }
});

test("a sign-in without the app header or from a foreign origin is refused with 403 and creates no session", async () => {
  const t = tmp("origin");
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    const noHeader = await fetch(`${s.url}/api/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: codeIn(t.data) }),
    });
    assert.equal(noHeader.status, 403);
    assert.deepEqual(await noHeader.json(), { error: "not from this app" });

    const foreign = await fetch(`${s.url}/api/session`, {
      method: "POST",
      headers: { ...H, Origin: "https://elsewhere.example" },
      body: JSON.stringify({ code: codeIn(t.data) }),
    });
    assert.equal(foreign.status, 403);
    assert.deepEqual(await foreign.json(), { error: "not from this app" });
    assert.equal(await signedIn(s.url), false);

    const same = await fetch(`${s.url}/api/session`, {
      method: "POST",
      headers: { ...H, Origin: s.url },
      body: JSON.stringify({ code: codeIn(t.data) }),
    });
    assert.equal(same.status, 200);
    assert.deepEqual(await same.json(), { signedIn: true });
  } finally {
    await s.close();
    t.done();
  }
});

test("five sign-in tries count right and wrong tries alike, the sixth is refused, and one millisecond past a minute is allowed", async () => {
  const t = tmp("tries");
  const start = Date.parse("2026-12-24T09:00:00.000Z");
  try {
    await withClock(start, async (clock) => {
      const s = await startServer({
        dataDir: t.data,
        port: 0,
        now: () => new Date(clock.value()).toISOString(),
      });
      try {
        for (let i = 0; i < 4; i++) {
          const wrong = await fetch(`${s.url}/api/session`, {
            method: "POST",
            headers: H,
            body: JSON.stringify({ code: `WRONG-${i}` }),
          });
          assert.equal(wrong.status, 401);
          assert.deepEqual(await wrong.json(), { error: "that code is not right" });
        }

        const fifth = await fetch(`${s.url}/api/session`, {
          method: "POST",
          headers: H,
          body: JSON.stringify({ code: codeIn(t.data) }),
        });
        assert.equal(fifth.status, 200, "the fifth try is allowed");
        assert.deepEqual(await fifth.json(), { signedIn: true });

        const sixth = await fetch(`${s.url}/api/session`, {
          method: "POST",
          headers: H,
          body: JSON.stringify({ code: codeIn(t.data) }),
        });
        assert.equal(sixth.status, 429);
        assert.deepEqual(await sixth.json(), { error: "too many tries; wait a minute" });

        clock.set(start + MINUTE_MS - 1);
        const early = await fetch(`${s.url}/api/session`, {
          method: "POST",
          headers: H,
          body: JSON.stringify({ code: codeIn(t.data) }),
        });
        assert.equal(early.status, 429);
        assert.deepEqual(await early.json(), { error: "too many tries; wait a minute" });

        clock.set(start + MINUTE_MS + 1);
        const after = await fetch(`${s.url}/api/session`, {
          method: "POST",
          headers: H,
          body: JSON.stringify({ code: codeIn(t.data) }),
        });
        assert.equal(after.status, 200);
        assert.deepEqual(await after.json(), { signedIn: true });
      } finally {
        await s.close();
      }
    });
  } finally {
    t.done();
  }
});

test("a session cookie cut short, one character long, far too long, wrongly named or altered is refused while the real cookie works among others", async () => {
  const t = tmp("cookie-shapes");
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    const { cookie, value } = await signIn(s.url, t.data);
    const altered = `${value[0] === "A" ? "B" : "A"}${value.slice(1)}`;
    const cases: Array<[string, string | undefined, boolean]> = [
      ["no cookie", undefined, false],
      ["empty cookie header", "", false],
      ["valid cookie", cookie, true],
      ["valid cookie among others", `one=1; ${cookie}; two=2`, true],
      ["cut short by one character", `agnti_session=${value.slice(0, -1)}`, false],
      ["cut to 19 characters", `agnti_session=${value.slice(0, 19)}`, false],
      ["cut to the 20-character minimum", `agnti_session=${value.slice(0, 20)}`, false],
      ["one character too long", `agnti_session=${value}A`, false],
      ["far too long", `agnti_session=${value}${"A".repeat(500)}`, false],
      ["wrong name prefix", `xagnti_session=${value}`, false],
      ["wrong name suffix", `agnti_session_extra=${value}`, false],
      ["one character altered", `agnti_session=${altered}`, false],
    ];
    for (const [label, header, expected] of cases) {
      const headers: Record<string, string> = header === undefined ? {} : { cookie: header };
      const response = await fetch(`${s.url}/api/session`, { headers });
      assert.equal(response.status, 200, label);
      assert.deepEqual(await response.json(), { signedIn: expected, passkey: false }, label);
    }
  } finally {
    await s.close();
    t.done();
  }
});

test("a device in use stays signed in: its sixty days are pushed on once a day, with the cookie, and left alone it is refused", async () => {
  const t = tmp("repeated-use");
  const started = Date.parse("2026-12-24T09:00:00.000Z");
  try {
    await withClock(started, async (clock) => {
      const s = await startServer({
        dataDir: t.data,
        port: 0,
        now: () => new Date(clock.value()).toISOString(),
      });
      try {
        const { cookie } = await signIn(s.url, t.data);
        for (let i = 0; i < 3; i++) assert.equal(await signedIn(s.url, cookie), true);

        const asked = () => fetch(`${s.url}/api/jobs`, { headers: { cookie } });
        clock.set(started + 23 * HOUR_MS);
        const soon = await asked();
        assert.equal(soon.headers.get("set-cookie"), null, "nothing is written while the day is young");
        await soon.text();

        clock.set(started + 24 * HOUR_MS);
        const next = await asked();
        assert.equal(next.status, 200);
        assert.equal((next.headers.get("set-cookie") ?? "").split(";")[0], cookie, "the same sign-in, kept longer");
        assert.match(next.headers.get("set-cookie") ?? "", /HttpOnly; SameSite=Strict; Path=\/; Max-Age=5184000/);
        await next.text();

        clock.set(started + SESSION_MS + 1);
        assert.equal(await signedIn(s.url, cookie), true, "past the first sixty days, because it was used");

        clock.set(started + SESSION_MS + 1 + SESSION_MS);
        assert.equal(await signedIn(s.url, cookie), false, "signed out once it was left alone for sixty days");
        const refused = await fetch(`${s.url}/api/jobs`, { headers: { cookie } });
        assert.equal(refused.status, 401);
        assert.deepEqual(await refused.json(), { error: "sign in first" });
      } finally {
        await s.close();
      }
    });
  } finally {
    t.done();
  }
});

test("a session at its exact sixty-day limit is signed out", async () => {
  const t = tmp("exact-expiry");
  const started = Date.parse("2026-12-24T09:00:00.000Z");
  try {
    await withClock(started, async (clock) => {
      const s = await startServer({
        dataDir: t.data,
        port: 0,
        now: () => new Date(clock.value()).toISOString(),
      });
      try {
        const { cookie } = await signIn(s.url, t.data);
        clock.set(started + SESSION_MS);
        assert.equal(await signedIn(s.url, cookie), false);
      } finally {
        await s.close();
      }
    });
  } finally {
    t.done();
  }
});

test("an expired session is not restored after a restart, and a fresh sign-in removes its old hash from the file", async () => {
  const t = tmp("restart-expired");
  const started = Date.parse("2026-12-24T09:00:00.000Z");
  try {
    await withClock(started, async (clock) => {
      let first: Awaited<ReturnType<typeof startServer>> | null = await startServer({
        dataDir: t.data,
        port: 0,
        now: () => new Date(clock.value()).toISOString(),
      });
      let oldCookie = "";
      let oldHash = "";
      try {
        const signed = await signIn(first.url, t.data);
        oldCookie = signed.cookie;
        oldHash = hashOf(signed.value);
        assert.ok(readFileSync(t.file, "utf8").includes(oldHash));
        await first.close();
        first = null;

        clock.set(started + SESSION_MS + 1);
        const second = await startServer({
          dataDir: t.data,
          port: 0,
          now: () => new Date(clock.value()).toISOString(),
        });
        try {
          assert.equal(await signedIn(second.url, oldCookie), false);
          const fresh = await signIn(second.url, t.data);
          assert.notEqual(fresh.cookie, oldCookie);
          assert.equal(await signedIn(second.url, fresh.cookie), true);
          const saved = readFileSync(t.file, "utf8");
          assert.ok(!saved.includes(oldHash), "the expired hash is gone after the next save");
          assert.ok(saved.includes(hashOf(fresh.value)), "the new hash is stored");
        } finally {
          await second.close();
        }
      } finally {
        if (first) await first.close();
      }
    });
  } finally {
    t.done();
  }
});

test("sign-out refuses a missing app header, a foreign origin, extra fields and malformed bodies without ending the session", async () => {
  const t = tmp("out-refusals");
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    const { cookie, value } = await signIn(s.url, t.data);
    const hashKey = hashOf(value);
    const cases: Array<[string, Record<string, string>, string, number, { error: string }]> = [
      ["missing app header", { "Content-Type": "application/json", cookie }, "{}", 403, { error: "not from this app" }],
      ["foreign origin", { ...H, Origin: "https://elsewhere.example", cookie }, "{}", 403, { error: "not from this app" }],
      ["extra field", { ...H, cookie }, JSON.stringify({ extra: 1 }), 400, { error: "unexpected field" }],
      ["malformed body", { ...H, cookie }, "{bad", 400, { error: "send JSON" }],
      ["cut-short body", { ...H, cookie }, '{"extra":', 400, { error: "send JSON" }],
      ["array body", { ...H, cookie }, "[]", 400, { error: "send a JSON object" }],
    ];
    for (const [label, headers, body, status, answer] of cases) {
      const response = await fetch(`${s.url}/api/session`, { method: "DELETE", headers, body });
      assert.equal(response.status, status, label);
      assert.deepEqual(await response.json(), answer, label);
    }
    assert.equal(await signedIn(s.url, cookie), true);
    assert.ok(readFileSync(t.file, "utf8").includes(hashKey));
  } finally {
    await s.close();
    t.done();
  }
});

test("signing out with no cookie or an unknown cookie clears the cookie and leaves a real session alone, and signing out twice is safe", async () => {
  const t = tmp("out-clears");
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    const { cookie, value } = await signIn(s.url, t.data);
    const hashKey = hashOf(value);
    const unknown = `${value[0] === "A" ? "B" : "A"}${value.slice(1)}`;
    for (const [label, header] of [
      ["no cookie", undefined],
      ["unknown cookie", `agnti_session=${unknown}`],
    ] as Array<[string, string | undefined]>) {
      const headers: Record<string, string> = { ...H };
      if (header !== undefined) headers.cookie = header;
      const response = await fetch(`${s.url}/api/session`, { method: "DELETE", headers, body: "{}" });
      assert.equal(response.status, 200, label);
      assert.deepEqual(await response.json(), { signedIn: false }, label);
      const cleared = response.headers.get("set-cookie") ?? "";
      assert.match(cleared, /^agnti_session=;/, label);
      assert.match(cleared, /Max-Age=0/, label);
      assert.equal(await signedIn(s.url, cookie), true, label);
    }

    const out = await fetch(`${s.url}/api/session`, {
      method: "DELETE",
      headers: { ...H, cookie },
      body: "{}",
    });
    assert.equal(out.status, 200);
    assert.deepEqual(await out.json(), { signedIn: false });
    assert.match(out.headers.get("set-cookie") ?? "", /^agnti_session=;.*Max-Age=0/);
    assert.equal(await signedIn(s.url, cookie), false);
    assert.ok(!readFileSync(t.file, "utf8").includes(hashKey));

    const again = await fetch(`${s.url}/api/session`, {
      method: "DELETE",
      headers: { ...H, cookie },
      body: "{}",
    });
    assert.equal(again.status, 200);
    assert.deepEqual(await again.json(), { signedIn: false });
    assert.equal(await signedIn(s.url, cookie), false);
  } finally {
    await s.close();
    t.done();
  }
});
