// The side bar of a desk: one place to find anything, the four screens, and under them every project and the last
// conversations, each one press away. What is being done now, and the way to System and the account, stand at its foot.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { LoaderCircle, Plus, Search, SquarePen } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { api } from "./api.ts";
import type { AcrossView } from "./across-model.ts";
import { chatsApi } from "./chats-api.ts";
import type { ChatLine } from "./chats-api.ts";
import { chatStore } from "./chat-store.ts";
import { answeredSince, FIND_LABEL, sideChats, sideProjects } from "./desk-model.ts";
import { CHAT_ANSWERED, CHAT_WRITING } from "./chats-model.ts";
import { RECORD_CHANGED } from "./record-changed.ts";
import { cx } from "./ui.tsx";

interface Lists { projects: { id: number; name: string; life: "work" | "personal" }[]; across: AcrossView | null; chats: ChatLine[]; /** Those with an answer that nobody has seen here yet. */ fresh: ReadonlySet<string> }
const LOOK_MS = 60_000;
/** While something is being answered. */
const SOON_MS = 4_000;

/** Read when something changed in the record, when a conversation got something new, and now and then. */
export function useSideLists(on: boolean, chatOpen: boolean): Lists {
  const onChat = useRef(chatOpen);
  onChat.current = chatOpen;
  const [lists, setLists] = useState<Lists>({ projects: [], across: null, chats: [], fresh: new Set() });
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const put = (more: Partial<Lists>): void => { if (live.current) setLists((l) => ({ ...l, ...more })); };
  const projects = useCallback(() => {
    void api.projects().then((r) => put({ projects: r.projects.map(({ id, name, life }) => ({ id, name, life })) })).catch(() => { /* what stands there stays */ });
    void api.across().then((across) => put({ across })).catch(() => { /* the same */ });
  }, []);
  const chats = useCallback(() => { void chatsApi.list("").then((r) => {
    if (!live.current) return;
    // Beside another page a conversation is in view as well.
    const open = onChat.current || document.querySelector(".composer") !== null ? chatStore.get().conversationId : null;
    setLists((l) => ({ ...l, chats: r.chats, fresh: answeredSince(new Set(l.chats.filter((c) => c.writing === true).map((c) => c.id)), l.fresh, r.chats, open) }));
  }).catch(() => { /* the same */ }); }, []);
  useEffect(() => {
    if (!on) { setLists({ projects: [], across: null, chats: [], fresh: new Set() }); return; }
    projects();
    const look = (): void => { if (!document.hidden) { projects(); chats(); } };
    window.addEventListener(RECORD_CHANGED, look);
    document.addEventListener("visibilitychange", look);
    const timer = setInterval(look, LOOK_MS);
    return () => { window.removeEventListener(RECORD_CHANGED, look); document.removeEventListener("visibilitychange", look); clearInterval(timer); };
  }, [on]);
  const stamp = useSyncExternalStore(chatStore.subscribe, () => { const s = chatStore.get(); return `${s.conversationId} ${s.said.filter((x) => x.turnId !== undefined).length} ${s.said.some((x) => x.answer?.writing === true)}`; });
  useEffect(() => { if (on) chats(); }, [on, stamp, chatOpen]);
  const writing = lists.chats.some((c) => c.writing === true);
  useEffect(() => {
    if (!on || !writing) return;
    const timer = setInterval(() => { if (!document.hidden) chats(); }, SOON_MS);
    return () => clearInterval(timer);
  }, [on, writing]);
  return lists;
}

