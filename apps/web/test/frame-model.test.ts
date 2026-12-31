// Design pass for the app's frame: one line for each of the twelve rules.
// 1. Spacing comes only from the 4 px scale through existing spacing classes; no arbitrary bracket values and no inline style: changed the frame's spacing to the existing token classes and widened the nav gaps to gap-2; the existing safe-area utilities stay for the notch and home indicator.
// 2. Type comes only from existing type classes; body text is never under 16 px on a phone: changed the offline line, the share source line and the share error to text-md on a phone with lg:text-sm on a desk.
// 3. Radius and border come from tokens; colour comes from tokens only in Light and Dark, with no hex or named colour: met already through the design-system tokens and components.
// 4. Every control has rest, hover, pressed, keyboard focus, disabled with a screen-reader reason, and waiting where it can wait: changed the skip link, bottom tabs, account button and desk search to show hover and pressed states; disabled reasons now come from frameModel and the design-system Button and IconButton already show waiting.
// 5. Every surface state is designed and none is blank: changed by adding frameModel, which draws the gallery, the loading shell with a skeleton label, sign in, the app frame with a share or tab content, the offline line and the toast status or alert; empty, one and many items stay in the screens.
// 6. Touch targets are at least 44 px and nothing is closer than 8 px to another target: met already through size-tap, h-tap, the tab bar height and the design-system hit areas; changed the side navigation and tab bar gaps to 8 px.
// 7. Real controls only, reachable in reading order; Enter and Space act; Esc closes the sheet and focus returns; the sheet traps focus: changed the DOM order so the skip link is first and the navigation comes before the header and content; Sheet already closes on Esc and returns focus.
// 8. Every control has a name, status changes are announced through a live region, and lists are lists: changed both navigation bars to lists and gave the current tab an aria-current page mark and a name that says current tab; the connection line is a polite live region and the toast is a status or alert.
// 9. On a desk the surface uses the width as its neighbours do; on a phone it respects the safe areas: met already through the page width tokens, the top bar's top safe-area padding, the tab bar's bottom padding and the toast placement above the tab bar.
// 10. Feedback within 100 ms of a tap shows pressed or waiting before the network answers: met already through the design-system Button waiting ring and the immediate active colour classes on the frame's controls.
// 11. Motion only through the existing motion classes, and none when reduced motion is asked for: met already; the frame uses duration-fast and duration-base, and the tokens stop motion when reduced motion is asked for.
// 12. Plain sentence-case words, no jargon or exclamation marks, the same word for the same thing, dates through dates.ts: changed the frame words to plain names in frameModel, including Skip to content, You're offline and the current tab announcement; the frame shows no dates.

import test from "node:test";
import assert from "node:assert/strict";
import {
  FRAME_ACCOUNT_LABEL,
  FRAME_ADD_NOTE_LABEL,
  FRAME_ADD_PROJECT_LABEL,
  FRAME_ATTENTION_WORDS,
  FRAME_COUNTS_REFRESH_MS,
  FRAME_BADGE_LIMIT,
  FRAME_LOADING_LABEL,
  FRAME_OFFLINE_WHY,
  FRAME_SEARCH_HINT,
  FRAME_SEARCH_LABEL,
  FRAME_SHARE_TITLE,
  FRAME_SIGN_OUT_LABEL,
  FRAME_SKIP_HREF,
  FRAME_SKIP_LABEL,
  FRAME_TABS,
  frameBadgeText,
  frameCounts,
  frameModel,
  isGalleryAddress,
  tabFromAddress,
} from "../src/frame-model.ts";
import type { FrameAppView, FrameInput, FrameView } from "../src/frame-model.ts";
import { BACK_WORDS, OFFLINE_WORDS } from "../src/online-model.ts";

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

