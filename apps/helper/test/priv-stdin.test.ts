// Order R1: agnti-priv's run hands its own input and output to the job, so ACP reaches the engine.
// Real processes, no root: spawnAs with this test's own uid and gid.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const privFile = fileURLToPath(new URL("../priv/agnti-priv.ts", import.meta.url));

test("run: the job reads agnti-priv's input and writes to its output", async () => {
  const dir = mkdtempSync(join(tmpdir(), "priv-stdin-"));
  try {
    const script = join(dir, "start.ts");
    writeFileSync(script, `import { realDeps } from ${JSON.stringify(privFile)};
const d = realDeps();
const r = await d.spawnAs(process.getuid!(), process.getgid!(), ${JSON.stringify(dir)}, "/bin/cat", [], { PATH: "/usr/bin:/bin" }, 5000);
process.stderr.write("exit " + r.code + "\\n");
`);
    const child = spawn(process.execPath, ["--no-warnings", script], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (b) => { out += b; });
    child.stderr.on("data", (b) => { err += b; });
    child.stdin.write('{"jsonrpc":"2.0","id":1,"method":"initialize"}\n');
    child.stdin.end();
    const code = await new Promise<number | null>((r) => child.on("close", r));
    assert.equal(code, 0, err);
    assert.equal(out, '{"jsonrpc":"2.0","id":1,"method":"initialize"}\n');
    assert.match(err, /exit 0/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
