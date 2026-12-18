import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { attention } from "../src/attention/today.ts";
import { briefFromRecord } from "../src/brief/from-record.ts";
import { briefPushText } from "../src/notify/brief-push.ts";

const NOW = "2026-12-17T09:00:00.000Z";

function clock() {
  let t = Date.parse("2026-12-17T08:00:00Z");
  return () => new Date((t += 60_000)).toISOString();
}

function open() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-confidential-brief-"));
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: clock() });
  const done = () => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { store, done };
}

test("a confidential commitment reaches neither Today, the brief nor its push", () => {
  const { store, done } = open();
  try {
    const sourceId = store.addSource({ kind: "conversation", title: "Planning chat" });
    const privateItem = store.save({
      kind: "commitment",
      text: "Pay the solicitor today",
      origin: "said",
      sourceId,
      confidential: true,
    });
    assert.equal(privateItem.confidential, true);
    const publicItem = store.save({
      kind: "commitment",
      text: "Send the invoice today",
      origin: "said",
      sourceId,
      confidential: false,
    });
    assert.equal(publicItem.confidential, false);

    const today = attention(store.db, NOW);
    const todayText = JSON.stringify(today);
    const brief = briefFromRecord(store.db, new Date(NOW));
    const briefText = JSON.stringify(brief);
    const pushText = JSON.stringify(briefPushText(brief));

    assert.doesNotMatch(todayText, /Pay the solicitor/);
    assert.doesNotMatch(briefText, /Pay the solicitor/);
    assert.doesNotMatch(pushText, /Pay the solicitor/);

    assert.match(todayText, /Send the invoice/);
    assert.match(briefText, /Send the invoice/);
  } finally {
    done();
  }
});