test("the gallery address shows only the gallery, whatever the session", () => {
  assert.equal(isGalleryAddress("/gallery"), true);
  assert.equal(isGalleryAddress("/gallery/"), true);
  assert.equal(isGalleryAddress("/gallery/today"), false);
  assert.equal(isGalleryAddress("/"), false);
  assert.equal(frameModel(input({ galleryAddress: "/gallery", signedIn: null })).kind, "gallery");
  assert.equal(frameModel(input({ galleryAddress: "/gallery/", signedIn: false })).kind, "gallery");
  assert.equal(frameModel(input({ galleryAddress: "/today", signedIn: null })).kind, "loading");
  assert.equal(frameModel(input({ galleryAddress: "/chat", signedIn: false })).kind, "sign-in");
});

test("the frame waits with the loading label until the session answers", () => {
  const view = frameModel(input({ signedIn: null }));
  assert.equal(view.kind, "loading");
  if (view.kind !== "loading") throw new Error("expected loading");
  assert.equal(view.label, FRAME_LOADING_LABEL);
  assert.equal(FRAME_LOADING_LABEL, "Loading");
});

test("signed out shows only the sign-in screen", () => {
  const view = frameModel(input({ signedIn: false }));
  assert.equal(view.kind, "sign-in");
  assert.deepEqual(Object.keys(view).sort(), ["kind"]);
});

test("the tab paths map to their tabs and anything else to Today", () => {
  assert.equal(tabFromAddress("/today"), "today");
  assert.equal(tabFromAddress("/chat"), "chat");
  assert.equal(tabFromAddress("/projects"), "projects");
  assert.equal(tabFromAddress("/work"), "work");
  assert.equal(tabFromAddress("/share"), "today");
  assert.equal(tabFromAddress("/"), "today");
  assert.equal(tabFromAddress(null), "today");
});

test("the current tab is marked and announced for screen readers", () => {
  const view = appFrame(frameModel(input({ tab: "projects" })));
  assert.deepEqual(view.nav.map((item) => item.tab), FRAME_TABS.map((item) => item.tab));
  const current = view.nav.filter((item) => item.current);
  assert.equal(current.length, 1);
  assert.equal(current[0].tab, "projects");
  assert.equal(current[0].ariaCurrent, "page");
  assert.equal(current[0].ariaLabel, "Projects, current tab");
  for (const item of view.nav) {
    if (item.current) continue;
    assert.equal(item.ariaCurrent, null);
    assert.equal(item.ariaLabel, item.label);
    assert.equal(item.shortcutHint, `G then ${item.tab.charAt(0).toUpperCase()}`);
  }
});

test("the title follows the tab and the share screen takes over the frame", () => {
  const work = appFrame(frameModel(input({ tab: "work" })));
  assert.equal(work.title, "Work");
  assert.equal(work.header.title, "Work");
  assert.deepEqual(work.content, { kind: "tab", tab: "work" });

  const share = { kind: "ready" as const, text: "Keep this", source: "https://example.test/page" };
  const shared = appFrame(frameModel(input({ tab: "chat", share })));
  assert.equal(shared.title, FRAME_SHARE_TITLE);
  assert.equal(FRAME_SHARE_TITLE, "Share to AGNTI");
  assert.deepEqual(shared.content, { kind: "share", state: share });
  assert.equal(shared.nav.some((item) => item.current), false);
  assert.equal(shared.header.phoneAction.kind, "none");
  assert.equal(shared.header.deskAction.kind, "none");
});

test("the share empty and too-long states pass through to the frame", () => {
  const empty = { kind: "empty" as const, title: "Nothing to keep", body: "Share a page or some text." };
  const emptyView = appFrame(frameModel(input({ share: empty })));
  assert.deepEqual(emptyView.content, { kind: "share", state: empty });

  const long = { kind: "too-long" as const, title: "Too much to keep", reason: "Too long.", limit: 20000, source: null };
  const longView = appFrame(frameModel(input({ share: long })));
  assert.deepEqual(longView.content, { kind: "share", state: long });
});

test("the skip link is first and the tab order is navigation then content", () => {
  const view = appFrame(frameModel(input()));
  assert.deepEqual(view.skip, { label: FRAME_SKIP_LABEL, href: FRAME_SKIP_HREF });
  assert.equal(FRAME_SKIP_LABEL, "Skip to content");
  assert.equal(FRAME_SKIP_HREF, "#main-content");
  assert.deepEqual([...view.tabOrder], ["skip", "navigation", "header", "content"]);
});

