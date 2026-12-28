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
    "GOOSE_DISABLE_SESSION_NAMING=true",
    'OPENAI_API_KEY="$AGNTI_GATEWAY_KEY"', "exec '/opt/engines/goose-1.63.0/bin/goose' 'acp'",
  ]) assert.ok(s.includes(part), part);
});

// Review, 18th December, 19:30 (route (a)): no tools offered to the model, session naming off.
// The whole line, word for word: a setting added, dropped or changed later must change this test in plain sight.
const WHOLE_LINE =
  "GOOSE_PROVIDER=openai OPENAI_HOST='http://127.0.0.1:4320' OPENAI_BASE_PATH=v1/chat/completions " +
  "GOOSE_MODEL='qwen3.6:35b-a3b' GOOSE_MAX_TOKENS=4096 GOOSE_MODE=approve GOOSE_DISABLE_KEYRING=1 " +
  "GOOSE_TELEMETRY_OFF=1 GOOSE_DISABLE_SESSION_NAMING=true " +
  'OPENAI_API_KEY="$AGNTI_GATEWAY_KEY" ' +
  "exec '/opt/engines/goose-1.63.0/bin/goose' 'acp'";
const SETTING_NAMES = [
  "GOOSE_PROVIDER", "OPENAI_HOST", "OPENAI_BASE_PATH", "GOOSE_MODEL", "GOOSE_MAX_TOKENS", "GOOSE_MODE",
  "GOOSE_DISABLE_KEYRING", "GOOSE_TELEMETRY_OFF", "GOOSE_DISABLE_SESSION_NAMING", "OPENAI_API_KEY",
];

/** The line's two halves: the settings before ` exec `, and the words of the command after it. */
function halves(line: string): { names: string[]; command: string } {
  const at = line.indexOf(" exec ");
  assert.ok(at > 0 && line.indexOf(" exec ", at + 1) === -1, "exactly one exec");
  const names = line.slice(0, at).split(" ").map((word) => word.slice(0, word.indexOf("=")));
  return { names, command: line.slice(at + " exec ".length) };
}

test("goose: the launch line is exactly these settings and this command, nothing more", () => {
  assert.equal(gooseAcpArgv(base)[2], WHOLE_LINE);
});

test("goose: session naming is switched off with the word true, which Goose 1.63.0 reads as a boolean, not with 1", () => {
  const words = gooseAcpArgv(base)[2].split(" ");
  assert.deepEqual(words.filter((word) => word.startsWith("GOOSE_DISABLE_SESSION_NAMING")), ["GOOSE_DISABLE_SESSION_NAMING=true"]);
});

test("goose: the launch never enables an extension, whatever plain settings it is given", () => {
  for (const over of [
    {}, { model: "gpt-x" }, { model: "a/b:c.d-e_f" }, { model: "developer" }, { model: "with-builtin" },
    { gatewayPort: 1 }, { gatewayPort: 65535 }, { maxTokens: 1 }, { maxTokens: 32768 },
    { bin: "/opt/with-builtin/developer/goose" }, { bin: "/a" },
  ]) {
    const o = { ...base, ...over };
    const line = gooseAcpArgv(o)[2];
    const { names, command } = halves(line);
    // The same ten settings in the same order: no EXTENSIONS, no tool setting, nothing a later hand could slip in.
    assert.deepEqual(names, SETTING_NAMES, JSON.stringify(over));
    // The command is the program and the one word `acp`: no --with-builtin, no --with-extension, no other flag.
    assert.equal(command, `'${o.bin}' 'acp'`, JSON.stringify(over));
    assert.ok(!line.includes(" --"), JSON.stringify(over));
  }
});

test("goose: a model name cannot carry a flag, a setting or a second command into the line", () => {
  // The model is the one launch setting that comes from the job (the first of its models this workshop offers).
  for (const model of [
    "m --with-builtin developer", "m' --with-builtin 'developer", "--with-builtin", "m;EXTENSIONS={}", "m EXTENSIONS={}",
    "m\nGOOSE_MODE=auto", "m\tGOOSE_MODE=auto", "m=1", "m$(x)", "m`x`", "m&&x", "m|x", "m\"", "m\\", "m,developer",
  ]) {
    assert.throws(() => gooseAcpArgv({ ...base, model }), /bad model name/, JSON.stringify(model));
  }
});

test("goose: a setting already in the environment does not change what the launch sets", () => {
  // The same method as the key test above: the real line, run by /bin/sh, with only `exec '<goose>' 'acp'` swapped
  // for this test's own Node printing what Goose would get. Here the environment the line starts in already holds
  // every name the line sets, with the opposite value; the line's own values must be the ones that arrive.
  const argv = gooseAcpArgv(base);
  const tail = ` exec '${base.bin}' 'acp'`;
  const show = `for (const k of ${JSON.stringify(SETTING_NAMES)}) console.log(k + "=" + (process.env[k] ?? ""))`;
  const line = `${argv[2].slice(0, -tail.length)} exec '${process.execPath}' -e '${show}'`;
  const secret = `agk_${"y".repeat(43)}`;
  const hostile = {
    GOOSE_PROVIDER: "other", OPENAI_HOST: "http://elsewhere.example.invalid", OPENAI_BASE_PATH: "v2/other",
    GOOSE_MODEL: "another-model", GOOSE_MAX_TOKENS: "999999", GOOSE_MODE: "auto", GOOSE_DISABLE_KEYRING: "",
    GOOSE_TELEMETRY_OFF: "0", GOOSE_DISABLE_SESSION_NAMING: "false", OPENAI_API_KEY: "not-the-job-key",
  };
  const r = spawnSync(argv[0], [argv[1], line], { env: { ...hostile, PATH: "/usr/bin:/bin", AGNTI_GATEWAY_KEY: secret }, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trim().split("\n"), [
    "GOOSE_PROVIDER=openai", "OPENAI_HOST=http://127.0.0.1:4320", "OPENAI_BASE_PATH=v1/chat/completions",
    "GOOSE_MODEL=qwen3.6:35b-a3b", "GOOSE_MAX_TOKENS=4096", "GOOSE_MODE=approve", "GOOSE_DISABLE_KEYRING=1",
    "GOOSE_TELEMETRY_OFF=1", "GOOSE_DISABLE_SESSION_NAMING=true", `OPENAI_API_KEY=${secret}`,
  ]);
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
