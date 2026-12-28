// T88-02: the door on POST /mcp: the settings, the key, the origin and the count.
import test from "node:test";
import assert from "node:assert/strict";
import { createMcpMeter, mcpSettings, originAllowed, tokenMatches } from "../src/mcp/gate.ts";

test("the door: off unless switched on and given a key file; the key is compared whole", () => {
  assert.deepEqual(mcpSettings({}), { on: false, reason: "switched off", offers: "work", token: null });
  assert.deepEqual(mcpSettings({ AGNTI_MCP: "on" }), { on: false, reason: "no key file is set", offers: "work", token: null });
  assert.equal(mcpSettings({ AGNTI_MCP_OFFERS: "ALL" }).offers, "all");
  assert.equal(mcpSettings({ AGNTI_MCP_OFFERS: "everything" }).offers, "work");
  const key = "k".repeat(40);
  assert.equal(tokenMatches(`Bearer ${key}`, key), true);
  for (const wrong of [undefined, "", key, `bearer ${key}`, `Bearer ${key} `, `Bearer ${key}x`, `Bearer ${key.slice(1)}`, ["Bearer", key]]) {
    assert.equal(tokenMatches(wrong, key), false, String(wrong));
  }
  assert.equal(tokenMatches(`Bearer ${key}`, null), false);
  assert.equal(tokenMatches("Bearer ", ""), false);
});

test("the door: a program sends no Origin; a web page does, and only the server's own passes", () => {
  assert.equal(originAllowed(undefined, "record.example:8443"), true);
  assert.equal(originAllowed("https://record.example:8443", "record.example:8443"), true);
  for (const origin of ["https://elsewhere.example", "null", "", "https://record.example", "ftp://record.example:8443", 7]) {
    assert.equal(originAllowed(origin, "record.example:8443"), false, String(origin));
  }
  assert.equal(originAllowed("https://record.example:8443", undefined), false);
});

test("the door: calls are counted by the minute and reads by the day, and nothing asked is kept", () => {
  let at = new Date(2026, 11, 24, 9, 0, 5);
  const meter = createMcpMeter(() => at, 3);
  assert.deepEqual([meter.allow(), meter.allow(), meter.allow(), meter.allow()], [true, true, true, false]);
  at = new Date(2026, 11, 24, 9, 1, 0);
  assert.equal(meter.allow(), true);
  meter.read();
  meter.read();
  assert.equal(meter.status().readsToday, 2);
  assert.equal(meter.status().lastReadAt, at.toISOString());
  at = new Date(2026, 11, 25, 0, 0, 1);
  assert.equal(meter.status().readsToday, 0);
  meter.read();
  assert.equal(meter.status().readsToday, 1);
  assert.deepEqual(Object.keys(meter.status()).sort(), ["lastReadAt", "readsToday"]);
});
