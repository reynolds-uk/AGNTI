// The frame map: where every destination lives on a phone and on a desk, and every Account row in order.
import test from "node:test";
import assert from "node:assert/strict";
import {
  FRAME_ACCOUNT_ROWS,
  FRAME_ADD_NOTE_LABEL,
  FRAME_ACCOUNT_LABEL,
  FRAME_DESK_QUIET,
  FRAME_FACTORY_LABEL,
  FRAME_SEARCH_NAV_LABEL,
  FRAME_SYSTEM_LABEL,
  FRAME_TABS,
  accountRows,
  accountSheetRows,
  frameMap,
} from "../src/frame-model.ts";
import type { FactoryReply } from "../src/factory-model.ts";

const FACTORY_READY: FactoryReply = {
  on: true,
  status: {
    updatedAt: "2026-12-20T11:55:00.000Z",
    loop: "running",
    today: { passed: 4, failed: 0 },
    tasks: [],
  },
};

const REQUIRED_ACCOUNT_TITLES = [
  "System",
  "Appearance",
  "Notices",
  "Schedules",
  "Model rules",
  "Workers",
  "Put AGNTI on your home screen",
  "Shortcuts",
  "This device and sign out",
];

function ownUnique(values: readonly string[]): void {
  assert.equal(new Set(values).size, values.length, values.join(", "));
}

test("both layouts start with the four tabs in order", () => {
  assert.deepEqual(FRAME_TABS.map((item) => item.label), ["Today", "Chat", "Projects", "Work"]);
  for (const layout of ["phone", "desk"] as const) {
    const map = frameMap(layout);
    assert.equal(map.layout, layout);
    assert.deepEqual(
      map.groups[0]?.items.map((item) => item.label),
      ["Today", "Chat", "Projects", "Work"],
      layout,
    );
  }
  assert.equal(frameMap("unknown").layout, "phone");
  assert.equal(frameMap(null).layout, "phone");
});

test("a desk adds the quiet Search and System group after the four tabs", () => {
  const desk = frameMap("desk");
  assert.equal(desk.groups.length, 2);
  assert.equal(desk.groups[1]?.id, "quiet");
  assert.deepEqual(
    desk.groups[1]?.items.map((item) => item.id),
    ["search", "system"],
  );
  assert.deepEqual(
    desk.groups[1]?.items.map((item) => item.label),
    [FRAME_SEARCH_NAV_LABEL, FRAME_SYSTEM_LABEL],
  );
  assert.deepEqual(
    FRAME_DESK_QUIET.map((item) => item.label),
    ["Search", "System"],
  );
  assert.equal(desk.groups[1]?.items.every((item) => item.slot === "side-quiet"), true);

  const phone = frameMap("phone");
  assert.equal(phone.groups.length, 1);
  assert.equal(phone.groups[0]?.items.some((item) => item.id === "search" || item.id === "system"), false);
});

test("a desk adds Factory after System only when a factory is set up", () => {
  const desk = frameMap("desk", { factory: FACTORY_READY });
  assert.deepEqual(
    desk.groups[1]?.items.map((item) => item.id),
    ["search", "system", "factory"],
  );
  assert.deepEqual(
    desk.controls.map((item) => item.id),
    ["today", "chat", "projects", "work", "search", "system", "factory", "add-note", "account"],
  );
  assert.equal(desk.groups[1]?.items[2]?.label, FRAME_FACTORY_LABEL);
  assert.equal(desk.groups[1]?.items[2]?.slot, "side-quiet");
  assert.equal(FRAME_FACTORY_LABEL, "Factory");

  const off = frameMap("desk", { factory: { on: false } });
  assert.deepEqual(off.groups[1]?.items.map((item) => item.id), ["search", "system"]);

  const phone = frameMap("phone", { factory: FACTORY_READY });
  assert.deepEqual(
    phone.controls.map((item) => item.id),
    ["today", "chat", "projects", "work", "add-note", "account"],
  );
  assert.equal(phone.groups.some((group) => group.items.some((item) => item.id === "factory")), false);
});

test("every destination is reachable exactly once on a phone and on a desk, with Account last", () => {
  for (const layout of ["phone", "desk"] as const) {
    const map = frameMap(layout);
    const ids = map.controls.map((item) => item.id);
    ownUnique(ids);
    assert.equal(map.controls[map.controls.length - 1]?.id, "account", layout);
    assert.equal(map.account.id, "account");
    assert.equal(map.account.last, true);
    assert.equal(map.account.label, FRAME_ACCOUNT_LABEL);
    assert.deepEqual(map.groups.flatMap((group) => group.items), map.controls.slice(0, -2));
  }

  const phone = frameMap("phone");
  assert.deepEqual(
    phone.controls.map((item) => item.id),
    ["today", "chat", "projects", "work", "add-note", "account"],
  );
  const desk = frameMap("desk");
  assert.deepEqual(
    desk.controls.map((item) => item.id),
    ["today", "chat", "projects", "work", "search", "system", "add-note", "account"],
  );

  const deskWithFactory = frameMap("desk", { factory: FACTORY_READY });
  const idsWithFactory = deskWithFactory.controls.map((item) => item.id);
  ownUnique(idsWithFactory);
  assert.equal(idsWithFactory[idsWithFactory.length - 1], "account");
  assert.deepEqual(idsWithFactory, [
    "today", "chat", "projects", "work", "search", "system", "factory", "add-note", "account",
  ]);
});

