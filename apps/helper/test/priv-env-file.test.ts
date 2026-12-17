import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RESERVED, formatEnv, parseEnv, readEnvFile, writeEnvFile } from "../priv/env-file.ts";

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "agnti-env-"));
}

test("RESERVED covers HOME, PATH, TMPDIR and proxy names", () => {
  for (const name of ["HOME", "PATH", "TMPDIR", "NO_PROXY", "https_proxy", "HTTP_PROXY"]) {
    assert.equal(RESERVED.test(name), true, name);
  }
  assert.equal(RESERVED.test("GATEWAY_KEY"), false);
});

test("round trip sorts by name and keeps values with = and spaces", () => {
  const vars = { AGNTI_ZED: "last", AGNTI_ALPHA: "a=b c", AGNTI_GATEWAY_KEY: "k=1 2" };
  const text = formatEnv(vars);
  assert.equal(text, "AGNTI_ALPHA=a=b c\nAGNTI_GATEWAY_KEY=k=1 2\nAGNTI_ZED=last\n");
  assert.deepEqual(parseEnv(text), vars);
});

test("reserved and lower-case names are refused", () => {
  for (const name of ["HOME", "https_proxy", "lower", "Mixed"]) {
    assert.throws(() => formatEnv({ [name]: "x" }));
    assert.throws(() => parseEnv(`${name}=x\n`));
  }
});

test("a newline or NUL in a value is refused", () => {
  assert.throws(() => formatEnv({ OK: "a\nb" }));
  assert.throws(() => formatEnv({ OK: "a\0b" }));
  assert.throws(() => parseEnv("OK=a\nb\n"));
});

test("parseEnv refuses a repeated name and a line without =", () => {
  assert.throws(() => parseEnv("A=1\nA=2\n"));
  assert.throws(() => parseEnv("A=1\nbroken\n"));
});

test("writeEnvFile gives mode 600 and refuses an existing file", () => {
  const dir = tempDir();
  try {
    const path = join(dir, "env");
    writeEnvFile(path, { AGNTI_A: "1", AGNTI_B: "two words" });
    assert.equal(statSync(path).mode & 0o777, 0o600);
    assert.deepEqual(readEnvFile(path), { AGNTI_A: "1", AGNTI_B: "two words" });
    assert.throws(() => writeEnvFile(path, { AGNTI_A: "other" }));
    assert.deepEqual(readEnvFile(path), { AGNTI_A: "1", AGNTI_B: "two words" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("readEnvFile refuses a file made with mode 644", () => {
  const dir = tempDir();
  try {
    const path = join(dir, "env");
    writeFileSync(path, "A=1\n", { mode: 0o644 });
    chmodSync(path, 0o644);
    assert.throws(() => readEnvFile(path));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
