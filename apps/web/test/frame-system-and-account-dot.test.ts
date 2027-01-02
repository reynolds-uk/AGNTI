// T66-61: System marks no tab, and the account dot shows only what System's overview lists, in the same words.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { accountAttention } from "../src/account-attention-model.ts";
import {
  FRAME_ACCOUNT_LABEL,
  FRAME_ATTENTION_WORDS,
  accountSheetRows,
  frameMap,
  frameModel,
} from "../src/frame-model.ts";
import type { FrameAppView, FrameInput, Tab } from "../src/frame-model.ts";
import { accountRowsWithMarkedWrong } from "../src/account-rows-model.ts";
import { systemHub } from "../src/system-hub-model.ts";
import { systemView } from "../src/system-model.ts";
import type { SystemReply, SystemStatus } from "../src/system-model.ts";

const NOW = new Date(2026, 11, 28, 12, 0);
const TABS: readonly Tab[] = ["today", "chat", "projects", "work"];

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

function frame(over: Partial<FrameInput> = {}): FrameAppView {
  const view = frameModel({
    signedIn: true, tab: "today", phase: "online", toast: null, share: null, galleryAddress: "/", ...over,
  });
  if (view.kind !== "app") throw new Error("expected the app frame");
  return view;
}

function reply(over: Partial<SystemStatus> = {}, running: SystemReply["running"] = []): SystemReply {
  return {
    status: {
      version: "2026.12.28",
      schema: 9,
      record: "ok",
      recordReason: null,
      chatModel: { name: "local-model", reachable: true },
      workshop: { configured: true, reachable: true, running: 0 },
      notices: { configured: true, devices: 1 },
      lastBackup: "2026-12-28T02:00:00.000Z",
      factory: { configured: false },
      workers: [],
      startedAt: "2026-12-28T08:00:00.000Z",
      ...over,
    },
    settings: [],
    parts: [],
    running,
  };
}

const NEW_INSTALL: Partial<SystemStatus> = {
  chatModel: { name: null, reachable: null },
  workshop: { configured: false, reachable: null, running: null },
  notices: { configured: false, devices: 0 },
  lastBackup: null,
};

const lostWorker = (name: string): SystemStatus["workers"][number] => ({
  name, kinds: ["research"], reachable: false, checkedAt: "2026-12-28T11:00:00.000Z",
});

// Fault: System marked whichever tab was open last, although it belongs to none of the four.
test("with System open from any tab no tab is current, the title is System and its side entry is", () => {
  const factory = { on: true } as FrameInput["factory"];
  for (const tab of TABS) {
    const view = frame({ tab, systemOpen: true, factoryOpen: true, factory, counts: { [tab]: 2 } });
    assert.equal(view.title, "System", tab);
    assert.equal(view.header.title, "System", tab);
    for (const item of view.nav) {
      assert.equal(item.current, false, `${tab}: ${item.tab}`);
      assert.equal(item.ariaCurrent, null, `${tab}: ${item.tab}`);
      assert.doesNotMatch(item.ariaLabel, /current/, `${tab}: ${item.tab}`);
    }
  }
  const quiet = frameMap("desk", { systemOpen: true }).groups.find((group) => group.id === "quiet")?.items ?? [];
  const system = quiet.find((item) => item.id === "system");
  assert.equal(system?.current, true);
  assert.equal(system?.ariaLabel, "System, current page");
  assert.deepEqual(quiet.filter((item) => item.current === true).map((item) => item.id), ["system"]);
});

test("with System left out or closed the frame is as it was", () => {
  for (const tab of TABS) {
    const view = frame({ tab });
    assert.deepEqual(frame({ tab, systemOpen: false }), view);
    assert.deepEqual(view.nav.filter((item) => item.current).map((item) => item.tab), [tab]);
    assert.notEqual(view.title, "System");
  }
  assert.deepEqual(frameMap("desk", { systemOpen: false }), frameMap("desk"));
  assert.deepEqual(frameMap("phone", { systemOpen: true }), frameMap("phone"));
  assert.deepEqual(frameMap("desk").groups[1]?.items.map((item) => Object.keys(item).sort()), [
    ["id", "label", "slot"], ["id", "label", "slot"],
  ]);
});

// Fault: a new install showed the dot while nothing was wrong.
test("a new install with nothing turned on yet shows no dot", () => {
  const fresh = reply(NEW_INSTALL, [{ key: "notices", title: "Notices", state: "off", line: "Off" }, { key: "app", title: "Your notes", state: "on", line: "In order" }]);
  assert.equal(systemHub(systemView(fresh, NOW)).sentence, "Everything is working.");
  assert.equal(accountAttention(fresh, NOW), null);
  assert.equal(accountAttention(reply(), NOW), null);
});

