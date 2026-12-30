// A number made here for each note that is saved. When the answer is lost and the same words are sent again, AGNTI knows the number and
// gives back the note it has, so that a second try never makes a second note.
// Kept until the answer has come: in the page, and on the device for a phone that closes the app in between. The device is given no
// words, only a short mark of them, and nothing at all of a confidential note. A sign-out takes it off.
import { onSignedOut } from "./signed-out.ts";

export const SAVE_ID_HEADER = "X-AGNTI-Save";
export const SAVE_IDS_KEY = "agnti.saves.v1";
/** As long as AGNTI remembers them. */
const KEEP_MS = 24 * 60 * 60 * 1000;
const MOST = 20;

interface Waiting { mark: string; /** The mark of its text alone. */ text?: string; id: string; at: number }
type SaveStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function deviceStorage(): SaveStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Two notes with the same mark cost nothing: AGNTI compares the words themselves. */
function markOf(words: string): string {
  let a = 0x811c9dc5;
  let b = 5381;
  for (let i = 0; i < words.length; i += 1) {
    const c = words.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = (Math.imul(b, 33) + c) | 0;
  }
  return `${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`;
}

export function createSaveIds(storage: SaveStorage | null, now: () => number = Date.now, make: () => string = () => crypto.randomUUID()) {
  const here = new Map<string, string>();
  const byText = new Map<string, string>();
  const read = (): Waiting[] => {
    try {
      const list: unknown = JSON.parse(storage?.getItem(SAVE_IDS_KEY) ?? "[]");
      return Array.isArray(list) ? list.filter((w): w is Waiting => typeof w?.mark === "string" && typeof w.id === "string" && typeof w.at === "number" && now() - w.at < KEEP_MS) : [];
    } catch {
      return [];
    }
  };
  const write = (list: Waiting[]): void => {
    try {
      if (list.length === 0) storage?.removeItem(SAVE_IDS_KEY);
      else storage?.setItem(SAVE_IDS_KEY, JSON.stringify(list.slice(-MOST)));
    } catch {
      // A browser that refuses storage still has them in the page.
    }
  };
  return {
    /** The number for what is about to be sent: the one of the last try when that was never answered. */
    of(body: object): string {
      const words = JSON.stringify(body);
      const mark = markOf(words);
      const { confidential, text } = body as { confidential?: unknown; text?: unknown };
      const textMark = typeof text === "string" ? markOf(text) : undefined;
      let id = here.get(words);
      if (confidential === true) {
        // It may have been tried openly first. With the number of that try AGNTI knows which note must not stay open.
        id ??= textMark === undefined ? undefined : byText.get(textMark) ?? read().find((w) => w.text === textMark)?.id;
        write(read().filter((w) => w.text !== textMark));
      } else {
        id ??= read().find((w) => w.mark === mark)?.id ?? make();
        if (textMark !== undefined) byText.set(textMark, id);
        write([...read().filter((w) => w.mark !== mark), { mark, ...(textMark === undefined ? {} : { text: textMark }), id, at: now() }]);
      }
      id ??= make();
      here.set(words, id);
      return id;
    },
    /** The answer came. The same words again are a new note. */
    done(body: object): void {
      const words = JSON.stringify(body);
      const mark = markOf(words);
      here.delete(words);
      const text = (body as { text?: unknown }).text;
      if (typeof text === "string") byText.delete(markOf(text));
      const list = read();
      if (list.some((w) => w.mark === mark)) write(list.filter((w) => w.mark !== mark));
    },
    forget(): void {
      here.clear();
      byText.clear();
      write([]);
    },
    /** The session has ended: the page may still have words to send again, the device keeps nothing. */
    leaveDevice(): void {
      write([]);
    },
  };
}

export const saveIds = createSaveIds(deviceStorage());
onSignedOut(() => saveIds.leaveDevice());
