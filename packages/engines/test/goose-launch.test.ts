import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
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
  // The launch line is run for real by /bin/sh, with only its last words, `exec '<goose>' 'acp'`, swapped for this
  // test's own Node printing the two variables Goose would get. No file is written or run: the loop's job sandbox
  // refuses to run a script from its temp folder ("bad interpreter: Operation not permitted", 18th December).
  const argv = gooseAcpArgv(base);
  const tail = ` exec '${base.bin}' 'acp'`;
  assert.ok(argv[2].endsWith(tail), "the line ends by starting goose");
  const show = 'for (const k of ["OPENAI_API_KEY", "OPENAI_HOST"]) console.log(k + "=" + (process.env[k] ?? ""))';
  const line = `${argv[2].slice(0, -tail.length)} exec '${process.execPath}' -e '${show}'`;
  const secret = `agk_${"x".repeat(43)}`;
  const r = spawnSync(argv[0], [argv[1], line], { env: { PATH: "/usr/bin:/bin", AGNTI_GATEWAY_KEY: secret }, encoding: "utf8" });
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
