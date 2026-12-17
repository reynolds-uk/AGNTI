import { test } from "node:test";
import assert from "node:assert/strict";
import { jobEnvironment, shellWord, wrappedCommand } from "../src/environment.ts";

test("the job environment keeps only the allowed variables and sets HOME and TMPDIR", () => {
  const home = "/srv/work/job-1/h";
  const env = jobEnvironment(
    {
      PATH: "/usr/bin",
      LANG: "en_GB.UTF-8",
      LC_ALL: "C",
      TZ: "UTC",
      TERM: "xterm-256color",
      SSH_AUTH_SOCK: "/tmp/agent.sock",
      AWS_PROFILE: "work",
      UNDEFINED: undefined,
    },
    home,
  );
  assert.deepEqual(env, {
    PATH: "/usr/bin",
    LANG: "en_GB.UTF-8",
    LC_ALL: "C",
    TZ: "UTC",
    TERM: "xterm-256color",
    HOME: home,
    TMPDIR: `${home}/tmp`,
  });
  assert.ok(!("SSH_AUTH_SOCK" in env));
  assert.ok(!("AWS_PROFILE" in env));
  assert.ok(!("UNDEFINED" in env));
});

test("the job environment sets HOME and TMPDIR even from an empty base", () => {
  const home = "/srv/work/job-2/h";
  assert.deepEqual(jobEnvironment({}, home), { HOME: home, TMPDIR: `${home}/tmp` });
});

test("shellWord single-quotes a word with a quote, a space and an empty string", () => {
  assert.equal(shellWord("plain"), "'plain'");
  assert.equal(shellWord("it's"), `'it'\\''s'`);
  assert.equal(shellWord("a b"), "'a b'");
  assert.equal(shellWord(""), "''");
});

test("shellWord refuses a word containing a NUL", () => {
  assert.throws(() => shellWord("a\0b"), /NUL/);
});

test("wrappedCommand clears NO_PROXY and no_proxy before the quoted command", () => {
  const cmd = wrappedCommand(["/opt/engine/bin/run", "--brief", "it's here"]);
  assert.equal(cmd, `NO_PROXY= no_proxy= exec '/opt/engine/bin/run' '--brief' 'it'\\''s here'`);
  assert.ok(cmd.startsWith("NO_PROXY= no_proxy= exec "));
});

test("wrappedCommand throws when there is no command", () => {
  assert.throws(() => wrappedCommand([]), /no command/);
});
