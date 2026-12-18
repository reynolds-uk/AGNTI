import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gooseAcpArgv } from "../src/goose-launch.ts";

const base = { bin: "/opt/engines/goose-1.63.0/bin/goose", gatewayPort: 4320, model: "qwen3.6:35b-a3b", maxTokens: 4096 };

test("goose: /bin/sh -c with the gateway, the model, a token limit, approve mode, then goose acp", () => {
  const argv = gooseAcpArgv(base);
  assert.equal(argv.length, 3);
  assert.deepEqual(argv.slice(0, 2), ["/bin/sh", "-c"]);
  const s = argv[2];
  for (const part of [
    "GOOSE_PROVIDER=openai", "OPENAI_HOST='http://127.0.0.1:4320'", "OPENAI_BASE_PATH=v1/chat/completions",
    "GOOSE_MODEL='qwen3.6:35b-a3b'", "GOOSE_MAX_TOKENS=4096", "GOOSE_MODE=approve", "GOOSE_TELEMETRY_OFF=1",
    'OPENAI_API_KEY="$AGNTI_GATEWAY_KEY"', "exec '/opt/engines/goose-1.63.0/bin/goose' 'acp'",
  ]) assert.ok(s.includes(part), part);
});

test("goose: the key comes from the job's own variable at run time, never from the command line", () => {
  // A stand-in for goose that prints the variables it was started with.
  const dir = mkdtempSync(join(tmpdir(), "goose-launch-"));
  const bin = join(dir, "goose");
  writeFileSync(bin, "#!/bin/sh\nexec /usr/bin/env\n");
  chmodSync(bin, 0o755);
  const argv = gooseAcpArgv({ ...base, bin });
  const secret = `agk_${"x".repeat(43)}`;
  const r = spawnSync(argv[0], argv.slice(1), { env: { PATH: "/usr/bin:/bin", AGNTI_GATEWAY_KEY: secret }, encoding: "utf8" });
  rmSync(dir, { recursive: true, force: true });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, new RegExp(`^OPENAI_API_KEY=${secret}$`, "m"));
  assert.match(r.stdout, /^OPENAI_HOST=http:\/\/127\.0\.0\.1:4320$/m);
  assert.ok(!argv.join(" ").includes(secret));
});

test("goose: anything that is not plain is refused", () => {
  for (const over of [
    { bin: "goose" }, { bin: "/opt/../goose" }, { bin: "/opt/my goose" }, { bin: "/opt/$(x)" },
    { model: "a'b" }, { model: "a b" }, { model: "" }, { model: "-x" },
    { gatewayPort: 0 }, { gatewayPort: 70000 }, { maxTokens: 0 }, { maxTokens: 32769 }, { maxTokens: 1.5 },
  ]) {
    assert.throws(() => gooseAcpArgv({ ...base, ...over }), undefined, JSON.stringify(over));
  }
});

test("launch: by adapter name; an adapter it cannot start is refused", async () => {
  const { acpLaunchArgv, LAUNCHABLE } = await import("../src/launch.ts");
  assert.deepEqual([...LAUNCHABLE], ["goose"]);
  assert.deepEqual(acpLaunchArgv("goose", base), gooseAcpArgv(base));
  assert.throws(() => acpLaunchArgv("opencode", base), /no ACP launch for adapter: opencode/);
});
