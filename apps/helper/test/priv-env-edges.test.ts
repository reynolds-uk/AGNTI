import test from "node:test";
import assert from "node:assert/strict";
import { formatEnv, parseEnv } from "../priv/env-file.ts";

test("round trip of three variables", () => {
  const vars = {
    AGNTI_ALPHA: "one",
    AGNTI_BETA: "two",
    AGNTI_GAMMA: "three",
  };
  const text = formatEnv(vars);
  assert.equal(text, "AGNTI_ALPHA=one\nAGNTI_BETA=two\nAGNTI_GAMMA=three\n");
  assert.deepEqual(parseEnv(text), vars);
});

test("value with =, spaces and quotes survives", () => {
  const value = `a=b c "quoted" 'single'`;
  const text = formatEnv({ AGNTI_TRICKY: value });
  assert.equal(text, `AGNTI_TRICKY=${value}\n`);
  assert.deepEqual(parseEnv(text), { AGNTI_TRICKY: value });
});

test("value with a newline is refused", () => {
  assert.throws(() => formatEnv({ AGNTI_LINES: "one\ntwo" }), /bad value for AGNTI_LINES/);
  assert.throws(() => parseEnv("AGNTI_LINES=one\ntwo\n"), /line without =/);
});

test("bad names are refused", () => {
  for (const name of ["AGNTI_", "agnti_x", "NODE_OPTIONS", "AGNTI-X"]) {
    assert.throws(
      () => formatEnv({ [name]: "value" }),
      /variable not allowed \(only AGNTI_ names\)/,
      `formatEnv should refuse ${name}`,
    );
    assert.throws(
      () => parseEnv(`${name}=value\n`),
      /variable not allowed \(only AGNTI_ names\)/,
      `parseEnv should refuse ${name}`,
    );
  }
});

test("an empty value round-trips (the code allows empty values)", () => {
  const text = formatEnv({ AGNTI_EMPTY: "" });
  assert.equal(text, "AGNTI_EMPTY=\n");
  assert.deepEqual(parseEnv(text), { AGNTI_EMPTY: "" });
});

test("an empty object gives an empty file and back", () => {
  const text = formatEnv({});
  assert.equal(text, "");
  assert.deepEqual(parseEnv(text), {});
});
