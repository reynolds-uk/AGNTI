// A note whose reply was lost on the way is not saved a second time, and one that is meant anew is.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import { RecordStore } from "../src/record/record.ts";
import { SavedOnce } from "../src/record/saved-once.ts";

test("the same save sent again gives back the same note", async () => {
  const root = mkdtempSync(join(tmpdir(), "agnti-save-once-"));
  const data = join(root, "data");
  const server = await startServer({ dataDir: data, port: 0 });
  try {
    const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
    const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
    const signedIn = await fetch(`${server.url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code }) });
    const cookie = signedIn.headers.get("set-cookie")!.split(";")[0]!;
    const post = async (path: string, body: object, save?: string): Promise<{ status: number; id: number; undoUntil: string }> => {
      const res = await fetch(server.url + path, { method: "POST", headers: { ...H, cookie, ...(save === undefined ? {} : { "X-AGNTI-Save": save }) }, body: JSON.stringify(body) });
      const reply = await res.json() as { item?: { id: number }; undoUntil?: string };
      return { status: res.status, id: reply.item?.id ?? 0, undoUntil: reply.undoUntil ?? "" };
    };
    const note = { text: "Ring the glazier", kind: "note" };
    const first = await post("/api/records", note, "save-number-1");
    const again = await post("/api/records", note, "save-number-1");
    assert.deepEqual([first.status, again.status], [201, 200]);
    assert.equal(again.id, first.id);
    assert.equal(again.undoUntil, first.undoUntil);
    // Other words under the same number are not swallowed, and neither is a note that is meant a second time.
    assert.notEqual((await post("/api/records", { ...note, text: "Ring the glazier today" }, "save-number-1")).id, first.id);
    assert.notEqual((await post("/api/records", note, "save-number-2")).id, first.id);
    assert.notEqual((await post("/api/records", note)).id, first.id);
    // Taken back meanwhile: whoever sends it again wants it.
    const third = await post("/api/records", { ...note, text: "Open in April" }, "save-number-3");
    await post(`/api/records/${third.id}/undo`, {});
    const anew = await post("/api/records", { ...note, text: "Open in April" }, "save-number-3");
    assert.equal(anew.status, 201);
    assert.notEqual(anew.id, third.id);
    // It arrived openly, the reply was lost, and it was made confidential before the second try: no open one stays beside it.
    const gate = { text: "The gate opens with GATEWORDS", kind: "note" };
    const open = await post("/api/records", gate, "save-number-4");
    const closed = await post("/api/records", { ...gate, confidential: true }, "save-number-4");
    assert.deepEqual([closed.status, closed.id === open.id], [201, false]);
    assert.equal((await post("/api/records", { ...gate, confidential: true }, "save-number-4")).id, closed.id);
    assert.equal((await post(`/api/records/${closed.id}/undo`, {})).status, 200, "it can be taken back like any other");
    const seen = await (await fetch(`${server.url}/api/records?q=GATEWORDS`, { headers: { ...H, cookie } })).text();
    assert.doesNotMatch(seen, new RegExp(`"id":${open.id}\\b`));
    const store = new RecordStore({ path: join(data, "record.sqlite") });
    try { assert.deepEqual([store.get(open.id)?.retractedAt === null, store.get(closed.id)?.confidential], [false, true]); } finally { store.close(); }
  } finally {
    await server.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("numbers are forgotten after a day, the oldest go first when there are many, and a strange one is not kept", () => {
  let now = 0;
  const once = new SavedOnce(() => now);
  once.keep("save-number-1", { a: 1 }, 7);
  assert.equal(once.find("save-number-1", { a: 1 }), 7);
  now = 25 * 60 * 60 * 1000;
  assert.equal(once.find("save-number-1", { a: 1 }), null);
  for (let i = 0; i < 1001; i += 1) once.keep(`save-many-${i}`, {}, i + 1);
  assert.equal(once.find("save-many-0", {}), null);
  assert.equal(once.find("save-many-1000", {}), 1001);
  for (const id of ["short", "x".repeat(65), "with a space here", ["save-number-9"], undefined]) { once.keep(id, {}, 1); assert.equal(once.find(id, {}), null); }
});
