// A page that stayed open over an update finds out, and a page that cannot tell does nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isNewer, scriptIn } from "../src/newer-model.ts";

const page = (name: string): string => `<!doctype html><html><head><script src="/theme.js"></script><script type="module" crossorigin src="/assets/${name}.js"></script></head></html>`;

test("another version is known by the script its page begins with", () => {
  assert.equal(scriptIn(page("index-a1")), "/assets/index-a1.js");
  assert.equal(isNewer("/assets/index-a1.js", page("index-a1")), null);
  assert.equal(isNewer("/assets/index-a1.js", page("index-b2")), "/assets/index-b2.js");
});

test("a page that is not AGNTI's, or a script that is not known, says nothing", () => {
  assert.deepEqual([isNewer(null, page("index-a1")), isNewer("/assets/index-a1.js", "<html>Sign in to the hotel's network</html>"), isNewer("/assets/index-a1.js", "")], [null, null, null]);
});
