// Who is waiting for an answer: the few lines on Today, the lines themselves, and the sheet with the words of one mail. It leads to
// Chat for a draft and to a note for a reminder. Nothing here can answer: that is done where the mail is kept.
import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { openAddress } from "./address.ts";
import { Wrong } from "./ais-parts.tsx";
import { api } from "./api.ts";
import { useNow } from "./calendar-day.tsx";
import { CaptureSheet } from "./capture.tsx";
import { emptyCaptureDraft, savedToLine } from "./capture-model.ts";
import type { CaptureDraft } from "./capture-model.ts";
import { FEW, FORGED, MAIL_PATH, NOBODY, NOT_NEEDED, PUT_AWAY, WAITING_TITLE, aboutWords, cameWords, moreWords, oldMailWords, sinceWords } from "./mail-model.ts";
import type { OneMail, Waiter, WaitingView } from "./mail-model.ts";
import { MailText } from "./mail-text.tsx";
import { Sheet, Toast } from "./overlays.tsx";
import type { ToastMessage } from "./overlays.tsx";
import { frontPanel } from "./panel-room.ts";
import { DRAFT, REMIND, draftWords, remindWords } from "./picked-model.ts";
import { askFrom } from "./picked-start.ts";
import { useKeptPage } from "./kept-page.ts";
import { systemSectionHref } from "./system-hub-model.ts";
import { Button, SectionHeader, SkeletonRows, cx, useOnline, useShowSkeleton } from "./ui.tsx";

const LOOK_MS = 60_000;
const wordsOf = (e: unknown, otherwise: string): string => (e instanceof Error && e.message !== "" ? e.message : otherwise);

/** Those who are waiting, looked at again every minute while the page is in sight. */
export function useWaiting(most: number | null) {
  const online = useOnline();
  const [view, setView] = useKeptPage<WaitingView>(`waiting ${most}`);
  const [lost, setLost] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const look = useCallback(async (): Promise<void> => {
    try { const v = await api.mailWaiting(most); if (live.current) { setView(v); setLost(null); } } catch (e) { if (live.current) setLost(wordsOf(e, "Your mail could not be read.")); }
  }, [most]);
  useEffect(() => {
    if (!online) return;
    void look();
    const timer = setInterval(() => { if (!document.hidden) void look(); }, LOOK_MS);
    return () => clearInterval(timer);
  }, [online, look]);
  return { online, view, lost, look };
}

/** Puts a line away, with a way back. */
export function usePutAway(look: () => Promise<void>) {
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const mark = (key: string, away: boolean): void => setGone((was) => { const next = new Set(was); if (away) next.add(key); else next.delete(key); return next; });
  const put = async (key: string): Promise<void> => {
    mark(key, true);
    try {
      await api.mailPut(key, "away");
      setToast({ id: Date.now(), text: PUT_AWAY, onUndo: async () => { try { await api.mailPut(key, "back"); mark(key, false); await look(); } catch (e) { setToast({ id: Date.now(), text: wordsOf(e, "That did not work. Try again."), error: true }); } } });
      await look();
    } catch (e) { mark(key, false); setToast({ id: Date.now(), text: wordsOf(e, "That did not work. Try again."), error: true }); }
  };
  return { gone, put, say: setToast, toast: <Toast toast={toast} onGone={() => setToast(null)} /> };
}