test("Add a note sits in the same header slot on every screen and every layout", () => {
  for (const layout of ["phone", "desk"] as const) {
    const map = frameMap(layout);
    assert.deepEqual(
      map.addNote,
      { id: "add-note", label: FRAME_ADD_NOTE_LABEL, slot: "header-end" },
      layout,
    );
    assert.deepEqual(map.controls[map.controls.length - 2], map.addNote, layout);
  }
  assert.equal(FRAME_ADD_NOTE_LABEL, "Add a note");
});

test("the Account sheet lists every row in one written order with a line of what it is", () => {
  assert.deepEqual(
    FRAME_ACCOUNT_ROWS.map((row) => row.title),
    REQUIRED_ACCOUNT_TITLES,
  );
  assert.deepEqual(
    accountSheetRows({ desk: true, install: true }).map((row) => row.title),
    REQUIRED_ACCOUNT_TITLES,
  );
  const phone = accountSheetRows({ desk: false, install: true });
  assert.deepEqual(
    phone.map((row) => row.title),
    REQUIRED_ACCOUNT_TITLES.filter((title) => title !== "Shortcuts"),
  );
  const noInstall = accountSheetRows({ desk: true, install: false });
  assert.deepEqual(
    noInstall.map((row) => row.title),
    REQUIRED_ACCOUNT_TITLES.filter((title) => title !== "Put AGNTI on your home screen"),
  );
  assert.deepEqual(accountRows({ desk: true, install: true }), accountSheetRows({ desk: true, install: true }));
});

test("each Account row is a distinct plain row with a sentence saying what it is", () => {
  for (const row of FRAME_ACCOUNT_ROWS) {
    assert.match(row.title, /^[A-Z]/);
    assert.doesNotMatch(row.title + row.line, /!/);
    assert.match(row.line, /^[A-Z][^!?]*\.$/, row.id);
    assert.equal(row.line.trim(), row.line);
    ownUnique(FRAME_ACCOUNT_ROWS.map((item) => item.id));
    ownUnique(FRAME_ACCOUNT_ROWS.map((item) => item.title));
  }
  const lines = FRAME_ACCOUNT_ROWS.map((row) => row.line);
  ownUnique(lines);
});

test("only shortcuts is desk only and only the home screen row waits for its condition", () => {
  for (const row of FRAME_ACCOUNT_ROWS) {
    assert.equal(row.deskOnly, row.id === "shortcuts", row.id);
    assert.equal(row.needsInstall, row.id === "install", row.id);
  }
  assert.deepEqual(
    accountSheetRows({ desk: false, install: false }).map((row) => row.id),
    ["system", "appearance", "notices", "schedules", "model-rules", "workers", "device"],
  );
  assert.deepEqual(
    accountSheetRows({ desk: true, install: true }).map((row) => row.id),
    FRAME_ACCOUNT_ROWS.map((row) => row.id),
  );
  assert.deepEqual(
    accountSheetRows({ desk: false, install: true }).map((row) => row.title),
    [
      "System", "Appearance", "Notices", "Schedules", "Model rules", "Workers",
      "Put AGNTI on your home screen", "This device and sign out",
    ],
  );
});

test("what is about jobs has a row only where a second computer runs them", () => {
  assert.deepEqual(accountSheetRows({ jobs: false }).map((row) => row.id), ["system", "appearance", "notices", "device"]);
  assert.deepEqual(accountSheetRows({ jobs: true }), accountSheetRows({}));
});

test("wrong shapes and missing conditions give the same safe Account rows and never throw", () => {
  const shapes: unknown[] = [undefined, null, false, true, 0, 42, "desk", [], {}, Object.create(null), new Date(0)];
  for (const shape of shapes) {
    assert.deepEqual(
      accountSheetRows(shape).map((row) => row.id),
      ["system", "appearance", "notices", "schedules", "model-rules", "workers", "device"],
    );
  }
  const throwing = {
    get desk(): boolean { throw new Error("blocked"); },
    get install(): boolean { throw new Error("blocked"); },
  };
  assert.deepEqual(
    accountSheetRows(throwing).map((row) => row.id),
    ["system", "appearance", "notices", "schedules", "model-rules", "workers", "device"],
  );
  // Rows handed to a screen are copies, so one screen cannot change the shared list.
  const first = accountSheetRows({ desk: true, install: true });
  first[0].title = "Changed elsewhere";
  assert.equal(FRAME_ACCOUNT_ROWS[0].title, "System");
  assert.equal(accountSheetRows({ desk: true, install: true })[0].title, "System");
});
