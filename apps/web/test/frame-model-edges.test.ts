// Edge cases for the app's frame: every session, tab, online state, toast, share and address.
import test from "node:test";
import assert from "node:assert/strict";
import {
  FRAME_ACCOUNT_LABEL,
  FRAME_ADD_PROJECT_LABEL,
  FRAME_LOADING_LABEL,
  FRAME_OFFLINE_WHY,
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
import { SHARE_LIMIT, shareState } from "../src/share-model.ts";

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

test("empty input in any shape shows the loading shell without throwing", () => {
  const shapes: unknown[] = [
    undefined,
    null,
    {},
    [],
    "",
    "text",
    0,
    1,
    true,
    false,
    Symbol("frame"),
    () => undefined,
    7n,
    new Date(0),
    new Map(),
    new Set(),
    /frame/,
    Object.create(null),
  ];
  for (let index = 0; index < shapes.length; index += 1) {
    assert.deepEqual(
      frameModel(shapes[index] as FrameInput),
      { kind: "loading", label: FRAME_LOADING_LABEL },
      `shape ${index}`,
    );
  }
});

test("wrong types and wrong shapes give plain Today and offline answers", () => {
  const view = appFrame(frameModel({
    signedIn: true,
    tab: 42,
    phase: { online: true },
    toast: "Made up",
    share: ["Made up"],
    galleryAddress: 99,
  } as unknown as FrameInput));
  assert.equal(view.tab, "today");
  assert.equal(view.title, "Today");
  assert.equal(view.online, false);
  assert.equal(view.offlineWhy, FRAME_OFFLINE_WHY);
  assert.equal(view.connection.phase, "offline");
  assert.equal(view.connection.line, OFFLINE_WORDS);
  assert.deepEqual(view.content, { kind: "tab", tab: "today" });
  assert.equal(view.toast.visible, false);
  assert.equal(view.signOut.label, FRAME_SIGN_OUT_LABEL);
  assert.equal(view.signOut.disabled, true);
  assert.equal(view.header.phoneAction.kind, "none");
  assert.equal(view.header.deskAction.kind, "none");

  const oddSigned = frameModel(input({ signedIn: "true" as unknown as boolean }));
  assert.deepEqual(oddSigned, { kind: "loading", label: FRAME_LOADING_LABEL });

  const oddGallery = appFrame(frameModel(input({ galleryAddress: ["/gallery"] as unknown as string })));
  assert.equal(oddGallery.kind, "app");
  assert.equal(oddGallery.title, "Today");
});

test("missing fields fall back to loading, Today, offline and no toast", () => {
  const loading: FrameView = { kind: "loading", label: FRAME_LOADING_LABEL };
  assert.deepEqual(frameModel(undefined as unknown as FrameInput), loading);
  assert.deepEqual(frameModel({} as FrameInput), loading);
  assert.deepEqual(frameModel({ signedIn: null } as FrameInput), loading);

  const partial = appFrame(frameModel({ signedIn: true } as FrameInput));
  assert.equal(partial.tab, "today");
  assert.equal(partial.title, "Today");
  assert.equal(partial.online, false);
  assert.equal(partial.offlineWhy, FRAME_OFFLINE_WHY);
  assert.equal(partial.connection.phase, "offline");
  assert.equal(partial.connection.line, OFFLINE_WORDS);
  assert.equal(partial.toast.visible, false);
  assert.deepEqual(partial.content, { kind: "tab", tab: "today" });
  assert.equal(partial.nav.filter((item) => item.current).length, 1);
  assert.equal(partial.nav.find((item) => item.current)?.tab, "today");
});

test("the largest allowed share is shown and one character past it is too long", () => {
  const atLimit = shareState({ text: "a".repeat(SHARE_LIMIT) });
  assert.equal(atLimit.kind, "ready");
  const atView = appFrame(frameModel(input({ share: atLimit })));
  assert.deepEqual(atView.content, { kind: "share", state: atLimit });

  const over = shareState({ text: "a".repeat(SHARE_LIMIT + 1), url: "https://example.test/page" });
  assert.equal(over.kind, "too-long");
  if (over.kind !== "too-long") throw new Error("expected too long");
  assert.equal(over.limit, SHARE_LIMIT);
  assert.equal(over.source, "https://example.test/page");
  const overView = appFrame(frameModel(input({ share: over })));
  assert.deepEqual(overView.content, { kind: "share", state: over });
});

test("text with quotes, emoji and non-English letters is kept whole", () => {
  const text = 'He said "café" 🚀 日本語 — naïve résumé';
  const toast = appFrame(frameModel(input({ toast: { id: 1, text } })));
  assert.equal(toast.toast.visible, true);
  assert.equal(toast.toast.text, text);

  const share = shareState({
    title: "« Le toit » 🙂",
    text: `  ${text}  `,
    url: "https://example.test/日本語",
  });
  assert.equal(share.kind, "ready");
  if (share.kind !== "ready") throw new Error("expected ready");
  assert.equal(share.text, text);
  assert.equal(share.source, "https://example.test/日本語");
  const shown = appFrame(frameModel(input({ share })));
  assert.deepEqual(shown.content, { kind: "share", state: share });
  assert.equal(tabFromAddress(`/${text}`), "today");
});

test("names such as toString and __proto__ used as keys do not change the frame", () => {
  const parsed = JSON.parse(
    '{"signedIn":true,"tab":"work","phase":"online","toast":null,"share":null,"galleryAddress":"/work","toString":"today","__proto__":{"signedIn":false,"tab":"today","galleryAddress":"/gallery"}}',
  ) as FrameInput;
  const view = appFrame(frameModel(parsed));
  assert.equal(view.tab, "work");
  assert.equal(view.title, "Work");
  assert.equal(view.online, true);
  assert.deepEqual(view.content, { kind: "tab", tab: "work" });

  const odd = appFrame(frameModel(input({
    tab: "toString" as unknown as FrameInput["tab"],
    phase: "toString" as unknown as FrameInput["phase"],
    toast: { id: 2, text: "__proto__" },
  })));
  assert.equal(odd.tab, "today");
  assert.equal(odd.online, false);
  assert.equal(odd.toast.text, "__proto__");

  const inherited = Object.create({
    signedIn: true,
    tab: "chat",
    phase: "online",
    toast: { id: 3, text: "Inherited" },
    share: null,
    galleryAddress: "/gallery",
  }) as FrameInput;
  assert.deepEqual(frameModel(inherited), { kind: "loading", label: FRAME_LOADING_LABEL });

  const mixed = Object.create({
    tab: "chat",
    phase: "online",
    galleryAddress: "/gallery",
    toast: { id: 4, text: "Inherited" },
    share: null,
  }) as FrameInput;
  Object.assign(mixed, { signedIn: true });
  const mixedView = appFrame(frameModel(mixed));
  assert.equal(mixedView.tab, "today");
  assert.equal(mixedView.online, false);
  assert.equal(mixedView.toast.visible, false);
  assert.deepEqual(mixedView.content, { kind: "tab", tab: "today" });

  const bare = Object.assign(Object.create(null), {
    signedIn: true,
    tab: "projects",
    phase: "online",
    toast: null,
    share: null,
    galleryAddress: "/projects",
  }) as FrameInput;
  const bareView = appFrame(frameModel(bare));
  assert.equal(bareView.tab, "projects");
  assert.equal(bareView.online, true);
});

test("repeated calls with the same input give the same answer and leave it unchanged", () => {
  const share = shareState({ text: 'Keep "this" 🚀', url: "https://example.test/page" });
  const toast = { id: 7, text: "Kept as a note", onUndo: () => undefined };
  const frozen = Object.freeze({ ...input({ tab: "projects", toast, share }) });
  const snapshot = { ...frozen };
  const first = frameModel(frozen);
  const second = frameModel(frozen);
  const third = frameModel(frozen);
  assert.deepEqual(first, second);
  assert.deepEqual(second, third);
  assert.deepEqual(frameModel(frozen), first);
  assert.deepEqual(frozen, snapshot);
});

// Fault: fields read through a prototype or from a throwing getter could change the frame or make it throw; only plain own fields are read now.
test("a throwing getter, inherited field or revoked proxy is read safely without throwing", () => {
  const throwingInput = {
    get signedIn(): boolean { throw new Error("blocked"); },
    get galleryAddress(): string { throw new Error("blocked"); },
  } as unknown as FrameInput;
  assert.deepEqual(frameModel(throwingInput), { kind: "loading", label: FRAME_LOADING_LABEL });

  const throwingFields = {
    signedIn: true,
    tab: "chat",
    phase: "online",
    galleryAddress: "/chat",
    get toast(): FrameInput["toast"] { throw new Error("blocked"); },
    get share(): FrameInput["share"] { throw new Error("blocked"); },
  } as unknown as FrameInput;
  const plain = appFrame(frameModel(throwingFields));
  assert.equal(plain.toast.visible, false);
  assert.equal(plain.tab, "chat");
  assert.deepEqual(plain.content, { kind: "tab", tab: "chat" });

  const throwingToast = {
    get text(): string { throw new Error("blocked"); },
    get error(): boolean { throw new Error("blocked"); },
    get onUndo(): unknown { throw new Error("blocked"); },
  };
  const noToast = appFrame(frameModel(input({ toast: throwingToast as unknown as FrameInput["toast"] })));
  assert.equal(noToast.toast.visible, false);

  const throwingShare = {
    get kind(): string { throw new Error("blocked"); },
    get text(): string { throw new Error("blocked"); },
  };
  const noShare = appFrame(frameModel(input({ share: throwingShare as unknown as FrameInput["share"] })));
  assert.deepEqual(noShare.content, { kind: "tab", tab: "today" });

  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  assert.deepEqual(frameModel(proxy as FrameInput), { kind: "loading", label: FRAME_LOADING_LABEL });
  assert.equal(tabFromAddress(proxy as unknown as string), "today");
  assert.equal(isGalleryAddress(proxy as unknown), false);
});

test("signed out with a share waiting shows only the sign-in screen", () => {
  const share = shareState({ text: "Keep this note" });
  const toast = { id: 1, text: "Kept as a note" };
  const view = frameModel(input({
    signedIn: false,
    share,
    toast,
    tab: "chat",
    phase: "offline",
    galleryAddress: "/share",
  }));
  assert.deepEqual(view, { kind: "sign-in" });
});

test("the gallery address shows the gallery signed in and signed out", () => {
  for (const signedIn of [true, false, null] as const) {
    assert.deepEqual(frameModel(input({ signedIn, galleryAddress: "/gallery" })), { kind: "gallery" });
    assert.deepEqual(frameModel(input({ signedIn, galleryAddress: "/gallery/" })), { kind: "gallery" });
  }
  const waiting = shareState({ text: "Waiting" });
  assert.deepEqual(
    frameModel(input({ signedIn: false, galleryAddress: "/gallery", share: waiting })),
    { kind: "gallery" },
  );
});

test("unknown and decorated addresses fall back to Today and do not open the gallery", () => {
  const addresses = [
    "/nowhere",
    "/chat/",
    "/Chat",
    "/PROJECTS",
    "/work?filter=needs-you",
    "/projects/1",
    "/gallery?from=chat",
    "//chat",
    "",
  ];
  for (const address of addresses) {
    assert.equal(tabFromAddress(address), "today", address);
    assert.equal(isGalleryAddress(address), false, address);
    const view = appFrame(frameModel(input({ galleryAddress: address, tab: tabFromAddress(address) })));
    assert.equal(view.tab, "today", address);
    assert.deepEqual(view.content, { kind: "tab", tab: "today" });
  }
  assert.equal(isGalleryAddress("/gallery/today"), false);
  assert.equal(tabFromAddress(null), "today");
  assert.equal(tabFromAddress(42), "today");
});

test("offline with a toast keeps the offline line and still shows the toast", () => {
  const view = appFrame(frameModel(input({
    tab: "projects",
    phase: "offline",
    toast: { id: 8, text: "Kept as a note", onUndo: () => undefined },
  })));
  assert.equal(view.online, false);
  assert.equal(view.offlineWhy, FRAME_OFFLINE_WHY);
  assert.deepEqual(view.connection, {
    phase: "offline",
    line: OFFLINE_WORDS,
    tone: "offline",
    live: "polite",
  });
  assert.equal(view.signOut.disabled, true);
  assert.equal(view.signOut.why, FRAME_OFFLINE_WHY);
  assert.equal(view.header.phoneAction.kind, "add-project");
  if (view.header.phoneAction.kind !== "add-project") throw new Error("expected add project");
  assert.equal(view.header.phoneAction.label, FRAME_ADD_PROJECT_LABEL);
  assert.equal(view.header.phoneAction.disabled, true);
  assert.equal(view.header.phoneAction.why, FRAME_OFFLINE_WHY);
  assert.equal(view.header.deskAction.kind, "add-project");
  if (view.header.deskAction.kind !== "add-project") throw new Error("expected add project");
  assert.equal(view.header.deskAction.disabled, true);
  assert.equal(view.header.deskAction.why, FRAME_OFFLINE_WHY);
  assert.equal(view.header.accountLabel, FRAME_ACCOUNT_LABEL);
  assert.equal(view.toast.visible, true);
  assert.equal(view.toast.text, "Kept as a note");
  assert.equal(view.toast.undo, true);
  assert.equal(view.toast.role, "status");
  assert.equal(view.toast.live, "polite");
  assert.deepEqual(view.skip, { label: FRAME_SKIP_LABEL, href: FRAME_SKIP_HREF });
  assert.equal(view.nav.length, FRAME_TABS.length);
});

test("two toasts in a row show the second without changing the first", () => {
  const first = appFrame(frameModel(input({
    toast: { id: 1, text: "First note", onUndo: () => undefined },
  })));
  const secondToast = {
    id: 2,
    text: "Second note failed",
    error: true,
    onRetry: () => undefined,
  };
  const second = appFrame(frameModel(input({ toast: secondToast })));
  assert.equal(first.toast.visible, true);
  assert.equal(first.toast.text, "First note");
  assert.equal(first.toast.undo, true);
  assert.equal(second.toast.visible, true);
  assert.equal(second.toast.text, "Second note failed");
  assert.equal(second.toast.role, "alert");
  assert.equal(second.toast.undo, false);
  assert.equal(second.toast.retry, true);
  assert.equal(second.toast.close, true);
  assert.equal(second.toast.live, "assertive");
  assert.deepEqual(appFrame(frameModel(input({ toast: secondToast }))).toast, second.toast);
});

test("coming back online while a share or toast is open keeps it open and shows the back line", () => {
  const share = shareState({ text: "Keep while offline", url: "https://example.test/page" });
  const toast = { id: 9, text: "Kept as a note" };
  const view = appFrame(frameModel(input({
    tab: "chat",
    phase: "back",
    share,
    toast,
  })));
  assert.equal(view.online, true);
  assert.equal(view.offlineWhy, null);
  assert.deepEqual(view.connection, {
    phase: "back",
    line: BACK_WORDS,
    tone: "ok",
    live: "polite",
  });
  assert.equal(view.signOut.disabled, false);
  assert.equal(view.signOut.why, null);
  assert.deepEqual(view.content, { kind: "share", state: share });
  assert.equal(view.toast.visible, true);
  assert.equal(view.toast.text, "Kept as a note");
  assert.equal(view.header.phoneAction.kind, "none");
  assert.equal(view.header.deskAction.kind, "none");

  const online = appFrame(frameModel(input({ tab: "chat", phase: "online", share, toast })));
  assert.equal(online.connection.line, null);
  assert.equal(online.connection.tone, null);
  assert.deepEqual(online.content, { kind: "share", state: share });
});

// Fault: a malformed share from the network or record was passed through to the content; only plain ready, empty and too-long shares now show.
test("malformed shares are ignored while valid empty, too-long and ready shares pass through", () => {
  const badShares: unknown[] = [
    { kind: "unknown", title: "Made up" },
    { kind: "ready", text: 42, source: null },
    { kind: "ready", text: "Words", source: 42 },
    { kind: "empty", title: "Missing body" },
    { kind: "too-long", title: "Too long", reason: "No limit", limit: "many", source: null },
    { kind: "too-long", title: "Too long", reason: "No limit", limit: Number.NaN, source: null },
    new Date(0),
    new Map(),
    new Set(["x"]),
    [],
    () => undefined,
    "share",
  ];
  for (let index = 0; index < badShares.length; index += 1) {
    const view = appFrame(frameModel(input({ share: badShares[index] as FrameInput["share"] })));
    assert.deepEqual(view.content, { kind: "tab", tab: "today" }, `share ${index}`);
    assert.equal(view.title, "Today", `share ${index}`);
  }

  const empty = { kind: "empty" as const, title: "Nothing to keep", body: "Share a page." };
  const long = {
    kind: "too-long" as const,
    title: "Too much",
    reason: "Too long.",
    limit: SHARE_LIMIT,
    source: null,
  };
  const ready = {
    kind: "ready" as const,
    text: "Keep this",
    source: "https://example.test/page",
  };
  for (const share of [empty, long, ready]) {
    const view = appFrame(frameModel(input({ share })));
    assert.deepEqual(view.content, { kind: "share", state: share });
  }
});

// Fault: a wrong-shaped toast showed a blank status and its fields could throw; only a plain object with words now shows.
test("bad counts and malformed count sources give no badge and never throw", () => {
  const shapes: unknown[] = [
    undefined,
    null,
    {},
    [],
    "counts",
    42,
    true,
    Symbol("counts"),
    () => undefined,
    new Map(),
    new Set([1]),
    /x/,
    Object.create(null),
  ];
  for (const shape of shapes) {
    assert.deepEqual(frameCounts(shape), {});
    const view = appFrame(frameModel(input({ counts: shape as never })));
    for (const item of view.nav) {
      assert.equal(item.count, null);
      assert.equal(item.badge, null);
      assert.equal(item.ariaLabel, item.current ? `${item.label}, current tab` : item.label);
    }
  }

  const weird = frameCounts({
    approvals: [null, 4, "a", { id: "a1" }],
    needsYou: "many",
    jobs: "none",
    commitments: [
      null,
      { due: "2026-02-30" },
      { due: "2026-13-01" },
      { due: "0000-00-00" },
      { due: "2026-12-25" },
    ],
  }, new Date(2026, 11, 25, 12, 0));
  assert.deepEqual(weird, { today: 1, work: 1 });

  assert.equal(frameBadgeText(-4), null);
  assert.equal(frameBadgeText(Number.NaN), null);
  assert.equal(frameBadgeText(Number.POSITIVE_INFINITY), null);
  assert.equal(frameBadgeText("3"), "3");
  assert.equal(frameBadgeText("many"), null);

  const countsWithThrowingValues = {
    today: { get value(): number { throw new Error("blocked"); } },
    work: 4,
    toString: 9,
  };
  const view = appFrame(frameModel(input({ counts: countsWithThrowingValues as never })));
  assert.equal(view.nav.find((item) => item.tab === "work")?.badge, "4");
  assert.equal(view.nav.find((item) => item.tab === "today")?.badge, null);

  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  assert.deepEqual(frameCounts(proxy), {});
  const proxied = appFrame(frameModel(input({ counts: proxy as never })));
  assert.equal(proxied.nav.every((item) => item.badge === null), true);
});

test("counts take the shapes Today and Work return and leave zero tabs absent", () => {
  const now = new Date(2026, 11, 25, 9, 0);
  const today = {
    approvals: [{ id: "a1" }],
    needsYou: [{ id: "j1" }, { id: "j2" }],
    failed: [],
    running: [],
    stuck: [{ id: "s1" }],
    commitments: [
      { id: 1, due: "2026-12-25" },
      { id: 2, due: "2026-12-20" },
      { id: 3, due: "2026-12-31" },
      { id: 4, due: null },
    ],
  };
  assert.deepEqual(frameCounts(today, now), { today: 2, work: 3 });
  assert.deepEqual(frameCounts({ today, now }), { today: 2, work: 3 });
  assert.deepEqual(frameCounts({
    today,
    work: {
      jobs: [{ id: "j1", status: "needs-you" }],
      approvals: [{ id: "a1" }, { id: "a2" }],
    },
    now,
  }), { today: 2, work: 3 });
  assert.deepEqual(frameCounts(today, {
    jobs: [{ id: "j1", status: "needs-you" }],
    approvals: [{ id: "a1" }],
  }, now), { today: 2, work: 2 });
  assert.deepEqual(frameCounts(
    today,
    [{ id: "j1", status: "needs-you" }],
    [{ id: "a1", jobId: "j1" }, { id: "a2", jobId: "j1" }],
    now,
  ), {
    today: 2,
    work: 3,
  });

  assert.deepEqual(frameCounts(today, { jobs: [], approvals: [] }, now), { today: 2 });
  assert.deepEqual(frameCounts({ commitments: [] }, now), {});
  const one = appFrame(frameModel(input({ counts: { work: 1 } })));
  assert.equal(one.nav.find((item) => item.tab === "work")?.badge, "1");
  assert.equal(one.nav.find((item) => item.tab === "work")?.ariaLabel, "Work, 1 needs you");
});

test("malformed toasts are hidden and error fields decide the alert plainly", () => {
  const badToasts: unknown[] = [
    { id: 1 },
    { id: 1, text: 42 },
    { text: "   " },
    new Date(0),
    new Map(),
    new Set(["x"]),
    [],
    () => undefined,
    "toast",
    42,
  ];
  for (let index = 0; index < badToasts.length; index += 1) {
    const view = appFrame(frameModel(input({ toast: badToasts[index] as FrameInput["toast"] })));
    assert.deepEqual(view.toast, {
      visible: false,
      role: "status",
      text: null,
      undo: false,
      retry: false,
      close: false,
      live: "polite",
    }, `toast ${index}`);
  }

  const errorWithWrongHelpers = appFrame(frameModel(input({
    toast: { id: 5, text: "Not taken back", error: true, onUndo: () => undefined, onRetry: "later" },
  })));
  assert.equal(errorWithWrongHelpers.toast.role, "alert");
  assert.equal(errorWithWrongHelpers.toast.undo, false);
  assert.equal(errorWithWrongHelpers.toast.retry, false);
  assert.equal(errorWithWrongHelpers.toast.close, true);
  assert.equal(errorWithWrongHelpers.toast.live, "assertive");

  const truthyError = appFrame(frameModel(input({
    toast: {
      id: 6,
      text: "Saved",
      error: "yes" as unknown as boolean,
      onUndo: () => undefined,
      onRetry: () => undefined,
    },
  })));
  assert.equal(truthyError.toast.role, "status");
  assert.equal(truthyError.toast.undo, true);
  assert.equal(truthyError.toast.retry, false);
  assert.equal(truthyError.toast.close, false);
  assert.equal(truthyError.toast.live, "polite");
});