/** One who is waiting. The line opens the mail, and the button beside it puts the line away. */
export function WaiterRow({ w, when, online, selected, onOpen, onAway }: { w: Waiter; when: string; online: boolean; selected: boolean; onOpen: () => void; onAway: () => void }) {
  const why = online ? NOT_NEEDED : "You are offline";
  return (
    <li className="flex items-stretch border-t border-border first:border-t-0">
      <button type="button" onClick={onOpen} aria-current={selected || undefined}
        className={cx("-ml-4 min-h-tap min-w-0 flex-1 rounded-control py-3 pl-4 pr-2 text-left transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2", selected && "bg-surface-selected")}>
        <span className="flex min-w-0 items-baseline justify-between gap-3">
          <span className="min-w-0 truncate text-md font-semibold text-text"><bdi>{w.name}</bdi></span>
          {when !== "" && <span className="shrink-0 text-sm text-text-secondary">{when}</span>}
        </span>
        {/* Anybody can call themselves anything, so of somebody new the address is there too. */}
        {!w.known && w.name !== w.address && <span className="block truncate text-sm text-text-tertiary"><bdi>{w.address}</bdi></span>}
        <span className="line-clamp-2 break-words text-md text-text-secondary"><bdi>{aboutWords(w.about)}</bdi></span>
      </button>
      <button type="button" aria-label={`${NOT_NEEDED}: ${w.name}, ${aboutWords(w.about)}`} title={why} aria-disabled={online ? undefined : true} onClick={online ? onAway : undefined}
        className="-mr-3 flex min-h-tap w-11 shrink-0 items-center justify-center rounded-control text-text-tertiary transition-colors duration-fast ease-out hover:bg-surface-hover hover:text-text active:bg-surface-selected focus-visible:-outline-offset-2 aria-disabled:cursor-not-allowed aria-disabled:text-text-disabled">
        <X aria-hidden className="size-5" strokeWidth={1.75} />
      </button>
    </li>
  );
}

const Aside = ({ children }: { children: string }) => <p className="break-words text-sm text-text-secondary">{children}</p>;

/** One mail as plain words. */
export function MailSheet({ waiter, online, onClose, onAway, onSaid }: { waiter: Waiter | null; online: boolean; onClose: () => void; onAway: (key: string) => void; /** Says that a reminder was kept. */ onSaid: (toast: ToastMessage) => void }) {
  const [mail, setMail] = useState<OneMail | null>(null);
  const [wrong, setWrong] = useState<string | null>(null);
  const [remind, setRemind] = useState<CaptureDraft | null>(null);
  const now = useNow(), key = waiter?.key ?? null;
  useEffect(() => {
    setMail(null); setWrong(null);
    if (key === null) return;
    let live = true;
    void api.mailOne(key).then((m) => { if (live) setMail(m); }).catch((e: unknown) => { if (live) setWrong(wordsOf(e, "The mail could not be read. Try again.")); });
    return () => { live = false; };
  }, [key]);
  const skeleton = useShowSkeleton(waiter !== null && mail === null && wrong === null);
  if (waiter === null) return <Sheet open={false} title="" onClose={onClose}>{null}</Sheet>;
  const why = online ? undefined : "You are offline";
  const words = mail !== null && mail.text !== null && mail.text !== "", noDraft = why ?? (wrong !== null ? "The mail could not be read" : mail === null ? "Reading the mail" : "AGNTI has none of its words");
  const start = (): void => setRemind({ ...emptyCaptureDraft(mail?.project ?? null), text: remindWords(waiter), kind: "promise", asksDay: true });
  return (
    <>
    <Sheet open title={waiter.name} onClose={onClose} footer={(
      <>
        <Button wide disabled={!online || !words} why={noDraft} onClick={() => askFrom({ kind: "mail", id: waiter.key }, draftWords(waiter), mail?.project ?? null)}>{DRAFT}</Button>
        <div className="flex justify-center gap-2 *:flex-1">
          <Button look="quiet" disabled={!online} why={why} onClick={start}>{REMIND}</Button>
          <Button look="quiet" disabled={!online} why={why} onClick={() => onAway(waiter.key)}>{NOT_NEEDED}</Button>
        </div>
      </>
    )}>
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <h3 className="break-words text-md font-semibold text-text"><bdi>{aboutWords(waiter.about)}</bdi></h3>
          <p className="break-words text-sm text-text-secondary"><bdi>{waiter.address}</bdi>{mail !== null && mail.at !== 0 && `, ${cameWords(mail.at, now)}`}</p>
        </div>
        {wrong !== null && <Wrong words={wrong} />}
        {skeleton && <SkeletonRows rows={3} label="Loading the mail" />}
        {mail !== null && (
          <>
            {mail.forged && <p role="note" className="break-words text-md text-danger">{FORGED}</p>}
            {mail.text === null ? <Aside>AGNTI has not fetched its words yet. Look again in a few minutes.</Aside> : mail.text === "" ? <Aside>There are no words in it that AGNTI can read. Open it where you keep your mail.</Aside> : <MailText words={mail.text} />}
            <div className="flex flex-col gap-1 border-t border-border pt-4">
              {waiter.times > 1 && <Aside>{`This is the last of ${waiter.times} mails that wait for an answer.`}</Aside>}
              {mail.cut && <Aside>It is longer than this. The rest is where you keep your mail.</Aside>}
              {mail.quoted && <Aside>Older mail that stood below it is left out.</Aside>}
              {mail.files && <Aside>There is something attached. Open it where you keep your mail.</Aside>}
              <Aside>AGNTI only reads. Answer it where you always do, and it leaves this list by itself.</Aside>
            </div>
          </>
        )}
      </div>
    </Sheet>
    {remind !== null && (
      <CaptureSheet open initialDraft={remind} onClose={() => setRemind(null)}
        onSaved={(saved) => { onClose(); onSaid({ id: Date.now(), text: savedToLine(saved.projectName, saved.confidential === true), onUndo: async () => { await api.undo(saved.id); } }); }} />
    )}
    </>
  );
}

