// Passkeys in the record: one row per passkey; a passkey is retired, never deleted.
import type { DatabaseSync } from "node:sqlite";

export interface PasskeyInput {
  credentialId: string;
  publicKeyJwk: string;
  signCount: number;
  name: string;
}

export interface Passkey {
  credentialId: string;
  publicKeyJwk: string;
  signCount: number;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
  retiredAt: string | null;
}

type Row = Record<string, unknown>;

function toPasskey(r: Row): Passkey {
  return {
    credentialId: String(r.credential_id),
    publicKeyJwk: String(r.public_key_jwk),
    signCount: Number(r.sign_count),
    name: String(r.name),
    createdAt: String(r.created_at),
    lastUsedAt: (r.last_used_at as string | null) ?? null,
    retiredAt: (r.retired_at as string | null) ?? null,
  };
}

export class PasskeyStore {
  private readonly db: DatabaseSync;
  private readonly now: () => string;

  constructor(db: DatabaseSync, now?: () => string) {
    this.db = db;
    this.now = now ?? (() => new Date().toISOString());
  }

  add(input: PasskeyInput): Passkey {
    this.db.prepare(`
      INSERT INTO passkeys (credential_id, public_key_jwk, sign_count, name, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      input.credentialId,
      input.publicKeyJwk,
      input.signCount,
      input.name,
      this.now(),
    );
    return this.get(input.credentialId)!;
  }

  get(credentialId: string): Passkey | null {
    const r = this.db
      .prepare("SELECT * FROM passkeys WHERE credential_id = ? AND retired_at IS NULL")
      .get(credentialId) as Row | undefined;
    return r ? toPasskey(r) : null;
  }

  active(): Passkey[] {
    return (this.db
      .prepare("SELECT * FROM passkeys WHERE retired_at IS NULL ORDER BY created_at ASC, rowid ASC")
      .all() as Row[])
      .map(toPasskey);
  }

  used(credentialId: string, signCount: number): Passkey {
    const passkey = this.get(credentialId);
    if (!passkey) throw new Error(`no passkey ${credentialId}`);
    const bothZero = passkey.signCount === 0 && signCount === 0;
    if (!bothZero && signCount <= passkey.signCount) {
      throw new Error("sign count did not rise");
    }
    this.db
      .prepare("UPDATE passkeys SET sign_count = ?, last_used_at = ? WHERE credential_id = ?")
      .run(signCount, this.now(), credentialId);
    return this.get(credentialId)!;
  }

  retire(credentialId: string): void {
    const passkey = this.get(credentialId);
    if (!passkey) throw new Error(`no passkey ${credentialId}`);
    this.db
      .prepare("UPDATE passkeys SET retired_at = ? WHERE credential_id = ?")
      .run(this.now(), credentialId);
  }
}
