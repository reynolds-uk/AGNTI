import test from "node:test";
import assert from "node:assert/strict";
import { aboutLine, isAboutReply } from "../src/about-model.ts";
import { getAbout } from "../src/about-api.ts";
import type { FetchLike } from "../src/about-api.ts";

const UNREADABLE = "The answer from AGNTI could not be read. Try again.";

type Call = { url: string; init: RequestInit };

function reply(body: unknown, status = 200): { fetchFn: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  };
  return { fetchFn, calls };
}

test("a release gives the version line with the record schema", () => {
  assert.equal(aboutLine({ release: "2026.12.19", schema: 9 }), "Version 2026.12.19, record schema 9");
});

test("no release gives the not set version line with the record schema", () => {
  assert.equal(aboutLine({ release: null, schema: 9 }), "Version not set, record schema 9");
});

test("a wrong-shaped reply gives no line", () => {
  for (const bad of [
    null,
    undefined,
    {},
    [],
    { release: "1.0" },
    { schema: 9 },
    { release: 7, schema: 9 },
    { release: "1.0", schema: "9" },
    { release: "1.0 beta", schema: 9 },
    { release: "a".repeat(41), schema: 9 },
    { release: "1.0", schema: -1 },
    { release: "1.0", schema: 1.5 },
  ]) {
    assert.equal(aboutLine(bad), null, JSON.stringify(bad));
    assert.equal(isAboutReply(bad), false, JSON.stringify(bad));
  }
});

test("getAbout gets /api/about with credentials and returns the reply", async () => {
  const { fetchFn, calls } = reply({ release: "2026.12.19", schema: 9 });

  const about = await getAbout(fetchFn);

  assert.deepEqual(about, { release: "2026.12.19", schema: 9 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/about");
  assert.equal(calls[0].init.method, "GET");
  assert.equal(calls[0].init.credentials, "same-origin");
});

test("getAbout refuses a wrong-shaped reply", async () => {
  await assert.rejects(getAbout(reply({ release: "1.0" }).fetchFn), { message: UNREADABLE });
  await assert.rejects(getAbout(reply({ release: 7, schema: 9 }).fetchFn), { message: UNREADABLE });
});

test("a version is said the short way, with what it was built from", () => {
  assert.equal(aboutLine({ release: "0.1.0-3d1e238", schema: 17 }), "Version 0.1 (3d1e238), record schema 17");
  assert.equal(aboutLine({ release: "0.1.2", schema: 17 }), "Version 0.1.2, record schema 17");
});
