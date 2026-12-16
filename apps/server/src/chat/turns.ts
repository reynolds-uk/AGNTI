// The last few turns of each conversation, held in memory only.
//
// Nothing here touches the disk or the log: if the process stops, the
// conversation goes with it.

export interface Turn {
  role: "user" | "assistant";
  content: string;
}

interface Entry {
  turns: Turn[];
  lastUsed: number;
}

const VALID_ID = /^[A-Za-z0-9-]{1,64}$/;

export class Turns {
  private readonly maxTurns: number;
  private readonly idleMs: number;
  private readonly maxConversations: number;
  private readonly now: () => number;
  private readonly conversations: Map<string, Entry>;

  constructor(opts: { maxTurns: number; idleMs: number; maxConversations: number; now?: () => number }) {
    this.maxTurns = opts.maxTurns;
    this.idleMs = opts.idleMs;
    this.maxConversations = opts.maxConversations;
    this.now = opts.now ?? Date.now;
    this.conversations = new Map();
  }

  get(conversationId: string): Turn[] {
    checkId(conversationId);
    const entry = this.live(conversationId);
    if (!entry) return [];
    entry.lastUsed = this.now();
    return entry.turns.map((turn) => ({ role: turn.role, content: turn.content }));
  }

  add(conversationId: string, turn: Turn): void {
    checkId(conversationId);
    this.dropIdle();

    let entry = this.conversations.get(conversationId);
    if (!entry) {
      entry = { turns: [], lastUsed: this.now() };
      this.conversations.set(conversationId, entry);
    }
    entry.lastUsed = this.now();
    entry.turns.push({ role: turn.role, content: turn.content });
    if (entry.turns.length > this.maxTurns) {
      entry.turns.splice(0, entry.turns.length - this.maxTurns);
    }
    this.trim();
  }

  forget(conversationId: string): void {
    checkId(conversationId);
    this.conversations.delete(conversationId);
  }

  // The entry for an id, or nothing if it has sat idle for too long.
  private live(conversationId: string): Entry | undefined {
    const entry = this.conversations.get(conversationId);
    if (!entry) return undefined;
    if (this.now() - entry.lastUsed >= this.idleMs) {
      this.conversations.delete(conversationId);
      return undefined;
    }
    return entry;
  }

  private dropIdle(): void {
    const now = this.now();
    for (const [id, entry] of this.conversations) {
      if (now - entry.lastUsed >= this.idleMs) this.conversations.delete(id);
    }
  }

  // Keeps the map within its size by dropping the least recently used.
  private trim(): void {
    while (this.conversations.size > this.maxConversations) {
      let oldest: string | undefined;
      let oldestAt = Infinity;
      for (const [id, entry] of this.conversations) {
        if (entry.lastUsed < oldestAt) {
          oldest = id;
          oldestAt = entry.lastUsed;
        }
      }
      if (oldest === undefined) return;
      this.conversations.delete(oldest);
    }
  }
}

function checkId(conversationId: string): void {
  if (typeof conversationId !== "string" || !VALID_ID.test(conversationId)) {
    throw new Error("conversation id must be 1 to 64 letters, digits or dashes");
  }
}
