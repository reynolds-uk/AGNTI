// T88-04: System's "Other AI apps" model, door words and the one read of GET /api/mcp/status.
import test from "node:test";
import assert from "node:assert/strict";
import {
  SYSTEM_APPS_ADDRESS_TITLE,
  SYSTEM_APPS_CONFIG_LINE,
  SYSTEM_APPS_DOCS_HREF,
  SYSTEM_APPS_DOCS_LABEL,
  SYSTEM_APPS_ERROR_TITLE,
  SYSTEM_APPS_LEAD,
  SYSTEM_APPS_OFFERS_TITLE,
  SYSTEM_APPS_READS_TITLE,
  SYSTEM_APPS_STATE_TITLE,
  SYSTEM_APPS_TITLE,
  SYSTEM_APPS_UNREADABLE,
  isMcpStatus,
  mcpAddress,
  mcpDoorLine,
  mcpStatusView,
  parseMcpStatus,
} from "../src/system-apps-model.ts";
import { getMcpStatus } from "../src/system-api.ts";
import type { FetchLike } from "../src/system-api.ts";
import { onSignedOut } from "../src/signed-out.ts";

const NOW = new Date(2026, 11, 20, 12, 0, 0);

function localIso(day: number, hour: number, minute: number): string {
  return new Date(2026, 11, day, hour, minute, 0).toISOString();
}

function reply(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    on: true,
    reason: null,
    offers: "work",
    path: "/mcp",
    readsToday: 3,
    lastReadAt: localIso(20, 10, 15),
    ...overrides,
  };
}

test("the section's fixed words say what this is and where it is switched on and off", () => {
  assert.equal(SYSTEM_APPS_TITLE, "Other AI apps");
  assert.equal(
    SYSTEM_APPS_LEAD,
    "Another AI app can read your notes here. It cannot change anything, and is never offered a confidential one.",
  );
  assert.equal(SYSTEM_APPS_CONFIG_LINE, "This is switched on and off in the settings file on the computer AGNTI runs on.");
  assert.equal(SYSTEM_APPS_DOCS_HREF, "https://agnti.ai/docs/other-apps");
  assert.equal(SYSTEM_APPS_DOCS_LABEL, "How other AI apps are set up");
  assert.equal(SYSTEM_APPS_STATE_TITLE, "State");
  assert.equal(SYSTEM_APPS_OFFERS_TITLE, "What is offered");
  assert.equal(SYSTEM_APPS_READS_TITLE, "Reads today");
  assert.equal(SYSTEM_APPS_ADDRESS_TITLE, "Address for the app");
  assert.equal(SYSTEM_APPS_ERROR_TITLE, "The other AI apps status could not be loaded");
  assert.equal(SYSTEM_APPS_UNREADABLE, "Cannot be read");
});

test("parseMcpStatus keeps a clean copy of a good reply", () => {
  const good = reply();
  assert.equal(isMcpStatus(good), true);
  assert.deepEqual(parseMcpStatus(good), {
    on: true,
    reason: null,
    offers: "work",
    path: "/mcp",
    readsToday: 3,
    lastReadAt: localIso(20, 10, 15),
  });
  assert.deepEqual(parseMcpStatus(reply({ extra: "ignored" })), parseMcpStatus(good));
  assert.deepEqual(parseMcpStatus(reply({ on: false, reason: "no key file is set", readsToday: 0, lastReadAt: null })), {
    on: false,
    reason: "no key file is set",
    offers: "work",
    path: "/mcp",
    readsToday: 0,
    lastReadAt: null,
  });
});

test("a reply of the wrong shape cannot be read and never throws", () => {
  const getterBomb = Object.defineProperty({}, "on", {
    enumerable: true,
    get() {
      throw new Error("boom");
    },
  });
  for (const bad of [
    null,
    undefined,
    42,
    "text",
    [],
    {},
    reply({ on: "yes" }),
    reply({ on: true, reason: "switched off" }),
    reply({ on: false, reason: null }),
    reply({ on: false, reason: "   " }),
    reply({ on: false, reason: 7 }),
    reply({ offers: "everything" }),
    reply({ offers: null }),
    reply({ path: "" }),
    reply({ path: "mcp" }),
    reply({ path: 42 }),
    reply({ readsToday: -1 }),
    reply({ readsToday: 1.5 }),
    reply({ readsToday: Number.NaN }),
    reply({ readsToday: "3" }),
    reply({ lastReadAt: 42 }),
    reply({ lastReadAt: "" }),
    reply({ lastReadAt: "not a time" }),
    getterBomb,
  ]) {
    assert.equal(parseMcpStatus(bad), null, String(bad));
    assert.equal(isMcpStatus(bad), false, String(bad));
    assert.equal(mcpStatusView(bad, NOW), null, String(bad));
    assert.equal(mcpDoorLine(bad, NOW), "Cannot be read", String(bad));
  }
  for (const key of ["on", "reason", "offers", "path", "readsToday", "lastReadAt"]) {
    const missing = reply();
    delete missing[key];
    assert.equal(parseMcpStatus(missing), null, key);
  }
});