/** Why what is shown may be old. */
export function MailNotes({ view, now }: { view: WaitingView; now: Date }) {
  const old = oldMailWords(view, now);
  return old === null ? null : (
    <p role="status" className="break-words text-sm text-text-secondary">{old} <button type="button" onClick={() => openAddress(systemSectionHref("accounts"))} className="inline-flex min-h-tap items-center font-medium text-link underline underline-offset-2 transition-colors duration-fast ease-out hover:text-text active:text-text-secondary">See why</button></p>
  );
}

/** On Today: at most five, and how many more there are. Nothing at all without a mailbox. */
export function WaitingSection({ waiting: { online, view, look } }: { waiting: ReturnType<typeof useWaiting> }) {
  const now = useNow();
  const [open, setOpen] = useState<Waiter | null>(null);
  const { gone, put, say, toast } = usePutAway(look);
  // Fetched now, so that it opens at once.
  useEffect(() => { void import("./mail-page.tsx").catch(() => { /* fetched again when it is opened */ }); }, []);
  if (view === null || view.mailboxes.length === 0) return null;
  const shown = view.waiting.filter((w) => !gone.has(w.key)).slice(0, FEW), away = view.waiting.filter((w) => gone.has(w.key)).length;
  const more = moreWords({ all: view.all - away }, shown.length), first = view.mailboxes.every((b) => b.readAt === null && b.problem === null);
  return (
    <section aria-label={WAITING_TITLE} className="min-w-0 max-w-reading">
      <SectionHeader title={WAITING_TITLE} />
      {shown.length === 0 ? <p className="py-2 text-md text-text-secondary">{first ? "AGNTI is reading your mail for the first time." : NOBODY}</p> : (
        <ul>{shown.map((w) => <WaiterRow key={w.key} w={w} when={sinceWords(w, now)} online={online} selected={open?.key === w.key} onOpen={() => { setOpen(w); frontPanel(w.name); }} onAway={() => { void put(w.key); }} />)}</ul>
      )}
      <MailNotes view={view} now={now} />
      {more !== null && <div className="-ml-5 mt-1 lg:-ml-4"><Button look="quiet" onClick={() => openAddress(MAIL_PATH)}>{more}</Button></div>}
      <MailSheet waiter={open} online={online} onClose={() => setOpen(null)} onAway={(key) => { setOpen(null); void put(key); }} onSaid={say} />
      {toast}
    </section>
  );
}
