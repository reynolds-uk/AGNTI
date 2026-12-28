// The desk side list names the Factory only when a factory is set up.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { FactoryReply, FactoryStatus } from "../src/factory-model.ts";
import type { FactoryNeed } from "../src/factory-needs-model.ts";
import type { FrameAppView, FrameInput, FrameView } from "../src/frame-model.ts";
import {
  FRAME_FACTORY_LABEL,
  FRAME_TABS,
  frameFactoryItem,
  frameMap,
  frameModel,
} from "../src/frame-model.ts";

const AT = "2026-12-20T11:50:00.000Z";

function status(overrides: Partial<FactoryStatus> = {}): FactoryStatus {
  return {
    updatedAt: "2026-12-20T11:55:00.000Z",
    loop: "running",
    today: { passed: 4, failed: 0 },
    tasks: [],
    ...overrides,
  };
}

function reply(overrides: Partial<FactoryStatus> = {}): FactoryReply {
  return { on: true, status: status(overrides) };
}

function need(task: string, overrides: Partial<FactoryNeed> = {}): FactoryNeed {
  return { task, reason: "failed-every-try", at: AT, ...overrides };
}

function input(overrides: Partial<FrameInput> = {}): FrameInput {
  return {
    signedIn: true,
    tab: "today",
    phase: "online",
    toast: null,
    share: null,
    galleryAddress: "/today",
    ...overrides,
  };
}

function appFrame(view: FrameView): FrameAppView {
  assert.equal(view.kind, "app");
  if (view.kind !== "app") throw new Error("expected the app frame");
  return view;
}

test("no factory set up leaves the side list and the phone bar unchanged", () => {
  assert.equal(FRAME_FACTORY_LABEL, "Factory");
  for (const factory of [null, undefined, { on: false } as FactoryReply]) {
    const view = appFrame(frameModel(input({ factory })));
    assert.equal(view.factory, null);
    assert.deepEqual(view.nav.map((item) => item.tab), FRAME_TABS.map((item) => item.tab));
    assert.equal(frameFactoryItem(factory), null);
    const desk = frameMap("desk", { factory });
    assert.deepEqual(desk.groups[1]?.items.map((item) => item.id), ["search", "system"]);
    assert.equal(desk.controls.some((item) => item.id === "factory"), false);
  }
  const loading = appFrame(frameModel(input({ factory: null })));
  assert.equal(loading.factory, null);
});

test("a factory set up adds one quiet Factory item after System with no badge", () => {
  const ready = reply();
  const view = appFrame(frameModel(input({ factory: ready })));
  assert.ok(view.factory);
  assert.equal(view.factory.id, "factory");
  assert.equal(view.factory.label, "Factory");
  assert.equal(view.factory.slot, "side-quiet");
  assert.equal(view.factory.current, false);
  assert.equal(view.factory.count, null);
  assert.equal(view.factory.badge, null);
  assert.equal(view.factory.ariaLabel, "Factory");

  const desk = frameMap("desk", { factory: ready });
  assert.deepEqual(
    desk.groups[1]?.items.map((item) => item.id),
    ["search", "system", "factory"],
  );
  assert.equal(desk.groups[1]?.items[2]?.label, "Factory");

  const phone = frameMap("phone", { factory: ready });
  assert.deepEqual(phone.controls.map((item) => item.id), [
    "today", "chat", "projects", "work", "add-note", "account",
  ]);
  assert.equal(phone.groups.some((group) => group.items.some((item) => item.id === "factory")), false);
});

test("a factory that needs you carries the count and a screen reader hears it", () => {
  const three = reply({
    needsYou: [
      need("T66-01"),
      need("T66-02", { reason: "held" }),
      need("T66-03", { reason: "stopped-by-the-time-limit" }),
    ],
  });
  const view = appFrame(frameModel(input({ factory: three })));
  assert.ok(view.factory);
  assert.equal(view.factory.count, 3);
  assert.equal(view.factory.badge, "3");
  assert.equal(view.factory.ariaLabel, "Factory, 3 need you");

  const one = appFrame(frameModel(input({
    factory: reply({ needsYou: [need("T66-01")] }),
  })));
  assert.equal(one.factory?.count, 1);
  assert.equal(one.factory?.badge, "1");
  assert.equal(one.factory?.ariaLabel, "Factory, 1 needs you");

  const many = appFrame(frameModel(input({
    factory: reply({ needsYou: Array.from({ length: 12 }, (_, index) => need(`T66-${index}`)) }),
  })));
  assert.equal(many.factory?.count, 12);
  assert.equal(many.factory?.badge, "9+");
  assert.equal(many.factory?.ariaLabel, "Factory, 9+ need you");

  const failed = appFrame(frameModel(input({
    factory: reply({
      tasks: [{ id: "T66-01", title: "A failed task", state: "failed" }],
    }),
  })));
  assert.equal(failed.factory?.badge, "1");
  assert.equal(failed.factory?.ariaLabel, "Factory, 1 needs you");

  const stopped = appFrame(frameModel(input({
    factory: reply({ loop: "stopped" }),
  })));
  assert.equal(stopped.factory?.badge, "1");
  assert.equal(stopped.factory?.ariaLabel, "Factory, 1 needs you");
});

test("the Factory item is current while the Factory is open and the tabs are not", () => {
  const ready = reply();
  const view = appFrame(frameModel(input({ factory: ready, factoryOpen: true })));
  assert.equal(view.factory?.current, true);
  assert.equal(view.factory?.ariaLabel, "Factory, current page");
  assert.equal(view.nav.some((item) => item.current), false);

  const desk = frameMap("desk", { factory: ready, factoryOpen: true });
  const item = desk.groups[1]?.items.find((entry) => entry.id === "factory");
  assert.equal(item?.current, true);
  assert.equal(item?.ariaLabel, "Factory, current page");

  const offline = appFrame(frameModel(input({
    factory: reply({ needsYou: [need("T66-01")] }),
    factoryOpen: true,
  })));
  assert.equal(offline.factory?.current, true);
  assert.equal(offline.factory?.ariaLabel, "Factory, 1 needs you, current page");
});

test("a factory problem stays in the side list and malformed replies never throw", () => {
  const problem = appFrame(frameModel(input({
    factory: { on: true, problem: "The status file is not valid JSON." },
  })));
  assert.ok(problem.factory);
  assert.equal(problem.factory.id, "factory");

  for (const bad of [42, "factory", [], new Date(0), { on: true }, { on: true, status: null }]) {
    assert.equal(frameFactoryItem(bad), null);
    const view = appFrame(frameModel(input({ factory: bad as unknown as FactoryReply })));
    assert.equal(view.factory, null);
  }
});

test("the side list draws the Factory icon, current mark and badge, and the app opens it like the sheet", () => {
  const nav = readFileSync(
    fileURLToPath(new URL("../src/frame-nav.tsx", import.meta.url)),
    "utf8",
  );
  assert.match(nav, /import \{[^}]*Factory[^}]*\} from "lucide-react"/);
  assert.match(nav, /aria-label=\{item\.ariaLabel \?\? item\.label\}/);
  assert.match(nav, /aria-current=\{item\.current \? "page" : undefined\}/);
  assert.match(nav, /NavBadge badge=\{badge\}/);

  const app = readFileSync(
    fileURLToPath(new URL("../src/App.tsx", import.meta.url)),
    "utf8",
  );
  assert.match(app, /factoryOpen: beingBuilt/);
  assert.match(app, /if \(id === "factory"\) openFactory\(\);/);
  assert.match(app, /useFactory\(signedIn === true && \(desk \|\| account \|\| beingBuilt\)\)/);
});
