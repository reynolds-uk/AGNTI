// The helper's run(): a process the program leaves behind must not keep the helper waiting (P3 tests on the
// workshop machine, 18th December: a job's child held agnti-priv's output open for 10 minutes past the lease).
// Real processes, started by /bin/sh -c; no file is written or run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { nodeSystem, EXIT_GRACE_MS } from "../src/system.ts";

const kill = (pid: string) => { try { process.kill(Number(pid), "SIGKILL"); } catch { /* already gone */ } };

test("a program that exits while its child still holds the output: run returns soon after, with the program's own result", async () => {
  const t = Date.now();
  const r = await nodeSystem().run("/bin/sh", ["-c", "/bin/sleep 30 & echo $!; exit 3"], { timeoutMs: 20_000 });
  const ms = Date.now() - t;
  kill(r.stdout.trim().split("\n")[0]);
  assert.equal(r.code, 3);
  assert.equal(r.timedOut, false);
  assert.match(r.stdout, /^\d+\n$/);
  assert.ok(ms < EXIT_GRACE_MS + 3000, `returned after ${ms} ms`);
});

test("a program killed at its time limit while its child holds the output: run returns, timed out", async () => {
  const t = Date.now();
  const r = await nodeSystem().run("/bin/sh", ["-c", "/bin/sleep 30 & echo $!; wait"], { timeoutMs: 500 });
  const ms = Date.now() - t;
  kill(r.stdout.trim().split("\n")[0]);
  assert.equal(r.timedOut, true);
  assert.ok(ms < 500 + EXIT_GRACE_MS + 3000, `returned after ${ms} ms`);
});

test("a program with no child left: run returns at once with all its output", async () => {
  const t = Date.now();
  const r = await nodeSystem().run("/bin/sh", ["-c", "echo one; echo two >&2"], { timeoutMs: 5000 });
  assert.equal(r.code, 0);
  assert.equal(r.stdout, "one\n");
  assert.equal(r.stderr, "two\n");
  assert.ok(Date.now() - t < 1500);
});