test("when it is on the door says what is offered and how many reads happened today", () => {
  const work = mcpStatusView(reply({ offers: "work", readsToday: 3 }), NOW);
  assert.ok(work);
  assert.equal(work.stateWords, "On");
  assert.equal(work.stateLine, "On");
  assert.equal(work.doorLine, "On · Work projects · 3 reads today");
  assert.equal(work.attention, false);
  assert.equal(work.offersWords, "Work projects only");
  assert.equal(work.readsTodayWords, "3 reads today");
  assert.equal(work.lastReadWords, "Last read today at 10:15");

  const personal = mcpStatusView(reply({ offers: "personal", readsToday: 1 }), NOW);
  assert.equal(personal?.doorLine, "On · Personal projects · 1 read today");
  assert.equal(personal?.offersWords, "Personal projects only");
  assert.equal(personal?.readsTodayWords, "1 read today");

  const all = mcpStatusView(reply({ offers: "all", readsToday: 0, lastReadAt: null }), NOW);
  assert.equal(all?.doorLine, "On · All projects · No reads today");
  assert.equal(all?.offersWords, "All projects, and items in no project");
  assert.equal(all?.readsTodayWords, "No reads today");
  assert.equal(all?.lastReadWords, "Nothing has read it yet");
  assert.equal(all?.attention, false);
});

test("large read counts stay whole in the reads words and the door", () => {
  const many = mcpStatusView(reply({ offers: "personal", readsToday: 12480 }), NOW);
  assert.ok(many);
  assert.equal(many.readsTodayWords, "12480 reads today");
  assert.equal(many.doorLine, "On · Personal projects · 12480 reads today");
  assert.equal(many.offersWords, "Personal projects only");
  assert.equal(many.attention, false);
});

test("when it is off the door gives the server's reason, and only a real fault needs a look", () => {
  const switchedOff = mcpStatusView(
    reply({ on: false, reason: "switched off", readsToday: 0, lastReadAt: null }),
    NOW,
  );
  assert.ok(switchedOff);
  assert.equal(switchedOff.stateWords, "Off");
  assert.equal(switchedOff.stateLine, "Off: switched off");
  assert.equal(switchedOff.doorLine, "Off");
  assert.equal(switchedOff.attention, false);
  assert.equal(switchedOff.reason, "switched off");
  assert.equal(switchedOff.offersWords, "Work projects only");

  const noKey = mcpStatusView(
    reply({ on: false, reason: "no key file is set", offers: "personal", readsToday: 1 }),
    NOW,
  );
  assert.equal(noKey?.stateWords, "Off");
  assert.equal(noKey?.stateLine, "Off: no key file is set");
  assert.equal(noKey?.doorLine, "Off: no key file is set");
  assert.equal(noKey?.attention, true);
  assert.equal(noKey?.reason, "no key file is set");
  assert.equal(mcpDoorLine(reply({ on: false, reason: "the key file is missing" }), NOW), "Off: the key file is missing");
});

test("the last read is written in the app's date words, never a raw time", () => {
  const yesterday = mcpStatusView(reply({ lastReadAt: localIso(19, 10, 15) }), NOW);
  assert.equal(yesterday?.lastReadWords, "Last read yesterday at 10:15");
  const earlier = mcpStatusView(reply({ lastReadAt: localIso(5, 9, 5) }), NOW);
  assert.equal(earlier?.lastReadWords, "Last read the 5th at 09:05");
  const none = mcpStatusView(reply({ lastReadAt: null }), NOW);
  assert.equal(none?.lastReadWords, "Nothing has read it yet");
});

test("the address to give an app is this page's origin followed by the server's path", () => {
  assert.equal(mcpAddress("https://record.example.test", "/mcp"), "https://record.example.test/mcp");
  assert.equal(mcpAddress("https://record.example.test/", "/mcp"), "https://record.example.test/mcp");
  assert.equal(mcpAddress("https://record.example.test", "mcp"), "https://record.example.test/mcp");
  assert.equal(mcpAddress("", "/mcp"), "/mcp");
});

function standIn(status: number, body: unknown): { fetchFn: FetchLike; calls: string[] } {
  const calls: string[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push(`${init.method} ${url} ${String(init.credentials)}`);
    const text = typeof body === "string" ? body : JSON.stringify(body);
    return new Response(text, { status, headers: { "Content-Type": "application/json" } });
  };
  return { fetchFn, calls };
}

test("getMcpStatus reads the route and accepts only a well-formed reply", async () => {
  const good = reply();
  const { fetchFn, calls } = standIn(200, good);
  assert.deepEqual(await getMcpStatus(fetchFn), parseMcpStatus(good));
  assert.deepEqual(calls, ["GET /api/mcp/status same-origin"]);

  await assert.rejects(
    getMcpStatus(standIn(200, reply({ offers: "some" })).fetchFn),
    /The answer from AGNTI could not be read\./,
  );
  await assert.rejects(
    getMcpStatus(standIn(200, "not json").fetchFn),
    /The answer from AGNTI could not be read\./,
  );
  await assert.rejects(
    getMcpStatus(standIn(500, { error: "The record is not available." }).fetchFn),
    /The record is not available\./,
  );
  const failing: FetchLike = async () => {
    throw new TypeError("Failed to fetch");
  };
  await assert.rejects(getMcpStatus(failing), TypeError);
});

test("getMcpStatus signs out on 401", async () => {
  let signedOutCalls = 0;
  const off = onSignedOut(() => { signedOutCalls += 1; });
  try {
    await assert.rejects(
      getMcpStatus(standIn(401, { error: "Sign in first." }).fetchFn),
      /Sign in first\./,
    );
    assert.equal(signedOutCalls, 1);
  } finally {
    off();
  }
});
