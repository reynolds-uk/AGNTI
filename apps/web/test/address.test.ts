import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { pushAddress, replaceAddress } from "../src/address.ts";

test("pushAddress passes the address through unchanged", () => {
  const calls: unknown[][] = [];
  const win = {
    history: {
      pushState(...args: unknown[]) { calls.push(args); },
      replaceState() { throw new Error("unexpected replace"); },
    },
  };
  assert.equal(pushAddress("/work?x=1#top", win), true);
  assert.deepEqual(calls, [[null, "", "/work?x=1#top"]]);
});

test("replaceAddress passes the address through unchanged", () => {
  const calls: unknown[][] = [];
  const win = {
    history: {
      pushState() { throw new Error("unexpected push"); },
      replaceState(...args: unknown[]) { calls.push(args); },
    },
  };
  assert.equal(replaceAddress("/chat", win), true);
  assert.deepEqual(calls, [[null, "", "/chat"]]);
});

test("a browser that throws gives false and does not throw", () => {
  const win = {
    history: {
      pushState() { throw new Error("SecurityError"); },
      replaceState() { throw new Error("SecurityError"); },
    },
  };
  assert.equal(pushAddress("/today", win), false);
  assert.equal(replaceAddress("/today", win), false);
});

test("a missing window gives false", () => {
  assert.equal(pushAddress("/today", undefined), false);
  assert.equal(replaceAddress("/today", undefined), false);
  assert.equal(pushAddress("/today", null as never), false);
  assert.equal(replaceAddress("/today", null as never), false);
});

test("no source file calls history.pushState or history.replaceState outside address.ts", () => {
  const root = fileURLToPath(new URL("../src", import.meta.url));
  const direct = /history\.(?:pushState|replaceState)/;
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && /\.(?:ts|tsx)$/.test(entry.name)) files.push(full);
    }
  };
  walk(root);
  const offenders = files.filter((file) => {
    if (file === join(root, "address.ts")) return false;
    return direct.test(readFileSync(file, "utf8"));
  });
  assert.deepEqual(offenders, []);
});
