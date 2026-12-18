import { test } from "node:test";
import assert from "node:assert/strict";
import { maskCredentials } from "../src/index.ts";

test("a known value of 3 characters is left, one of 4 is masked", () => {
  const small = ["q7", "Z"].join("");
  const four = `${small}9`;
  assert.equal(small.length, 3);
  assert.equal(four.length, 4);
  assert.equal(maskCredentials(`id ${small}`, [small]), `id ${small}`);
  assert.equal(maskCredentials(`id ${four}`, [four]), "id ***");
});

test("two known values where one contains the other mask the longer whole", () => {
  const inner = ["k7", "Qm"].join("");
  const outer = `ab${inner}cd`;
  const out = maskCredentials(`a ${outer} b`, [inner, outer]);
  assert.equal(out, "a *** b");
});

test("a bearer value after Authorization is masked", () => {
  const value = "Ab12".repeat(3) + "Xy";
  const out = maskCredentials(`Authorization: Bearer ${value}`);
  assert.equal(out, "Authorization: Bearer ***");
});

test("user and password in a URL are masked and the host is kept", () => {
  const url = ["https://user", "p4ss@example.org/path"].join(":");
  const out = maskCredentials(url);
  assert.equal(out, "https://***:***@example.org/path");
});

test("a dashed api-key header value is masked", () => {
  const key = ["api", "key"].join("-");
  const value = ["Kq7m", "Kq7m"].join("");
  const out = maskCredentials(`${key}: ${value}`);
  assert.equal(out, `${key}: ***`);
});

test("a JSON line with a quoted password key hides its value", () => {
  const key = ["pass", "word"].join("");
  const value = ["z9y8", "x7w6"].join("");
  const line = `{"${key}": "${value}"}`;
  const out = maskCredentials(line);
  assert.equal(out, `{"${key}": "***"}`);
  assert.ok(!out.includes(value));
  const compact = `{"api_key":"${value}"}`;
  assert.equal(maskCredentials(compact), `{"api_key":"***"}`);
});

test("a 40-hex commit id after commit is kept, one anywhere else is masked", () => {
  const hash = "a1b2c3d4e5".repeat(4);
  assert.equal(hash.length, 40);
  assert.equal(maskCredentials(`commit ${hash}`), `commit ${hash}`);
  assert.equal(maskCredentials(`see ${hash}`), "see ***");
});

test("a 39-character opaque string is kept", () => {
  const opaque = "Ab3_cD7-eF9gH".repeat(3);
  assert.equal(opaque.length, 39);
  assert.equal(maskCredentials(opaque), opaque);
});

test("text with no secrets comes back unchanged", () => {
  const text = "The results are 26 rows in https://example.org/page.";
  assert.equal(maskCredentials(text), text);
});

test("a quoted JSON value with spaces or punctuation is masked whole (Review S-m1)", () => {
  const key = ["pass", "word"].join("");
  const value = ["ab cd", "ef;gh&ij", "kl'mn"].join(",");
  const out = maskCredentials(`{"${key}": "${value}", "other": "kept"}`);
  assert.equal(out, `{"${key}": "***", "other": "kept"}`);
  assert.ok(!out.includes("ab cd"));
});
