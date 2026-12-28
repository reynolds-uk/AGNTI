import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runPackCli } from "../src/packs/cli.ts";
import { RecordStore } from "../src/record/record.ts";
import { buildContext } from "../src/record/context.ts";
import { buildMessages } from "../src/chat/prompt.ts";

test("a loaded pack answers a question with its source", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agnti-journey-pack-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const packName = "Shed Plans";
  const itemText = "Use larch for the walls of the made-up shed.";
  const packDir = join(root, "pack");
  mkdirSync(packDir, { recursive: true });
  writeFileSync(
    join(packDir, "pack.json"),
    JSON.stringify({
      packVersion: 1,
      name: packName,
      life: "personal",
      confidential: false,
      files: [{ path: "decisions.md", kind: "decision" }],
    }),
  );
  writeFileSync(join(packDir, "decisions.md"), `# Decisions\n\n- ${itemText}\n`);

  const dataDir = join(root, "data");
  const loaded = runPackCli(packDir, dataDir);
  assert.equal(
    loaded,
    `pack ${packName}: 1 files, 1 items, 0 unchanged\n`
      + 'decisions.md: 1 item, 1 line left out because it does not start with "- "',
  );

  const store = new RecordStore({ path: join(dataDir, "record.sqlite") });
  try {
    const pack = buildContext(store, "larch");
    assert.equal(pack.sources.length, 1);
    const source = pack.sources[0];
    assert.equal(source.n, 1);
    assert.ok(source.text.includes(itemText));
    assert.equal(source.source.title, `${packName}/decisions.md`);
    assert.ok(pack.text.includes(itemText));

    const question = "What did we choose for the shed walls?";
    const messages = buildMessages(question, pack, []);
    const user = messages.at(-1)!;
    assert.equal(user.role, "user");
    assert.ok(user.content.startsWith(pack.text));
    assert.ok(user.content.endsWith(`\n\nQuestion: ${question}`));
    const itemAt = user.content.indexOf(itemText);
    const questionAt = user.content.indexOf(question);
    assert.ok(itemAt >= 0 && questionAt > itemAt, "the item comes before the question");
  } finally {
    store.close();
  }
});
