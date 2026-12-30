import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  FACTORY_PATH,
  NOT_FOUND_ACTION_LABEL,
  NOT_FOUND_BODY,
  NOT_FOUND_TITLE,
  isKnownAddress,
  routeFromAddress,
  routeFromPath,
  routeTab,
} from "../src/route-model.ts";
import { workApprovalAddress, workJobAddress } from "../src/work-focus-model.ts";

test("every known address opens its screen and special paths allow a trailing slash", () => {
  assert.deepEqual(routeFromAddress("/"), { kind: "tab", tab: "today", path: "/" });
  assert.deepEqual(routeFromAddress("/today"), { kind: "tab", tab: "today", path: "/today" });
  assert.deepEqual(routeFromAddress("/chat"), { kind: "tab", tab: "chat", path: "/chat" });
  assert.deepEqual(routeFromAddress("/projects"), { kind: "tab", tab: "projects", path: "/projects" });
  assert.deepEqual(routeFromAddress("/work"), { kind: "tab", tab: "work", path: "/work" });
  for (const path of ["/share", "/share/"]) {
    assert.deepEqual(routeFromAddress(path), { kind: "share", path });
  }
  for (const path of ["/system", "/system/"]) {
    assert.deepEqual(routeFromAddress(path), { kind: "system", path });
  }
  for (const path of ["/gallery", "/gallery/"]) {
    assert.deepEqual(routeFromAddress(path), { kind: "gallery", path });
  }
  assert.equal(routeFromAddress, routeFromPath);
  assert.equal(isKnownAddress("/chat"), true);
  assert.equal(routeTab({ kind: "tab", tab: "work", path: "/work" }), "work");
  assert.equal(routeTab({ kind: "not-found", path: "/nowhere" }), "today");
});

test("the factory address is known and opens the Today tab with the factory sheet", () => {
  assert.equal(FACTORY_PATH, "/factory");
  const route = routeFromAddress(FACTORY_PATH);
  assert.deepEqual(route, { kind: "factory", path: FACTORY_PATH });
  assert.equal(routeFromPath(FACTORY_PATH).kind, "factory");
  assert.equal(isKnownAddress(FACTORY_PATH), true);
  assert.equal(routeTab(route), "today");
  for (const path of [
    "/factory/",
    "/factory/1",
    "/factory?from=chat",
    "/factory/extra",
    "/factory#top",
    "/Factory",
  ]) {
    assert.deepEqual(routeFromAddress(path), { kind: "not-found", path });
    assert.equal(isKnownAddress(path), false, path);
  }
});

test("a project's own page address and old project link are known", () => {
  assert.deepEqual(routeFromAddress("/projects/7"), { kind: "project", id: 7, path: "/projects/7" });
  assert.deepEqual(routeFromAddress("/projects?project=7"), { kind: "project", id: 7, path: "/projects?project=7" });
  assert.deepEqual(routeFromAddress("/projects?project=4&view=all"), { kind: "project", id: 4, path: "/projects?project=4&view=all" });
  assert.equal(isKnownAddress("/projects/7"), true);
  assert.equal(isKnownAddress("/projects?project=7"), true);
  assert.equal(routeTab(routeFromAddress("/projects/7")), "projects");
  assert.equal(routeTab(routeFromAddress("/projects?project=7")), "projects");
  for (const path of ["/projects/0", "/projects/abc", "/projects/7/items", "/projects?project=0", "/projects?project=abc"]) {
    assert.equal(routeFromAddress(path).kind, "not-found", path);
    assert.equal(isKnownAddress(path), false, path);
  }
});

test("an address the app does not know is not found, never Today pretending", () => {
  const unknown = [
    "/nowhere",
    "/chat/",
    "/Chat",
    "/PROJECTS",
    "/work?filter=needs-you",
    "/gallery?from=chat",
    "//chat",
    "",
  ];
  for (const address of unknown) {
    const route = routeFromAddress(address);
    assert.equal(route.kind, "not-found", address);
    assert.equal(isKnownAddress(address), false, address);
    if (route.kind === "not-found") assert.equal(route.path, address);
  }
  for (const value of [null, undefined, 42, {}]) {
    assert.equal(routeFromAddress(value).kind, "not-found");
  }
});

test("an address naming a waiting approval or a job opens Work with its focus", () => {
  for (const path of [
    workApprovalAddress("approval-1"),
    workJobAddress("job-1"),
    workApprovalAddress("a b/ç"),
    workJobAddress("job/one two"),
  ]) {
    assert.deepEqual(routeFromAddress(path), { kind: "tab", tab: "work", path });
    assert.equal(routeFromPath(path).kind, "tab");
    assert.equal(isKnownAddress(path), true);
    assert.equal(routeTab(routeFromAddress(path)), "work");
  }
  for (const path of [
    "/work?approval=",
    "/work?job=",
    "/work?approval=a&job=b",
    "/work?approval=a&approval=b",
    "/work?approval=a&extra=1",
    "/work?approval=a#top",
    "/work?filter=needs-you",
  ]) {
    assert.equal(routeFromAddress(path).kind, "not-found", path);
    assert.equal(isKnownAddress(path), false, path);
  }
});

test("the not-found page says the plain words and App uses the exported routing function", () => {
  assert.equal(NOT_FOUND_TITLE, "There is nothing at this address");
  assert.equal(NOT_FOUND_ACTION_LABEL, "Go to Today");
  assert.match(NOT_FOUND_BODY, /^[A-Z].*\.$/);
  assert.doesNotMatch(NOT_FOUND_TITLE + NOT_FOUND_BODY, /!/);

  const app = readFileSync(fileURLToPath(new URL("../src/App.tsx", import.meta.url)), "utf8");
  const parts = readFileSync(fileURLToPath(new URL("../src/frame-parts.tsx", import.meta.url)), "utf8");
  assert.match(app, /import \{[^}]*routeFromPath[^}]*\} from "\.\/route-model\.ts";/);
  assert.match(app, /export \{ routeFromPath \};/);
  assert.match(parts, /export function NotFoundScreen/);
  assert.match(parts, /<Page title=\{NOT_FOUND_TITLE\}>/);
  assert.match(parts, /\{NOT_FOUND_BODY\}/);
  assert.match(parts, /\{NOT_FOUND_ACTION_LABEL\}/);
  assert.match(app, /\{unknown \? \(\s*<NotFoundScreen onToday=\{goToday\} \/>/);
  assert.doesNotMatch(app, /tabFromPath/);
});

test("a link inside the app is followed by the app, and any other by the browser", async () => {
  const { linkWithin } = await import("../src/route-model.ts");
  const at = "https://home.example/work", go = (href: string, more = {}) => linkWithin({ href: new URL(href, at).href, target: "", download: false, ...more }, at);
  assert.deepEqual([go("/system?show=ais"), go("/projects/3"), go("/chat")], ["/system?show=ais", "/projects/3", "/chat"]);
  assert.deepEqual([go("https://other.example/work"), go("/docs/work"), go("/api/record/export"), go("#main"), go("/chat", { target: "_blank" }), go("/chat", { download: true }), go("mailto:sam@field.example"), linkWithin({ href: "", target: "", download: false }, at)], Array(8).fill(null));
});
