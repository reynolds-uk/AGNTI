// Whether the companies' own programs take the words AGNTI starts them with. Each is started as AGNTI would start it, signed in
// to nothing, and must then say that nobody is signed in: one that does not know a switch, or takes one for the question, says
// something else. It asks no company anything. AGNTI_REAL_PROGRAMS names the folders with the programs in them; without it, nothing is tried.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { ask, findProgram, signedIn } from "../src/ai-door/run.ts";
import { TOOLS } from "../src/ai-door/tools.ts";

const places = (process.env.AGNTI_REAL_PROGRAMS ?? "").split(delimiter).filter((p) => p !== "");
for (const tool of TOOLS) {
  // One without a company has nobody to sign in to, and one that turns to free models would ask those.
  if (tool.status === null || tool.planOnly !== undefined) continue;
  const program = findProgram(tool, places);
  test(`${tool.name}'s program knows the words it is started with`, { skip: program === null ? "its program is not here" : false }, async () => {
    const home = mkdtempSync(join(homedir(), ".agnti-real-"));
    const was = { ...process.env };
    process.env.HOME = home;
    delete process.env.XDG_CONFIG_HOME; delete process.env.XDG_DATA_HOME;
    try {
      const folders = [...places, "/usr/bin", "/bin"];
      assert.notEqual((await signedIn(tool, program!, folders)).signedIn, true, "nobody may be signed in here");
      const end = await ask({ tool, program: program!, folders, model: null, system: "Answer with one word.", prompt: "Say the word ready.", onPiece: () => {}, totalMs: 60_000 });
      assert.deepEqual([end.ok, end.ok ? null : end.why], [false, "signed-out"], JSON.stringify(end));
    } finally { process.env.HOME = was.HOME; rmSync(home, { recursive: true, force: true }); }
  });
}