/** Opens the box in which anything is found and done. */
export function FindButton({ mac, onPress }: { mac: boolean; onPress: () => void }) {
  return (
    <button type="button" onClick={onPress} title={FIND_LABEL} aria-keyshortcuts={mac ? "Meta+K" : "Control+K"}
      className="btn flex h-11 w-full items-center justify-center gap-2 rounded-control border border-border bg-canvas px-3 text-left text-sm text-text-tertiary transition-colors duration-fast ease-out hover:border-text-secondary hover:text-text active:bg-surface-selected side:h-9 side:justify-start">
      <Search aria-hidden className="size-4 shrink-0" strokeWidth={2} />
      <span className="sr-only min-w-0 flex-1 truncate side:not-sr-only">{FIND_LABEL}</span>
      <kbd aria-hidden className="-mr-1 hidden h-5 shrink-0 items-center rounded-inner border border-border px-1 font-sans text-xs font-normal text-text-tertiary side:inline-flex">{mac ? "⌘K" : "Ctrl K"}</kbd>
    </button>
  );
}

function Group({ title, add, onAdd, icon: Icon, children }: { title: string; add: string; onAdd: () => void; icon: LucideIcon; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col">
      <div className="flex items-center justify-between pl-3">
        <h2 className="text-xs font-medium text-text-tertiary">{title}</h2>
        <button type="button" onClick={onAdd} aria-label={add} title={add} className="btn inline-flex size-11 items-center justify-center rounded-control text-text-tertiary transition-colors duration-fast ease-out hover:bg-surface-selected hover:text-text pointer-fine:size-7"><Icon aria-hidden className="size-4" strokeWidth={1.75} /></button>
      </div>
      <ul className="flex flex-col">{children}</ul>
    </section>
  );
}
function Row({ words, current, needs, news, writing, onPress }: { words: string; current: boolean; needs?: boolean; /** An answer came in it. */ news?: boolean; /** An answer is being written in it. */ writing?: boolean; onPress: () => void }) {
  return (
    <li>
      <button type="button" onClick={onPress} title={words} aria-current={current ? "page" : undefined}
        className={cx("flex h-11 w-full items-center gap-2 rounded-control px-3 text-left text-sm transition-colors duration-fast ease-out focus-visible:-outline-offset-2 pointer-fine:h-8",
          current ? "bg-surface-selected font-medium text-text" : "text-text-secondary hover:bg-surface-hover hover:text-text active:bg-surface-selected")}>
        <span className="min-w-0 flex-1 truncate">{words}</span>
        {writing === true && <><LoaderCircle aria-hidden className="size-3.5 shrink-0 text-text-tertiary motion-safe:animate-spin" strokeWidth={2} /><span className="sr-only">, {CHAT_WRITING}</span></>}
        {news === true && writing !== true && <><span aria-hidden className="size-2 shrink-0 rounded-pill bg-mark ring-1 ring-text" /><span className="sr-only">, {CHAT_ANSWERED}</span></>}
        {needs === true && <><span aria-hidden className="size-2 shrink-0 rounded-pill bg-mark ring-1 ring-text" /><span className="sr-only">, needs you</span></>}
      </button>
    </li>
  );
}

export function SideLists({ lists, project, chat, onProject, onProjects, onAddProject, onChat, onNewChat }: {
  lists: Lists; /** The one that is open. */ project: number | null; chat: string | null;
  onProject: (id: number) => void; onProjects: () => void; onAddProject: () => void; onChat: (id: string) => void; onNewChat: () => void;
}) {
  const { rows, more } = sideProjects(lists.projects, lists.across), chats = sideChats(lists.chats);
  return (
    <div className="mt-5 hidden min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-3 pb-3 [scrollbar-width:thin] side:flex">
      <Group title="Projects" add="Add a project" onAdd={onAddProject} icon={Plus}>
        {rows.map((p) => <Row key={p.id} words={p.name} needs={p.needs} current={p.id === project} onPress={() => onProject(p.id)} />)}
        {more > 0 && <Row words={`${more} more`} current={false} onPress={onProjects} />}
      </Group>
      {chats.length > 0 && (
        <Group title="Conversations" add="New conversation" onAdd={onNewChat} icon={SquarePen}>
          {chats.map((c) => <Row key={c.id} words={c.title} current={c.id === chat} writing={c.writing === true} news={lists.fresh.has(c.id)} onPress={() => onChat(c.id)} />)}
        </Group>
      )}
    </div>
  );
}
