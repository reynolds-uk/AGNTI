import { test } from "node:test";
import assert from "node:assert/strict";
import { decide } from "../src/acp/permissions.ts";
import type { Authority, PermissionOption } from "../src/acp/permissions.ts";

const opts: PermissionOption[] = [
  { optionId: "always", name: "Always allow", kind: "allow_always" },
  { optionId: "once", name: "Allow once", kind: "allow_once" },
  { optionId: "no-once", name: "Reject once", kind: "reject_once" },
  { optionId: "no-always", name: "Reject always", kind: "reject_always" },
];

const full: Authority = {
  read: ["workspace"],
  write: ["output"],
  tools: [
    { name: "web-search", readOnly: true },
    { name: "shell", readOnly: false },
  ],
};

const empty: Authority = { read: [], write: [], tools: [] };

const select = (optionId: string) => ({ outcome: { outcome: "selected", optionId } });
const cancelled = { outcome: { outcome: "cancelled" } };

test("read, search and think are always allowed", () => {
  for (const kind of ["read", "search", "think"]) {
    assert.deepEqual(decide(empty, kind, opts), select("once"), kind);
    assert.deepEqual(decide(full, kind, opts), select("once"), kind);
  }
});

test("edit, delete and move need write authority", () => {
  for (const kind of ["edit", "delete", "move"]) {
    assert.deepEqual(decide(empty, kind, opts), select("no-once"), kind);
    assert.deepEqual(decide(full, kind, opts), select("once"), kind);
  }
});

test("fetch needs web-search or fetch in tools", () => {
  assert.deepEqual(decide(empty, "fetch", opts), select("no-once"));
  assert.deepEqual(decide(full, "fetch", opts), select("once"));
  assert.deepEqual(
    decide({ read: [], write: [], tools: [{ name: "fetch", readOnly: true }] }, "fetch", opts),
    select("once"),
  );
  assert.deepEqual(
    decide({ read: [], write: [], tools: [{ name: "other", readOnly: true }] }, "fetch", opts),
    select("no-once"),
  );
});

test("execute needs a shell tool", () => {
  assert.deepEqual(decide(empty, "execute", opts), select("no-once"));
  assert.deepEqual(decide(full, "execute", opts), select("once"));
  assert.deepEqual(
    decide({ read: [], write: [], tools: [{ name: "web-search", readOnly: true }] }, "execute", opts),
    select("no-once"),
  );
});

test("an unknown or missing kind is rejected", () => {
  assert.deepEqual(decide(full, "unknown-kind", opts), select("no-once"));
  assert.deepEqual(decide(full, undefined, opts), select("no-once"));
});

test("never picks allow_always, even when it is the only allow option", () => {
  const onlyAlways: PermissionOption[] = [
    { optionId: "always", name: "Always allow", kind: "allow_always" },
    { optionId: "no-once", name: "Reject once", kind: "reject_once" },
  ];
  assert.deepEqual(decide(full, "read", onlyAlways), select("no-once"));
  const justAlways: PermissionOption[] = [{ optionId: "always", name: "Always allow", kind: "allow_always" }];
  assert.deepEqual(decide(full, "read", justAlways), cancelled);
});

test("falls back to reject_always, then cancelled", () => {
  const onlyAlwaysReject: PermissionOption[] = [
    { optionId: "no-always", name: "Reject always", kind: "reject_always" },
    { optionId: "always", name: "Always allow", kind: "allow_always" },
  ];
  assert.deepEqual(decide(empty, "read", onlyAlwaysReject), select("no-always"));
  assert.deepEqual(decide(full, "edit", onlyAlwaysReject), select("no-always"));
  assert.deepEqual(decide(empty, "read", []), cancelled);
  assert.deepEqual(decide(full, "read", [{ optionId: "always", name: "Always allow", kind: "allow_always" }]), cancelled);
});

test("the first allow_once is chosen", () => {
  const many: PermissionOption[] = [
    { optionId: "always", name: "Always allow", kind: "allow_always" },
    { optionId: "once-1", name: "Allow once", kind: "allow_once" },
    { optionId: "once-2", name: "Allow once", kind: "allow_once" },
  ];
  assert.deepEqual(decide(full, "read", many), select("once-1"));
});
