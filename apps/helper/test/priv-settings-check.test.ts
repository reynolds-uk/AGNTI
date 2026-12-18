import test from "node:test";
import assert from "node:assert/strict";
import { checkSettings } from "../priv/settings-check.ts";
import type { PrivConfig } from "../priv/paths.ts";

const c: PrivConfig = {
  workRoot: "/srv/work",
  jobUsers: ["agntijob1"],
  runtimeDir: "/opt/sandbox",
  runtimeCli: "/opt/sandbox/bin/run",
  runtimeTreeSha256: "0".repeat(64),
  node: "/opt/node/bin/node",
  firewallAnchor: "agnti/jobs",
  firewallRulesSha256: "0".repeat(64),
  doors: { gatewayPort: 4320, searchPort: 8888 },
  deny: ["/Users", "/srv/work", "/Volumes"],
  readOnly: ["/opt/engines"],
  sweepRoots: ["/tmp"],
  sweepPrune: [],
  stopWithinMs: 10000,
};
const JOB = "/srv/work/job-1";

function good() {
  return {
    network: {
      allowedDomains: ["127.0.0.1:4320", "127.0.0.1:8888"],
      deniedDomains: [],
      allowLocalBinding: false,
    },
    filesystem: {
      denyRead: ["/Users", "/srv/work", "/Volumes"],
      allowRead: [JOB, "/opt/sandbox", "/opt/node"],
      allowWrite: [JOB],
      denyWrite: [],
    },
  };
}

function settings(mutate: (s: ReturnType<typeof good>) => void): unknown {
  const s = good();
  mutate(s);
  return s;
}

test("accepts good settings and returns the same lists", () => {
  const input = good();
  const out = checkSettings(c, JOB, input);
  assert.deepEqual(out, input);
});

test("strips trailing slashes from allowRead entries", () => {
  const input = good();
  input.filesystem.allowRead = [`${JOB}/`, "/opt/sandbox/", "/opt/node///"];
  const out = checkSettings(c, JOB, input);
  assert.deepEqual(out.filesystem.allowRead, [JOB, "/opt/sandbox", "/opt/node"]);
});

test("accepts allowRead inside a readOnly folder", () => {
  const input = good();
  input.filesystem.allowRead = [JOB, "/opt/engines/x"];
  const out = checkSettings(c, JOB, input);
  assert.deepEqual(out.filesystem.allowRead, [JOB, "/opt/engines/x"]);
});

const cases: { name: string; make: () => unknown; message: string }[] = [
  {
    name: "a third door",
    make: () =>
      settings((s) => {
        s.network.allowedDomains = ["127.0.0.1:4320", "127.0.0.1:8888", "127.0.0.1:4320"];
      }),
    message: "more than two doors",
  },
  {
    name: "a door not in the config",
    make: () =>
      settings((s) => {
        s.network.allowedDomains = ["127.0.0.1:22"];
      }),
    message: "door not allowed: 127.0.0.1:22",
  },
  {
    name: "a door named twice",
    make: () =>
      settings((s) => {
        s.network.allowedDomains = ["127.0.0.1:4320", "127.0.0.1:4320"];
      }),
    message: "a door is named twice",
  },
  {
    name: "allowLocalBinding true",
    make: () =>
      settings((s) => {
        s.network.allowLocalBinding = true;
      }),
    message: "allowLocalBinding must be off",
  },
  {
    name: "allowLocalBinding missing",
    make: () => {
      const s = good();
      delete (s.network as { allowLocalBinding?: boolean }).allowLocalBinding;
      return s;
    },
    message: "network: missing allowLocalBinding",
  },
  {
    name: "allowWrite of the work root",
    make: () =>
      settings((s) => {
        s.filesystem.allowWrite = ["/srv/work"];
      }),
    message: "the job's own folder must be the only writable one",
  },
  {
    name: "two allowWrite entries",
    make: () =>
      settings((s) => {
        s.filesystem.allowWrite = [JOB, "/opt/engines"];
      }),
    message: "the job's own folder must be the only writable one",
  },
  {
    name: "allowRead of a user folder",
    make: () =>
      settings((s) => {
        s.filesystem.allowRead = [JOB, "/Users/example"];
      }),
    message: "allowRead outside the job and its tools: /Users/example",
  },
  {
    name: "allowRead of the whole work root",
    make: () =>
      settings((s) => {
        s.filesystem.allowRead = [JOB, "/srv/work"];
      }),
    message: "allowRead outside the job and its tools: /srv/work",
  },
  {
    name: "allowRead of a sibling job",
    make: () =>
      settings((s) => {
        s.filesystem.allowRead = [JOB, "/srv/work/job-2"];
      }),
    message: "allowRead outside the job and its tools: /srv/work/job-2",
  },
  {
    name: "denyRead without /Volumes",
    make: () =>
      settings((s) => {
        s.filesystem.denyRead = ["/Users", "/srv/work"];
      }),
    message: "denyRead must include /Volumes",
  },
  {
    name: "a path with ..",
    make: () =>
      settings((s) => {
        s.filesystem.allowRead = [JOB, `${JOB}/../job-2`];
      }),
    message: "allowRead: not a plain absolute path",
  },
  {
    name: "an unknown key at the top",
    make: () => ({ ...good(), extra: true }),
    message: "settings: unknown key extra",
  },
  {
    name: "an unknown key in network",
    make: () =>
      settings((s) => {
        (s.network as Record<string, unknown>).extra = true;
      }),
    message: "network: unknown key extra",
  },
  {
    name: "an unknown key in filesystem",
    make: () =>
      settings((s) => {
        (s.filesystem as Record<string, unknown>).extra = true;
      }),
    message: "filesystem: unknown key extra",
  },
];

test("refuses settings wider than the job", () => {
  for (const { name, make, message } of cases) {
    assert.throws(
      () => checkSettings(c, JOB, make()),
      (err: unknown) => {
        assert.equal((err as { code?: unknown }).code, "bad-settings", name);
        assert.ok(
          String((err as Error).message).includes(message),
          `${name}: expected ${message}, got ${(err as Error).message}`,
        );
        return true;
      },
      name,
    );
  }
});
