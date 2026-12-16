import { test } from "node:test";
import assert from "node:assert/strict";
import { normaliseRules, rulesHash, rulesMatch } from "../priv/firewall.ts";

const rules = [
  "block drop in quick on lo0 from 127.0.0.1 to any",
  "pass in quick on lo0 proto tcp from 192.0.2.1 to 127.0.0.1 port 8080",
  "block drop out quick from any to 192.0.2.1",
  "pass out quick on lo0 proto tcp from 127.0.0.1 to 192.0.2.1 port 443",
].join("\n");

test("normaliseRules drops comments, blank lines and No ALTQ, and collapses spacing", () => {
  const out = [
    "# anchor rules",
    "No ALTQ support in kernel",
    "",
    "  block   drop in quick   on lo0 from 127.0.0.1 to any  ",
    "pass in quick on lo0 proto tcp from 192.0.2.1 to 127.0.0.1 port 8080",
  ].join("\n");
  assert.deepEqual(normaliseRules(out), [
    "block drop in quick on lo0 from 127.0.0.1 to any",
    "pass in quick on lo0 proto tcp from 192.0.2.1 to 127.0.0.1 port 8080",
  ]);
});

test("same rules with different spacing and a blank line match", () => {
  const recorded = rulesHash(rules);
  const spaced = [
    "  block   drop  in quick on lo0 from 127.0.0.1 to any",
    "",
    "pass in quick on lo0 proto tcp from 192.0.2.1 to 127.0.0.1 port 8080",
    "block drop out quick from any to 192.0.2.1",
    "\tpass out quick on lo0 proto tcp from 127.0.0.1 to 192.0.2.1 port 443  ",
  ].join("\n");
  assert.equal(rulesHash(spaced), recorded);
  assert.equal(rulesMatch(spaced, recorded), true);
});

test("a missing line does not match", () => {
  const recorded = rulesHash(rules);
  const missing = rules.split("\n").slice(0, 3).join("\n");
  assert.equal(rulesMatch(missing, recorded), false);
});

test("an extra pass all does not match", () => {
  const recorded = rulesHash(rules);
  const extra = `${rules}\npass all`;
  assert.equal(rulesMatch(extra, recorded), false);
});

test("a lone pass all fails even with its own hash recorded", () => {
  const passAll = "pass all";
  const recorded = rulesHash(passAll);
  assert.equal(rulesMatch(passAll, recorded), false);
});

test("a reordered set does not match", () => {
  const recorded = rulesHash(rules);
  const lines = rules.split("\n");
  const reordered = [lines[1], lines[0], lines[2], lines[3]].join("\n");
  assert.equal(rulesMatch(reordered, recorded), false);
});