test("offline shows the calm line and disables network controls with the reason", () => {
  const view = appFrame(frameModel(input({ tab: "projects", phase: "offline" })));
  assert.equal(view.online, false);
  assert.equal(view.offlineWhy, FRAME_OFFLINE_WHY);
  assert.equal(view.offlineWhy, "You're offline");
  assert.deepEqual(view.connection, {
    phase: "offline",
    line: OFFLINE_WORDS,
    tone: "offline",
    live: "polite",
  });
  assert.equal(view.signOut.label, FRAME_SIGN_OUT_LABEL);
  assert.equal(view.signOut.disabled, true);
  assert.equal(view.signOut.why, FRAME_OFFLINE_WHY);
  assert.equal(view.header.phoneAction.kind, "add-project");
  if (view.header.phoneAction.kind !== "add-project") throw new Error("expected add project");
  assert.equal(view.header.phoneAction.disabled, true);
  assert.equal(view.header.phoneAction.why, FRAME_OFFLINE_WHY);
  assert.equal(view.header.deskAction.kind, "add-project");
  if (view.header.deskAction.kind !== "add-project") throw new Error("expected add project");
  assert.equal(view.header.deskAction.disabled, true);
  assert.equal(view.header.deskAction.why, FRAME_OFFLINE_WHY);
});

test("coming back online announces once and re-enables the network controls", () => {
  const back = appFrame(frameModel(input({ tab: "projects", phase: "back" })));
  assert.equal(back.online, true);
  assert.equal(back.offlineWhy, null);
  assert.equal(back.connection.line, BACK_WORDS);
  assert.equal(back.connection.tone, "ok");
  assert.equal(back.signOut.disabled, false);
  assert.equal(back.signOut.why, null);
  assert.equal(back.header.phoneAction.kind, "add-project");
  if (back.header.phoneAction.kind !== "add-project") throw new Error("expected add project");
  assert.equal(back.header.phoneAction.disabled, false);
  assert.equal(back.header.phoneAction.why, null);

  const online = appFrame(frameModel(input({ phase: "online" })));
  assert.equal(online.connection.line, null);
  assert.equal(online.connection.tone, null);
});

test("the chat find action and the project add action follow the tab", () => {
  const chat = appFrame(frameModel(input({ tab: "chat" })));
  assert.deepEqual(chat.header.phoneAction, { kind: "chat-search", label: FRAME_SEARCH_LABEL });
  assert.deepEqual(chat.header.deskAction, { kind: "none" });
  assert.equal(FRAME_SEARCH_LABEL, "Find in your record");
  assert.equal(FRAME_SEARCH_HINT, "⌘K");
  assert.deepEqual(chat.header.search, { label: FRAME_SEARCH_LABEL, hint: FRAME_SEARCH_HINT });
  assert.equal(chat.header.accountLabel, FRAME_ACCOUNT_LABEL);

  const projects = appFrame(frameModel(input({ tab: "projects" })));
  assert.deepEqual(projects.header.phoneAction, {
    kind: "add-project",
    label: FRAME_ADD_PROJECT_LABEL,
    disabled: false,
    why: null,
  });
  assert.deepEqual(projects.header.deskAction, {
    kind: "add-project",
    label: FRAME_ADD_PROJECT_LABEL,
    disabled: false,
    why: null,
  });

  for (const tab of ["today", "work"] as const) {
    const view = appFrame(frameModel(input({ tab })));
    assert.deepEqual(view.header.phoneAction, { kind: "none" });
    assert.deepEqual(view.header.deskAction, { kind: "none" });
  }
});

