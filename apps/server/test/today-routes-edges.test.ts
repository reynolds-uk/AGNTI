import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { todayBody, briefBody } from "../src/http/today-routes.ts";

function clock(time: { value: number }) {
  return () => new Date(time.value).toISOString();
}

function open(prefix = "agnti-today-edges-") {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  const time = { value: Date.parse("2026-12-17T09:00:00Z") };
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: clock(time) });
  const done = () => {
    rmSync(dir, { recursive: true, force: true });
  };
  return { store, done };
}

const unreadable = { status: 500, body: { error: "the record cannot be read" } };
const moment = new Date("2026-12-17T09:00:00Z");

test("today with an invalid Date returns the unreadable body", () => {
  const { store, done } = open();
  try {
    assert.deepEqual(todayBody(store.db, new Date("not a date")), unreadable);
  } finally {
    done();
  }
});

test("the brief with an invalid Date returns the unreadable body", () => {
  const { store, done } = open();
  try {
    assert.deepEqual(briefBody(store.db, new Date("not a date")), unreadable);
  } finally {
    done();
  }
});

test("today with a null database returns the unreadable body", () => {
  assert.deepEqual(todayBody(null as never, moment), unreadable);
});

test("the brief with a null database returns the unreadable body", () => {
  assert.deepEqual(briefBody(null as never, moment), unreadable);
});

test("today with an array database returns the unreadable body", () => {
  assert.deepEqual(todayBody([] as never, moment), unreadable);
});

test("the brief with an object database returns the unreadable body", () => {
  assert.deepEqual(briefBody({} as never, moment), unreadable);
});

test("today with a string where a Date belongs returns the unreadable body", () => {
  const { store, done } = open();
  try {
    assert.deepEqual(todayBody(store.db, "2026-12-17T09:00:00Z" as never), unreadable);
  } finally {
    done();
  }
});

test("the brief with null where a Date belongs returns the unreadable body", () => {
  const { store, done } = open();
  try {
    assert.deepEqual(briefBody(store.db, null as never), unreadable);
  } finally {
    done();
  }
});

test("calling today twice with the same Date gives the same answer", () => {
  const { store, done } = open();
  try {
    const first = todayBody(store.db, moment);
    const second = todayBody(store.db, moment);
    assert.deepEqual(second, first);
  } finally {
    done();
  }
});

test("calling the brief twice with the same Date gives the same answer", () => {
  const { store, done } = open();
  try {
    const first = briefBody(store.db, moment);
    const second = briefBody(store.db, moment);
    assert.deepEqual(second, first);
  } finally {
    done();
  }
});

test("today accepts the earliest representable Date", () => {
  const { store, done } = open();
  try {
    assert.equal(todayBody(store.db, new Date(0)).status, 200);
  } finally {
    done();
  }
});

test("today accepts the largest representable Date", () => {
  const { store, done } = open();
  try {
    assert.equal(todayBody(store.db, new Date(8640000000000000)).status, 200);
  } finally {
    done();
  }
});

test("today just past the largest representable Date returns the unreadable body", () => {
  const { store, done } = open();
  try {
    assert.deepEqual(todayBody(store.db, new Date(8640000000000001)), unreadable);
  } finally {
    done();
  }
});

test("the brief at the earliest representable Date reports madeAt at the epoch", () => {
  const { store, done } = open();
  try {
    const response = briefBody(store.db, new Date(0));
    assert.deepEqual(response.body, {
      headline: "Nothing needs you this morning.",
      sections: [],
      madeAt: "1970-01-01T00:00:00.000Z",
    });
  } finally {
    done();
  }
});

test("the brief at the largest representable Date reports madeAt at the boundary", () => {
  const { store, done } = open();
  try {
    const response = briefBody(store.db, new Date(8640000000000000));
    assert.deepEqual(response.body, {
      headline: "Nothing needs you this morning.",
      sections: [],
      madeAt: "+275760-09-13T00:00:00.000Z",
    });
  } finally {
    done();
  }
});

test("today works with spaces, quotes, emoji and non-English letters in the folder path", () => {
  const { store, done } = open('agnti today "ü" 🚀-');
  try {
    assert.equal(todayBody(store.db, moment).status, 200);
  } finally {
    done();
  }
});
