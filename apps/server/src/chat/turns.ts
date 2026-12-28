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
  owner: string | null;
}

// T96-01: one kept turn is never longer than this. An answer is a few thousand characters; a turn
// far beyond that is not a conversation, and what is kept here is put in the next prompt.
export const MAX_TURN_CHARS = 16_000;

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

  /** `owner` names whose conversation this is (a sign-in session's key), so `forgetOwner` can find it. */
  add(conversationId: string, turn: Turn, owner?: string): void {
    checkId(conversationId);
    checkTurn(turn);
    this.dropIdle();

    let entry = this.conversations.get(conversationId);
    if (!entry) {
      entry = { turns: [], lastUsed: this.now(), owner: null };
      this.conversations.set(conversationId, entry);
    }
    if (typeof owner === "string" && owner !== "") entry.owner = owner;
    entry.lastUsed = this.now();
    const cut = turn.content.length > MAX_TURN_CHARS ? turn.content.slice(0, MAX_TURN_CHARS) : turn.content;
    const content = turn.role === "assistant" ? stripCitations(cut) : cut;
    entry.turns.push({ role: turn.role, content });
    if (entry.turns.length > this.maxTurns) {
      entry.turns.splice(0, entry.turns.length - this.maxTurns);
    }
    this.trim();
  }

  forget(conversationId: string): void {
    checkId(conversationId);
    this.conversations.delete(conversationId);
  }

  /** T96-01: forgets every conversation kept for one owner, as signing out does. Returns how many. */
  forgetOwner(owner: string): number {
    if (typeof owner !== "string" || owner === "") return 0;
    const ids: string[] = [];
    for (const [id, entry] of this.conversations) {
      if (entry.owner === owner) ids.push(id);
    }
    for (const id of ids) this.forget(id);
    return ids.length;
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

function checkTurn(turn: unknown): asserts turn is Turn {
  if (typeof turn !== "object" || turn === null) {
    throw new Error("turn must have a role of user or assistant and text content");
  }
  const { role, content } = turn as { role?: unknown; content?: unknown };
  if ((role !== "user" && role !== "assistant") || typeof content !== "string") {
    throw new Error("turn must have a role of user or assistant and text content");
  }
}

// Each question gets a fresh pack, so an old answer's numbers would point at
// the wrong notes. Remove them, leaving anything inside backticks alone.
const CITATION = / ?\[\d+(?:, ?\d+)*\]/g;

function stripCitations(text: string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const tick = text.indexOf("`", i);
    if (tick === -1) {
      out += text.slice(i).replace(CITATION, "");
      break;
    }
    out += text.slice(i, tick).replace(CITATION, "");
    const end = text.indexOf("`", tick + 1);
    if (end === -1) {
      out += text.slice(tick);
      break;
    }
    out += text.slice(tick, end + 1);
    i = end + 1;
  }
  return out;
}