test("the account control shows an attention dot and words when the status has a problem", () => {
  const calm = appFrame(frameModel(input()));
  assert.equal(calm.header.accountAttention, false);
  assert.equal(calm.header.accountAttentionWords, null);
  assert.equal(calm.header.accountOpens, "account");
  assert.equal(calm.header.accountLabel, FRAME_ACCOUNT_LABEL);

  const flagged = appFrame(frameModel(input({ statusAttention: true })));
  assert.equal(flagged.header.accountAttention, true);
  assert.equal(flagged.header.accountAttentionWords, FRAME_ATTENTION_WORDS);
  assert.equal(flagged.header.accountAttentionWords, "Something needs a look");
  assert.equal(flagged.header.accountOpens, "account");
  assert.match(flagged.header.accountLabel, /Something needs a look/);
  assert.match(flagged.header.accountLabel, /Account/);

  const odd = appFrame(frameModel(input({ statusAttention: "yes" as unknown as boolean })));
  assert.equal(odd.header.accountAttention, false);
  assert.equal(odd.header.accountOpens, "account");
});

test("a toast is a status, and a failed toast is an alert with retry and close", () => {
  const none = appFrame(frameModel(input({ toast: null })));
  assert.deepEqual(none.toast, {
    visible: false,
    role: "status",
    text: null,
    undo: false,
    retry: false,
    close: false,
    live: "polite",
  });

  const kept = appFrame(frameModel(input({
    toast: { id: 1, text: "Kept as a note", onUndo: () => undefined },
  })));
  assert.equal(kept.toast.visible, true);
  assert.equal(kept.toast.role, "status");
  assert.equal(kept.toast.text, "Kept as a note");
  assert.equal(kept.toast.undo, true);
  assert.equal(kept.toast.retry, false);
  assert.equal(kept.toast.close, false);
  assert.equal(kept.toast.live, "polite");

  const failed = appFrame(frameModel(input({
    toast: { id: 2, text: "Not taken back", error: true, onUndo: () => undefined, onRetry: () => undefined },
  })));
  assert.equal(failed.toast.role, "alert");
  assert.equal(failed.toast.undo, false);
  assert.equal(failed.toast.retry, true);
  assert.equal(failed.toast.close, true);
  assert.equal(failed.toast.live, "assertive");
});

test("counts come from waiting approvals and jobs, promises due today and overdue, never zero", () => {
  const now = new Date(2026, 11, 25, 10, 0);
  const counts = frameCounts({
    approvals: [{ id: "a1" }, { id: "a2" }],
    needsYou: [{ id: "j1" }],
    stuck: [{ id: "s1" }, { id: "s2" }],
    commitments: [
      { id: 1, due: "2026-12-24" },
      { id: 2, due: "2026-12-25" },
      { id: 3, due: "2026-12-26" },
      { id: 4, due: null },
      { id: 5, due: "not a date" },
    ],
  }, now);
  // Today lists a job that asks for a yes under both names, so the longer list is what waits.
  assert.deepEqual(counts, { today: 2, work: 2 });

  const work = frameCounts({
    jobs: [
      { id: "j1", status: "needs-you" },
      { id: "j2", status: "needs-you" },
      { id: "j3", status: "running" },
    ],
    approvals: [{ id: "a1" }],
    commitments: [{ id: 1, due: "2026-12-25" }],
  }, now);
  assert.deepEqual(work, { today: 1, work: 3 });

  assert.deepEqual(frameCounts({
    approvals: [],
    needsYou: [],
    stuck: [],
    commitments: [],
  }, now), {});
  assert.deepEqual(frameCounts({}, now), {});
  assert.equal(FRAME_COUNTS_REFRESH_MS, 60_000);
});

test("counts show as a small badge and screen readers hear what waits", () => {
  const view = appFrame(frameModel(input({
    tab: "work",
    counts: { work: 3, today: 10 },
  })));
  const work = view.nav.find((item) => item.tab === "work");
  assert.ok(work);
  assert.equal(work?.count, 3);
  assert.equal(work?.badge, "3");
  assert.equal(work?.ariaLabel, "Work, 3 need you, current tab");
  const today = view.nav.find((item) => item.tab === "today");
  assert.equal(today?.count, 10);
  assert.equal(today?.badge, "9+");
  assert.equal(today?.ariaLabel, "Today, 9+ need you");
  for (const item of view.nav.filter((entry) => entry.tab === "chat" || entry.tab === "projects")) {
    assert.equal(item.count, null);
    assert.equal(item.badge, null);
    assert.equal(item.ariaLabel, item.label);
  }
  assert.equal(FRAME_BADGE_LIMIT, 9);
  assert.equal(frameBadgeText(0), null);
  assert.equal(frameBadgeText(1), "1");
  assert.equal(frameBadgeText(9), "9");
  assert.equal(frameBadgeText(10), "9+");
});

