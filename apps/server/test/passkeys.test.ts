import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { MIGRATIONS } from "../src/record/schema.ts";
import { PasskeyStore } from "../src/auth/passkeys.ts";

function open() {
  const db = new DatabaseSync(":memory:");
  for (const sql of MIGRATIONS) db.exec(sql);
  let t = Date.parse("2026-12-16T09:00:00Z");
  const store = new PasskeyStore(db, () => new Date((t += 60_000)).toISOString());
  return { db, store };
}

test("a passkey is added, got back and listed as active", () => {
  const { db, store } = open();
  try {
    const first = store.add({
      credentialId: "cred-1",
      publicKeyJwk: '{"kty":"EC"}',
      signCount: 0,
      name: "Laptop",
    });
    assert.equal(first.credentialId, "cred-1");
    assert.equal(first.publicKeyJwk, '{"kty":"EC"}');
    assert.equal(first.signCount, 0);
    assert.equal(first.name, "Laptop");
    assert.ok(first.createdAt);
    assert.equal(first.lastUsedAt, null);
    assert.equal(first.retiredAt, null);

    store.add({
      credentialId: "cred-2",
      publicKeyJwk: '{"kty":"OKP"}',
      signCount: 4,
      name: "Phone",
    });

    assert.equal(store.get("cred-1")?.name, "Laptop");
    assert.deepEqual(store.active().map((p) => p.credentialId), ["cred-1", "cred-2"]);
  } finally {
    db.close();
  }
});

test("used accepts a rising count and refuses a non-rising one", () => {
  const { db, store } = open();
  try {
    store.add({
      credentialId: "cred-1",
      publicKeyJwk: '{"kty":"EC"}',
      signCount: 1,
      name: "Laptop",
    });
    const updated = store.used("cred-1", 3);
    assert.equal(updated.signCount, 3);
    assert.ok(updated.lastUsedAt);

    assert.throws(() => store.used("cred-1", 3), /did not rise/);
    assert.throws(() => store.used("cred-1", 2), /did not rise/);

    store.add({
      credentialId: "cred-zero",
      publicKeyJwk: '{"kty":"EC"}',
      signCount: 0,
      name: "Tablet",
    });
    const zero = store.used("cred-zero", 0);
    assert.equal(zero.signCount, 0);
    assert.ok(zero.lastUsedAt);
  } finally {
    db.close();
  }
});

test("retiring a passkey hides it from get and active", () => {
  const { db, store } = open();
  try {
    store.add({
      credentialId: "cred-1",
      publicKeyJwk: '{"kty":"EC"}',
      signCount: 2,
      name: "Laptop",
    });
    store.retire("cred-1");
    assert.equal(store.get("cred-1"), null);
    assert.deepEqual(store.active(), []);
    assert.throws(() => store.used("cred-1", 5), /no passkey/);
    assert.throws(() => store.retire("cred-1"), /no passkey/);
  } finally {
    db.close();
  }
});

test("the database refuses to delete a passkey", () => {
  const { db, store } = open();
  try {
    store.add({
      credentialId: "cred-1",
      publicKeyJwk: '{"kty":"EC"}',
      signCount: 0,
      name: "Laptop",
    });
    assert.throws(
      () => db.prepare("DELETE FROM passkeys WHERE credential_id = ?").run("cred-1"),
      /never deleted/,
    );
    assert.equal(store.get("cred-1")?.name, "Laptop");
  } finally {
    db.close();
  }
});
