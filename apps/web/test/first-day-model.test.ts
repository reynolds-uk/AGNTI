import test from "node:test";
import assert from "node:assert/strict";
import { FIRST_DAY_TITLE, firstDayRows } from "../src/first-day-model.ts";

const ALL_THREE = [
  "Ask your first question",
  "Load the sample pack",
  "Set up Face ID or Touch ID",
];

test("the group is titled Start here", () => {
  assert.equal(FIRST_DAY_TITLE, "Start here");
});

test("all three rows show when the server says none of the things are done", () => {
  const rows = firstDayRows({ hasNotes: false, hasPacks: false, hasPasskey: false });

  assert.deepEqual(rows.map((row) => row.title), ALL_THREE);
  assert.deepEqual(rows.map((row) => row.go), ["chat", "packs", "passkey"]);
});

test("each row hides alone when its thing is done", () => {
  assert.deepEqual(
    firstDayRows({ hasNotes: true, hasPacks: false, hasPasskey: false }).map((row) => row.title),
    ALL_THREE.slice(1),
  );
  assert.deepEqual(
    firstDayRows({ hasNotes: false, hasPacks: true, hasPasskey: false }).map((row) => row.title),
    [ALL_THREE[0], ALL_THREE[2]],
  );
  assert.deepEqual(
    firstDayRows({ hasNotes: false, hasPacks: false, hasPasskey: true }).map((row) => row.title),
    ALL_THREE.slice(0, 2),
  );
});

test("no rows show when all three things are done", () => {
  assert.deepEqual(firstDayRows({ hasNotes: true, hasPacks: true, hasPasskey: true }), []);
});

test("unknown facts show no row unless the server said the thing is not done", () => {
  assert.deepEqual(firstDayRows({}), []);
  assert.deepEqual(
    firstDayRows({ hasNotes: undefined, hasPacks: null, hasPasskey: null }),
    [],
  );
  assert.deepEqual(
    firstDayRows({ hasNotes: false }).map((row) => row.title),
    [ALL_THREE[0]],
  );
  assert.deepEqual(
    firstDayRows({ hasNotes: "false", hasPacks: 0, hasPasskey: null } as unknown as {
      hasNotes?: boolean | null;
      hasPacks?: boolean | null;
      hasPasskey?: boolean | null;
    }),
    [],
  );
});
