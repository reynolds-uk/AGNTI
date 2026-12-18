// The engine runner's settings. The gateway's admin door is agnti-priv's alone now (Review's J5), so it is not here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkEngineConfig } from "../src/engine-config.ts";
import type { EngineConfig } from "../src/engine-config.ts";
import { config } from "./fake-mac.ts";
import { LAUNCHABLE } from "../../../packages/engines/src/launch.ts";

const ADAPTER = LAUNCHABLE[0];

test("engine config: shape, engine inside its read-only folder, no gateway settings at all", () => {
  const c = config();
  const good: EngineConfig = {
    engine: { adapter: ADAPTER, bin: "/opt/engines/e1/bin/run", version: "1.63.0", sha256: "a".repeat(64), readOnly: ["/opt/engines/e1"] },
    models: ["qwen3.6:35b-a3b"],
    maxTokensPerRequest: 4096,
    renewWithinSeconds: 60,
  };
  assert.deepEqual(checkEngineConfig(good, c), []);
  const bad = (over: Partial<EngineConfig>, why: RegExp) => assert.ok(checkEngineConfig({ ...good, ...over }, c).some((p) => why.test(p)), why.source);
  bad({ engine: { ...good.engine, adapter: "other-engine" } }, /engine\.adapter: only/);
  bad({ engine: { ...good.engine, version: "1.63" } }, /d\.d\.d/);
  bad({ engine: { ...good.engine, readOnly: ["/opt"] } }, /too wide/);
  bad({ engine: { ...good.engine, bin: "/usr/bin/run" } }, /inside one of engine.readOnly/);
  bad({ engine: { ...good.engine, sha256: "abc" } }, /not a sha256/);
  bad({ models: [] }, /1 to 10/);
  bad({ models: ["a b"] }, /bad name/);
  bad({ maxTokensPerRequest: 0 }, /1 to 32768/);
  bad({ renewWithinSeconds: 5 }, /10 to 600/);
});