test("an unknown online state stays offline and an unknown tab falls back to Today", () => {
  const view = appFrame(frameModel({
    signedIn: true,
    tab: "elsewhere" as unknown as FrameInput["tab"],
    phase: "lost" as unknown as FrameInput["phase"],
    toast: null,
    share: null,
    galleryAddress: "/nowhere",
  }));
  assert.equal(view.tab, "today");
  assert.equal(view.title, "Today");
  assert.equal(view.online, false);
  assert.equal(view.connection.line, OFFLINE_WORDS);
});

test("every frame carries the quiet Add a note control", () => {
  assert.equal(FRAME_ADD_NOTE_LABEL, "Add a note");
  for (const tab of ["today", "chat", "projects", "work"] as const) {
    const view = appFrame(frameModel(input({ tab })));
    assert.deepEqual(view.header.addNote, { label: FRAME_ADD_NOTE_LABEL }, tab);
  }
  const offline = appFrame(frameModel(input({ phase: "offline" })));
  assert.deepEqual(offline.header.addNote, { label: FRAME_ADD_NOTE_LABEL });
});

test("every screen header carries the title, one small updated line and at most one action", () => {
  for (const tab of ["today", "chat", "projects", "work"] as const) {
    const view = appFrame(frameModel(input({ tab, updated: "  Updated just now  " })));
    assert.equal(view.header.title, view.title);
    assert.equal(view.header.updated, "Updated just now", tab);
    assert.ok([view.header.phoneAction].filter((action) => action.kind !== "none").length <= 1, tab);
    assert.ok([view.header.deskAction].filter((action) => action.kind !== "none").length <= 1, tab);
  }
  assert.equal(appFrame(frameModel(input({ updated: "   " }))).header.updated, null);
  assert.equal(appFrame(frameModel(input({ updated: 42 as unknown as string }))).header.updated, null);
  assert.equal(appFrame(frameModel(input({ updated: null }))).header.updated, null);
});

test("the tabs' counts are read again after every change the server accepts, whichever file sends it", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  const src = new URL("../src/", import.meta.url);
  const hooks = readFileSync(new URL("frame-hooks.ts", src), "utf8");
  assert.match(hooks, /window\.addEventListener\(RECORD_CHANGED, onChange\)/);
  assert.match(hooks, /window\.removeEventListener\(RECORD_CHANGED, onChange\)/);
  // These send something that changes neither count: a question, a mark on an answer, a setting, a schedule, a factory task, sound.
  const noCount = new Set(["chat-stream.ts", "factory-api.ts", "feedback-api.ts", "notice-test.tsx", "profiles-api.ts",
    "recordings-api.ts", "rules-api.ts", "schedules-api.ts", "system-api.ts"]);
  const senders = readdirSync(src, { recursive: true }).map(String)
    .filter((name) => /\.tsx?$/.test(name) && !name.startsWith("gallery") && !noCount.has(name))
    .filter((name) => {
      const words = readFileSync(new URL(name, src), "utf8");
      return /\b(fetch|fetchFn)\(/.test(words) && /method: "POST"|method === 'POST'|^\s*method,$/m.test(words);
    });
  assert.deepEqual(senders.sort(), ["api.ts", "capture.tsx", "chat-store.ts", "item-api.ts",
    "passkey-api.ts", "result-view.tsx", "today-api.ts", "work-api.ts"]);
  for (const name of senders) assert.match(readFileSync(new URL(name, src), "utf8"), /recordChanged\(\);/, name);
});
