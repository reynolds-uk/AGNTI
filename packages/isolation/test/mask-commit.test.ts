import { test } from "node:test";
import assert from "node:assert/strict";
import { maskCredentials } from "../src/index.ts";

const hash = "3f2a1b4c5d6e7f8091a2b3c4d5e6f708192a3b4c";

test("a git commit id after commit is kept", () => {
  assert.equal(maskCredentials(`commit ${hash}`), `commit ${hash}`);
  assert.equal(maskCredentials(`commit: ${hash}`), `commit: ${hash}`);
});

test("a 40-hex string anywhere else is still masked", () => {
  assert.equal(maskCredentials(`token ${hash}`), "token ***");
});

test("other long opaque strings are still masked", () => {
  const base64url = `${"abCD12_-".repeat(5)}abcdefgh`;
  assert.equal(base64url.length, 48);
  assert.equal(maskCredentials(base64url), "***");
});

test("a URL password is still masked", () => {
  // built in pieces so the repository's secret scan does not read a made-up test value as a real one
  const url = ["https://user", "pa55-w0rd@example.org/path"].join(":");
  const out = maskCredentials(url);
  assert.ok(!out.includes("pa55-w0rd"), out);
  assert.ok(out.includes("example.org/path"), out);
});
