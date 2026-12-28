import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkPack } from "../../../packages/shared/src/pack.ts";
import { RecordStore } from "../src/record/record.ts";
import { readPack } from "../src/packs/read-pack.ts";
import { importPack } from "../src/packs/import.ts";

const dir = fileURLToPath(new URL("../../../packs/sample/", import.meta.url));

function openRecord(t: { after: (fn: () => void) => void }): RecordStore {
  const tmp = mkdtempSync(join(tmpdir(), "agnti-example-pack-"));
  const store = new RecordStore({ path: join(tmp, "record.sqlite") });
  t.after(() => {
    store.close();
    rmSync(tmp, { recursive: true, force: true });
  });
  return store;
}

test("the sample pack passes checkPack, reads 30 items and imports", (t) => {
  const manifest: unknown = JSON.parse(readFileSync(join(dir, "pack.json"), "utf8"));
  const checked = checkPack(manifest);
  assert.equal(checked.ok, true);

  const pack = readPack(dir);
  const items = pack.files.flatMap((file) => file.items);
  assert.equal(items.length, 30);

  const store = openRecord(t);
  importPack(store, pack);

  const hits = store.search("cladding");
  const decision = hits.find((hit) => hit.item.kind === "decision");
  assert.ok(decision);
  // Source titles are "<pack name>/<file path>", as in import-pack.test.ts.
  assert.equal(decision.item.source.title, "Sample garden project with measurements, supplier quotes and joinery notes/decisions.md");
});
