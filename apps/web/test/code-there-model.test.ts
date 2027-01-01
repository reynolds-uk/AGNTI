import { test } from "node:test";
import assert from "node:assert/strict";
import { belongsTo, parseThere, twice } from "../src/code-there-model.ts";

const here = [{ id: 1, name: "Shoplane.co.uk" }, { id: 2, name: "Garden room" }, { id: 3, name: "Lumen" }, { id: 4, name: "Lumens" }, { id: 5, name: "wonderworks.io" }];

test("code is offered the project of the same name, or all but one letter of a long one, and nothing it cannot be sure of", () => {
  assert.equal(belongsTo("sam/shoplane", here), 1);
  assert.equal(belongsTo("sam/garden-room", here), 2);
  assert.equal(belongsTo("sam/lumen", here), 3);
  assert.equal(belongsTo("sam/wonderwoks", here), 5, "a letter is missing");
  // Fault: the code of client A was offered the project of client B.
  for (const [repo, name] of [["me/client-a", "Client B"], ["me/client-a", "Client"], ["me/team-2", "Team 3"]] as const) assert.equal(belongsTo(repo, [{ id: 1, name }]), null, repo);
  assert.equal(belongsTo("sam/lumin", here), null, "a short name must be the same");
  assert.equal(belongsTo("sam/garden", here), null);
  assert.equal(belongsTo("sam/shoplane", [...here, { id: 9, name: "Shoplane" }]), null, "two could be meant");
  assert.equal(belongsTo("sam/---", here), null);
});

test("two of them never go to one project, and any number may be new", () => {
  assert.equal(twice([{ repo: "a/a", into: null }, { repo: "a/b", into: null }, { repo: "a/c", into: 1 }]), null);
  assert.match(twice([{ repo: "a/a", into: 1 }, { repo: "a/b", into: 1 }])!, /same project/);
});

test("what cannot be read is left out", () => {
  assert.deepEqual(parseThere({ there: [{ repo: "a/b", private: false, at: "2026-12-30T10:00:00Z" }, { repo: "ab" }, null] }), [{ repo: "a/b", private: false, at: "2026-12-30T10:00:00Z" }]);
  assert.equal(parseThere({}), null);
});
