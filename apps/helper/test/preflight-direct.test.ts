import test from "node:test";
import assert from "node:assert/strict";
import { config, fakeMac } from "./fake-mac.ts";
import {
  Refusal,
  checkFirewall,
  checkJobUser,
  checkSandboxRuntime,
} from "../src/preflight.ts";
import type { System } from "../src/system.ts";

test("the preflight checks pass on a good fake machine", async () => {
  const c = config();
  const fake = fakeMac();

  checkSandboxRuntime(c, fake.sys);

  const uid = await checkJobUser(c, fake.sys, "jobuser1");
  assert.equal(uid, fake.state.users.jobuser1.uid);

  await checkFirewall(c, fake.sys);
});

test("checkSandboxRuntime refuses when the runtime is missing", () => {
  const c = config();
  const fake = fakeMac({ srtVersion: null });

  assert.throws(
    () => checkSandboxRuntime(c, fake.sys),
    (err: unknown) => {
      assert.ok(err instanceof Refusal);
      assert.equal(err.code, "sandbox-runtime-missing");
      return true;
    },
  );
});

test("checkFirewall refuses when the firewall is off", async () => {
  const c = config();
  const fake = fakeMac({ firewallOn: false });

  await assert.rejects(
    () => checkFirewall(c, fake.sys),
    (err: unknown) => {
      assert.ok(err instanceof Refusal);
      assert.equal(err.code, "firewall-off");
      return true;
    },
  );
});

test("checkFirewall refuses when the anchor's rules changed", async () => {
  const c = config();
  const fake = fakeMac({ anchorRules: 5 });

  await assert.rejects(
    () => checkFirewall(c, fake.sys),
    (err: unknown) => {
      assert.ok(err instanceof Refusal);
      assert.equal(err.code, "firewall-rules-changed");
      return true;
    },
  );
});

test("checkFirewall passes on agnti-priv's refusal code", async () => {
  const c = config();
  const fake = fakeMac();
  const reason = "pf-unreadable";
  const sys: System = {
    ...fake.sys,
    run: async () => ({
      code: 1,
      stdout: "",
      stderr: `refused ${reason}: no answer from the packet filter\n`,
    }),
  };

  await assert.rejects(
    () => checkFirewall(c, sys),
    (err: unknown) => {
      assert.ok(err instanceof Refusal);
      assert.equal(err.code, "privileged-refused");
      assert.match(err.message, new RegExp(reason));
      return true;
    },
  );
});
