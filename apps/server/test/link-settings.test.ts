import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { linkSettings, readToken } from "../src/jobs/link.ts";

function goodEnv(): Record<string, string | undefined> {
  const at = join(tmpdir(), "helper-link-place");
  const env: Record<string, string | undefined> = {
    AGNTI_HELPER_URL: "https://record.example",
    AGNTI_HELPER_TOKEN_PATH: at,
    AGNTI_HELPER_EVERY_MS: "7500",
    AGNTI_HELPER_MAX_RUNNING: "2",
    AGNTI_ENGINE_RESEARCH: "research-one",
    AGNTI_ENGINE_BUILD: "build-one",
    AGNTI_ENGINE_VERSION: "1.2.3",
    AGNTI_JOB_MODELS: "alpha,beta",
    AGNTI_JOB_TIME_LIMIT_S: "600",
  };
  return env;
}

function withDir(run: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "agnti-link-"));
  try {
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function refuses(run: () => unknown, word: string): void {
  assert.throws(run, (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.equal(error.message.includes(word), false);
    return true;
  });
}

test("the link is off when AGNTI_HELPER_URL is unset or empty", () => {
  assert.equal(linkSettings({}), null);
  assert.equal(linkSettings({ AGNTI_HELPER_URL: "" }), null);
});

test("a good set of values is read", () => {
  const env = goodEnv();
  const at = env.AGNTI_HELPER_TOKEN_PATH;
  assert.deepEqual(linkSettings(env), {
    baseUrl: "https://record.example",
    helperTokenPath: at,
    everyMs: 7500,
    maxRunning: 2,
    adapter: { research: "research-one", build: "build-one" },
    adapterVersion: "1.2.3",
    models: ["alpha", "beta"],
    timeLimitSeconds: 600,
  });
});

test("missing optional values use defaults and local http is allowed", () => {
  const at = join(tmpdir(), "helper-link-default");
  const env: Record<string, string | undefined> = {
    AGNTI_HELPER_URL: "http://127.0.0.1:8787",
    AGNTI_HELPER_TOKEN_PATH: at,
    AGNTI_ENGINE_RESEARCH: "research",
    AGNTI_ENGINE_BUILD: "build",
    AGNTI_ENGINE_VERSION: "0.1.0",
    AGNTI_JOB_MODELS: "one",
  };
  const got = linkSettings(env);
  assert.ok(got);
  assert.equal(got.everyMs, 5000);
  assert.equal(got.maxRunning, 1);
  assert.equal(got.timeLimitSeconds, 1800);
});

function wrong(key: string, value: string | undefined): void {
  const env = goodEnv();
  if (value === undefined) {
    delete env[key];
  } else {
    env[key] = value;
  }
  assert.throws(() => linkSettings(env), new RegExp(key));
}

test("each variable is refused when wrong", () => {
  wrong("AGNTI_HELPER_URL", "ftp://record.example");
  wrong("AGNTI_HELPER_URL", "http://record.example:8080");
  wrong("AGNTI_HELPER_URL", "http://127.0.0.1");
  wrong("AGNTI_HELPER_TOKEN_PATH", "relative");
  wrong("AGNTI_HELPER_TOKEN_PATH", undefined);
  wrong("AGNTI_HELPER_EVERY_MS", "999");
  wrong("AGNTI_HELPER_EVERY_MS", "60001");
  wrong("AGNTI_HELPER_MAX_RUNNING", "0");
  wrong("AGNTI_HELPER_MAX_RUNNING", "5");
  wrong("AGNTI_ENGINE_RESEARCH", "Upper");
  wrong("AGNTI_ENGINE_RESEARCH", undefined);
  wrong("AGNTI_ENGINE_BUILD", "");
  wrong("AGNTI_ENGINE_VERSION", "1.2");
  wrong("AGNTI_JOB_MODELS", "");
  wrong("AGNTI_JOB_MODELS", "a,b,c,d,e,f,g,h,i,j,k");
  wrong("AGNTI_JOB_TIME_LIMIT_S", "59");
  wrong("AGNTI_JOB_TIME_LIMIT_S", "7201");
});

test("readToken returns a trimmed mode-600 file owned by the user", () => {
  withDir((dir) => {
    const at = join(dir, "t");
    const word = "t".repeat(32);
    writeFileSync(at, `  ${word}\n`, { mode: 0o600 });
    chmodSync(at, 0o600);
    assert.equal(readToken(at), word);
  });
});

test("readToken refuses group or other permissions", () => {
  withDir((dir) => {
    const at = join(dir, "t");
    const word = "w".repeat(32);
    writeFileSync(at, word, { mode: 0o600 });
    chmodSync(at, 0o644);
    refuses(() => readToken(at), word);
  });
});

test("readToken refuses a symbolic link", () => {
  withDir((dir) => {
    const target = join(dir, "target");
    const link = join(dir, "link");
    const word = "s".repeat(32);
    writeFileSync(target, word, { mode: 0o600 });
    chmodSync(target, 0o600);
    symlinkSync(target, link);
    refuses(() => readToken(link), word);
  });
});

test("readToken refuses a file owned by another user", () => {
  withDir((dir) => {
    const at = join(dir, "t");
    const word = "u".repeat(32);
    writeFileSync(at, word, { mode: 0o600 });
    chmodSync(at, 0o600);
    const owner = process.getuid?.() ?? -1;
    refuses(() => readToken(at, owner + 1), word);
  });
});

test("readToken refuses a directory", () => {
  withDir((dir) => {
    const sub = join(dir, "d");
    mkdirSync(sub, { mode: 0o700 });
    assert.throws(() => readToken(sub));
  });
});

test("readToken refuses content outside 20 to 200 characters", () => {
  withDir((dir) => {
    const at = join(dir, "t");
    const word = "a".repeat(19);
    writeFileSync(at, word, { mode: 0o600 });
    chmodSync(at, 0o600);
    refuses(() => readToken(at), word);
  });
});
