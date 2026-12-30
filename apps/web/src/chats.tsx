// The conversations AGNTI keeps: find one, open it, name it or delete it.
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, Ellipsis, MessageSquare } from "lucide-react";
import { chatGroups, chatsApi, NoSuchChat } from "./chats-api.ts";
import type { ChatLine } from "./chats-api.ts";
import {
  CHATS_BACK, CHATS_DELETE, CHATS_DELETE_TITLE, CHATS_EMPTY_BODY, CHATS_EMPTY_TITLE, CHATS_ERROR_TITLE, CHATS_FIND, CHATS_LOADING, CHATS_MORE,
  CHATS_NONE_FOUND, CHATS_TITLE, chatLineWords, deleteWords, nameProblem,
} from "./chats-model.ts";
import { Dialog, Sheet } from "./overlays.tsx";
import { Button, cx, Empty, ErrorState, Field, IconButton, SkeletonRows, useOnline } from "./ui.tsx";
import { useShownLoading } from "./use-shown-loading.ts";

const WAIT_MS = 200;

export function ChatsSheet({ open, beside = false, stamp = "", current, onClose, onOpen, onDeleted }: {
  open: boolean;
  /** It stands beside the conversation all the time, on a screen with the room. */
  beside?: boolean;
  /** Changes when a conversation has something new in it, so that the list is read again. */
  stamp?: string;
  /** The conversation on the screen. */
  current: string;
  onClose: () => void;
  /** Opens a conversation; rejects with the reason when it cannot. */
  onOpen: (id: string) => Promise<void>;
  onDeleted: (id: string) => void;
}) {
  const online = useOnline();
  const [words, setWords] = useState("");
  const [chats, setChats] = useState<ChatLine[] | null>(null);
  const [more, setMore] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState<ChatLine | null>(null);
  const [adding, setAdding] = useState(false);
  const [sure, setSure] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const asked = useRef(0);

  const read = useCallback(async (find: string) => {
    const mine = ++asked.current;
    setFailure(null);
    try {
      const list = await chatsApi.list(find);
      if (mine !== asked.current) return;
      setChats(list.chats);
      setMore(list.more);
    } catch (e) {
      if (mine === asked.current) setFailure((e as Error).message);
    }
  }, []);

  useEffect(() => {
    if (!open) { setSure(false); setWords(""); setEditing(null); setProblem(null); setChats(null); return; }
    const timer = setTimeout(() => void read(words.trim()), words === "" ? 0 : WAIT_MS);
    return () => clearTimeout(timer);
  }, [open, words, online, read, stamp]);

  const slow = useShownLoading(open && chats === null && failure === null);
  const pick = async (id: string) => {
    setOpening(id);
    setProblem(null);
    try {
      await onOpen(id);
      if (!beside) onClose();
    } catch (e) {
      setProblem((e as Error).message);
      if (e instanceof NoSuchChat) void read(words.trim());
    } finally {
      setOpening(null);
    }
  };
  const addMore = async () => {
    setAdding(true);
    setProblem(null);
    const mine = asked.current;
    try {
      const list = await chatsApi.list(words.trim(), chats!.at(-1)!.lastAt);
      if (mine === asked.current) { setChats([...chats!, ...list.chats]); setMore(list.more); }
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setAdding(false);
    }
  };

  const remove = async (chat: ChatLine) => {
    setSure(false);
    setDeleting(true);
    setProblem(null);
    try {
      await chatsApi.remove(chat.id).catch((e: unknown) => { if (!(e instanceof NoSuchChat)) throw e; });
      onDeleted(chat.id);
      setChats((list) => list?.filter((c) => c.id !== chat.id) ?? null);
      setEditing(null);
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setDeleting(false);
    }
  };

  const inside = (<>
      {editing ? (
        <EditChat key={editing.id} chat={editing} online={online} deleting={deleting} problem={problem} onBack={() => { setEditing(null); setProblem(null); }}
          onNamed={(title) => { setChats((list) => list?.map((c) => (c.id === editing.id ? { ...c, title } : c)) ?? null); setEditing(null); }}
          onDelete={() => setSure(true)} />
      ) : (
        <div className="flex flex-col gap-4">
          {/* Not there until the list is: a sheet starts in its first field, and a phone would open its keyboard over the list. */}
          {(words !== "" || (chats !== null && chats.length > 0)) && <Field label={CHATS_FIND} type="search" value={words} maxLength={200} autoComplete="off" enterKeyHint="search"
            onChange={(e) => setWords(e.target.value)} />}
          {problem !== null && <p role="alert" className="break-words text-sm text-danger">{problem}</p>}
          {failure !== null && <ErrorState title={CHATS_ERROR_TITLE} reason={failure} onRetry={() => { setChats(null); void read(words.trim()); }} />}
          {slow && <SkeletonRows rows={4} label={CHATS_LOADING} />}
          {failure === null && chats?.length === 0 && (words.trim() === ""
            ? <Empty icon={MessageSquare} title={CHATS_EMPTY_TITLE}>{CHATS_EMPTY_BODY}</Empty>
            : <p role="status" className="text-md text-text-secondary">{CHATS_NONE_FOUND}</p>)}
          {failure === null && chats !== null && chatGroups(chats).map((group, g) => (
            <section key={`${g}:${group.label}`} aria-label={group.label} className="flex flex-col gap-2">
              <h3 className="text-sm font-medium text-text-secondary">{group.label}</h3>
              <ul className="list-group">
                {group.chats.map((chat) => (
                  <li key={chat.id} className={cx("list-row flex items-stretch", chat.id === current && "row-selected bg-surface-selected")}>
                    <button type="button" onClick={() => void pick(chat.id)} disabled={!online || opening !== null}
                      aria-current={chat.id === current || undefined} aria-busy={opening === chat.id || undefined}
                      className="min-h-tap min-w-0 flex-1 py-3 pl-4 pr-1 text-left transition-colors duration-fast ease-out enabled:hover:bg-surface-hover enabled:active:bg-surface-selected focus-visible:-outline-offset-2">
                      <span className="block truncate text-md text-text">{chat.title}</span>
                      <span className="line-clamp-2 break-words text-sm text-text-secondary">{chatLineWords(chat)}</span>
                    </button>
                    <span className="flex items-center pr-1">
                      <IconButton icon={Ellipsis} label="Name or delete" side="end" onClick={() => { setProblem(null); setEditing(chat); }} disabled={!online} />
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {failure === null && more && chats !== null && (
            <Button look="secondary" wide waiting={adding} disabled={!online} onClick={() => void addMore()}>{CHATS_MORE}</Button>
          )}
        </div>
      )}
  </>);
  return (<>
    {beside ? (
      <aside aria-label={CHATS_TITLE} className="sticky top-top-bar w-72 shrink-0 self-start overflow-y-auto pb-6 chats-beside">
        <h2 className="mb-3 flex min-h-tap items-center text-md font-semibold text-text">{editing ? "Conversation" : CHATS_TITLE}</h2>
        {inside}
      </aside>
    ) : <Sheet open={open} title={editing ? "Conversation" : CHATS_TITLE} onClose={onClose}>{inside}</Sheet>}
    <Dialog open={sure && editing !== null} danger title={CHATS_DELETE_TITLE} body={editing ? deleteWords(editing) : ""} action="Delete" cancel="Keep it"
      onCancel={() => setSure(false)} onAction={() => { if (editing) void remove(editing); }} />
  </>);
}

function EditChat({ chat, online, deleting, problem, onBack, onNamed, onDelete }: {
  chat: ChatLine; online: boolean; deleting: boolean; problem: string | null;
  onBack: () => void; onNamed: (title: string) => void; onDelete: () => void;
}) {
  const [title, setTitle] = useState(chat.title);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  // The button that was pressed is gone with the list. Not the field: a phone would open its keyboard over Delete.
  useEffect(() => { form.current?.querySelector("button")?.focus(); }, []);
  const clean = title.replace(/\s+/g, " ").trim();
  const wrong = nameProblem(clean);
  const free = online && !saving && !deleting;
  const save = async () => {
    if (wrong !== null || clean === chat.title || !free) return;
    setSaving(true);
    setFailure(null);
    try {
      await chatsApi.rename(chat.id, clean);
      onNamed(clean);
    } catch (e) {
      setFailure((e as Error).message);
      setSaving(false);
    }
  };
  return (
    <form ref={form} className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div className="-ml-3"><Button look="quiet" icon={ChevronLeft} onClick={onBack}>{CHATS_BACK}</Button></div>
      <Field label="Name" value={title} autoComplete="off" onChange={(e) => setTitle(e.target.value)} error={wrong ?? failure} />
      <Button type="submit" wide waiting={saving} disabled={wrong !== null || clean === chat.title || !free}>Save name</Button>
      <Button look="danger-quiet" wide waiting={deleting} disabled={!free} onClick={onDelete}>{CHATS_DELETE}</Button>
      {problem !== null && <p role="alert" className="break-words text-sm text-danger">{problem}</p>}
    </form>
  );
}