test("one thing is named as the overview names it and opens the page that holds it", () => {
  const one = reply({ workers: [lostWorker("Desk two")] });
  assert.deepEqual(accountAttention(one, NOW), { words: "Desk two needs a look", section: "workers" });
  const [need] = systemHub(systemView(one, NOW)).needs;
  assert.equal(accountAttention(one, NOW)?.words, `${need?.title} needs a look`);
  assert.equal(accountAttention(one, NOW)?.section, need?.door);
  // Set-up steps still left beside it change neither the words nor the count.
  assert.deepEqual(accountAttention(reply({ ...NEW_INSTALL, workers: [lostWorker("Desk two")] }), NOW), {
    words: "Desk two needs a look", section: "workers",
  });
});

test("each part that needs a look shows the dot, in words that fit it, and leads to its page", () => {
  const bad = (key: string, title: string) => accountAttention(reply({}, [{ key, title, state: "trouble", line: "No." }]), NOW);
  assert.deepEqual(bad("app", "Your notes"), { words: "Your notes need a look", section: "notes" });
  assert.deepEqual(bad("local", "Local AI"), { words: "Local AI needs a look", section: "ais" });
  assert.deepEqual(bad("accounts", "Mail and calendars"), { words: "Mail and calendars need a look", section: "accounts" });
  assert.deepEqual(bad("meetings", "Meetings into words"), { words: "Meetings into words need a look", section: null });
});

test("several things use the overview's own sentence and open the overview, past its cut too", () => {
  const three = reply({ workers: ["one", "two", "three"].map(lostWorker) });
  assert.deepEqual(accountAttention(three, NOW), { words: "3 things need a look.", section: null });
  assert.equal(accountAttention(three, NOW)?.words, systemHub(systemView(three, NOW)).sentence);
  const six = reply({ workers: ["one", "two", "three", "four", "five", "six"].map(lostWorker) });
  assert.deepEqual(accountAttention(six, NOW), { words: "6 things need a look.", section: null });
});

test("a failed reading shows no dot", () => {
  assert.equal(accountAttention(null, NOW), null);
  const hook = source("lazy.tsx").slice(source("lazy.tsx").indexOf("export function useAccountAttention"));
  assert.match(hook, /catch \{[\s\S]*?attentionFinish\(state\.current, Date\.now\(\), false, false\);[\s\S]*?setAttention\(null\);/);
  assert.match(hook, /import\("\.\/account-attention-model\.ts"\)/);
});

// Fault: a screen reader heard only "Something needs a look", and the button opened System without a word.
test("the button's name says the words, and it always opens the account sheet", () => {
  const known = frame({ statusAttention: true, attentionWords: "Chat model needs a look" }).header;
  assert.equal(known.accountAttention, true);
  assert.equal(known.accountLabel, `${FRAME_ACCOUNT_LABEL}. Chat model needs a look`);
  assert.equal(known.accountAttentionWords, "Chat model needs a look");
  assert.equal(known.accountOpens, "account");
  for (const attentionWords of [undefined, null, "", "  ", 7 as unknown as string]) {
    const header = frame({ statusAttention: true, attentionWords }).header;
    assert.equal(header.accountLabel, `${FRAME_ACCOUNT_LABEL}. ${FRAME_ATTENTION_WORDS}`);
  }
  assert.equal(frame({ attentionWords: "Chat model needs a look" }).header.accountLabel, FRAME_ACCOUNT_LABEL);

  const app = source("App.tsx");
  assert.match(app, /const openAccountControl = \(\) => \{ setAccount\(true\); frontPanel\("Account"\); \};/);
  assert.equal((app.match(/frame\.header\.accountLabel/g) ?? []).length, 3);
});

test("no dot, no words and no extra row while System is open", () => {
  const header = frame({ systemOpen: true, statusAttention: true, attentionWords: "Chat model needs a look" }).header;
  assert.equal(header.accountAttention, false);
  assert.equal(header.accountAttentionWords, null);
  assert.equal(header.accountLabel, FRAME_ACCOUNT_LABEL);
});

test("the sheet's first row says the words with the dot, and without a dot the sheet is as it was", () => {
  const plain = accountSheetRows({ desk: true, install: true });
  const rows = accountSheetRows({ desk: true, install: true, attention: "Chat model needs a look" });
  assert.equal(rows[0]?.id, "attention");
  assert.equal(rows[0]?.title, "Chat model needs a look");
  assert.equal(rows[0]?.attention, true);
  assert.deepEqual(rows.slice(1), plain);
  assert.equal(accountRowsWithMarkedWrong(rows)[0]?.id, "attention");
  for (const attention of [undefined, null, "", "  ", true]) {
    assert.deepEqual(accountSheetRows({ desk: true, install: true, attention }), plain);
  }
  assert.equal(plain.some((row) => "attention" in row), false);

  assert.match(source("account-sheet.tsx"), /leading=\{item\.attention === true \? <AttentionDot \/> : undefined\}/);
  const app = source("App.tsx");
  assert.match(app, /attention: frame\.header\.accountAttentionWords/);
  assert.match(app, /if \(row\.id === "attention"\) \{ openSystem\(statusAttention\?\.section \?\? undefined\); return; \}/);
});
