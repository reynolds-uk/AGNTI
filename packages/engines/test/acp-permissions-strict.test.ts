// Review's J4: for the real runner, a permission is denied unless the job's authority grants it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { decideStrict } from "../src/acp/permissions.ts";

const options = [
  { optionId: "a1", name: "Allow once", kind: "allow_once" as const },
  { optionId: "a2", name: "Allow always", kind: "allow_always" as const },
  { optionId: "r1", name: "Reject once", kind: "reject_once" as const },
];
const none = { read: [], write: [], tools: [] };
const chosen = (d: ReturnType<typeof decideStrict>) => (d.outcome.outcome === "selected" ? d.outcome.optionId : "cancelled");

test("with no authority every kind is denied, read and think included", () => {
  for (const kind of ["read", "search", "think", "edit", "delete", "move", "fetch", "execute", "other", undefined]) {
    assert.equal(chosen(decideStrict(none, kind, options)), "r1", String(kind));
  }
});

test("each kind needs its own grant, and is only ever allowed once", () => {
  assert.equal(chosen(decideStrict({ ...none, read: ["workspace"] }, "read", options)), "a1");
  assert.equal(chosen(decideStrict({ ...none, read: ["workspace"] }, "search", options)), "a1");
  assert.equal(chosen(decideStrict({ ...none, read: ["workspace"] }, "edit", options)), "r1");
  assert.equal(chosen(decideStrict({ ...none, write: ["output"] }, "edit", options)), "a1");
  assert.equal(chosen(decideStrict({ ...none, tools: [{ name: "shell", readOnly: false }] }, "execute", options)), "a1");
  assert.equal(chosen(decideStrict({ ...none, tools: [{ name: "fetch", readOnly: true }] }, "fetch", options)), "a1");
  assert.equal(chosen(decideStrict({ ...none, tools: [{ name: "shell", readOnly: false }] }, "fetch", options)), "r1");
  assert.equal(chosen(decideStrict({ read: ["context"], write: ["output"], tools: [] }, "think", options)), "r1");
});

test("no reject option offered: cancelled, never allowed", () => {
  assert.equal(chosen(decideStrict(none, "read", [options[0], options[1]])), "cancelled");
});
